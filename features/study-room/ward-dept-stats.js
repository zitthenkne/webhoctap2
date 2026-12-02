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
    const rows = stats.byRoom.map(room => {
        const ratio = room.total ? room.occupied / room.total : 0;
        const tone = ratio < 0.7 ? 'stable' : ratio <= 0.9 ? 'watch' : 'critical';
        const name = esc(room.name || 'Phòng');
        return `<li class="wd-ds-row"><span class="wd-ds-room-name" title="${name}">${name}</span><span class="wd-ds-bar-bg"><span class="wd-ds-bar-${tone}" style="width:${Math.round(ratio * 100)}%"></span></span><span class="wd-ds-count">${room.occupied}/${room.total}</span></li>`;
    }).join('');
    return `<section class="wd-ds-root"><div class="wd-ds-grid">${cells.map(([label, value]) => `<div class="wd-ds-cell"><span class="wd-ds-label">${label}</span><strong class="wd-ds-value">${value}</strong></div>`).join('')}</div><div class="wd-ds-chart"><h3 class="wd-ds-title">Chiếm giường theo phòng</h3><ul class="wd-ds-bars" role="img" aria-label="${esc(`Chiếm giường theo phòng: ${summary}`)}">${rows}</ul></div></section>`;
}
