import { deptStats } from '../medical-record/ward-logic.js';

const cssUrl = new URL('./ward-dept-stats.css', import.meta.url).href;
if (typeof document !== 'undefined' && !document.querySelector('link[data-ward-dept-stats]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = cssUrl; link.dataset.wardDeptStats = '';
    document.head.appendChild(link);
}

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function deptStatsHtml(board, now = new Date()) {
    const stats = deptStats(board, now);
    const cells = [
        ['Đang nằm', `${stats.occupied}/${stats.total}`], ['Trống', stats.empty],
        ['Nặng', stats.critical], ['Theo dõi', stats.watch], ['Chưa khám', stats.due],
        ['Nhập hôm nay', stats.admittedToday],
        ['Nằm TB', stats.avgStay === null ? '—' : `${stats.avgStay.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ngày`],
    ];
    const summary = stats.byRoom.map(room => `${room.name || 'Phòng'}: ${room.occupied}/${room.total}`).join('; ') || 'Không có phòng';
    const rows = stats.byRoom.map((room, index) => {
        const ratio = room.total ? room.occupied / room.total : 0;
        const tone = ratio < 0.7 ? 'stable' : ratio <= 0.9 ? 'watch' : 'critical';
        const name = esc(room.name || 'Phòng');
        return `<g transform="translate(0 ${index * 20})"><foreignObject x="0" y="0" width="120" height="20"><div xmlns="http://www.w3.org/1999/xhtml" class="wd-ds-room-name" title="${name}">${name}</div></foreignObject><rect class="wd-ds-bar-bg" x="125" y="5" width="420" height="10" rx="5"/><rect class="wd-ds-bar-${tone}" x="125" y="5" width="${420 * ratio}" height="10" rx="5"/><text class="wd-ds-count" x="595" y="14" text-anchor="end">${room.occupied}/${room.total}</text></g>`;
    }).join('');
    return `<section class="wd-ds-root"><div class="wd-ds-grid">${cells.map(([label, value]) => `<div class="wd-ds-cell"><span class="wd-ds-label">${label}</span><strong class="wd-ds-value">${value}</strong></div>`).join('')}</div><div class="wd-ds-chart"><h3 class="wd-ds-title">Chiếm giường theo phòng</h3><svg class="wd-ds-svg" viewBox="0 0 600 ${Math.max(20, stats.byRoom.length * 20)}" role="img" aria-label="${esc(`Chiếm giường theo phòng: ${summary}`)}">${rows}</svg></div></section>`;
}
