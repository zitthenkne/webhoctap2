import { auth } from '../../core/firebase-init.js';
import { fetchBoardById, watchBoard, calcHospitalDays } from '../medical-record/ward-store.js';
import { decorSvg, simLabels, roomTone } from './ward-studio.js';
import { bedTileHtml } from './ward-bed-tile.js';
import * as roomCanvas from './ward-editor-canvas.js';
import * as wardLogic from '../medical-record/ward-logic.js';

const root = document.getElementById('ward-view');
const live = document.getElementById('ward-live');
const id = new URLSearchParams(location.search).get('id');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let board = null, roomId = null, filter = 'all', search = '', unsubscribe = null, sharedBy = '';
const filterValues = new Set(['all', 'male', 'female', 'watch', 'empty']);
function readFilters() {
    const params = new URLSearchParams(location.hash.slice(1));
    const value = params.get('filter') || 'all';
    filter = filterValues.has(value) ? value : 'all';
    search = (params.get('q') || '').toLocaleLowerCase('vi');
}
function saveFilters() {
    const url = new URL(location.href), params = new URLSearchParams(url.hash.slice(1));
    if (filter === 'all') params.delete('filter'); else params.set('filter', filter);
    if (search) params.set('q', search); else params.delete('q');
    url.hash = params.toString();
    history.replaceState(null, '', url);
}
readFilters();
function renderSkeleton() {
    root.classList.add('wv-skel');
    root.setAttribute('aria-busy', 'true');
    root.setAttribute('aria-label', 'Đang tải');
    root.innerHTML = `<div class="wv-skel-title" aria-hidden="true"></div><div class="wv-skel-stats" aria-hidden="true">${'<span></span>'.repeat(4)}</div><div class="wv-skel-search" aria-hidden="true"></div><div class="wv-skel-beds" aria-hidden="true">${'<span></span>'.repeat(6)}</div>`;
}
window.addEventListener('hashchange', () => { readFilters(); if (board) render(); });
let updatedAt = null;
let updateTimer = null, flashTimer = null;
function displayBoard(value) {
    if (!value) return value;
    return { ...value, rooms: (value.rooms || []).map(room => {
        if (!value.hideNames && room.shareHideNames !== true) return room;
        const names = (room.beds || []).map(b => b.patientName).filter(Boolean);
        const mask = wardLogic.maskName || (name => name);
        const scrub = item => {
            if (typeof item === 'string') return names.reduce((text, name) => text.split(name).join(mask(name)), item);
            if (Array.isArray(item)) return item.map(scrub);
            if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, val]) => [key, scrub(val)]));
            return item;
        };
        return { ...room, beds: (room.beds || []).map(scrub) };
    }) };
}
function updateAge() {
    const label = root.querySelector('[data-updated-age]');
    if (!label || !updatedAt) return;
    const minutes = Math.max(0, Math.floor((Date.now() - updatedAt.getTime()) / 60000));
    label.textContent = minutes < 1 ? 'vừa xong' : minutes < 60 ? `${minutes} phút trước` : minutes < 1440 ? `${Math.floor(minutes / 60)} giờ trước` : `${Math.floor(minutes / 1440)} ngày trước`;
}
function updateAgeText() { if (!updatedAt) return 'vừa xong'; const minutes = Math.max(0, Math.floor((Date.now() - updatedAt.getTime()) / 60000)); return minutes < 1 ? 'vừa xong' : minutes < 60 ? `${minutes} phút trước` : minutes < 1440 ? `${Math.floor(minutes / 60)} giờ trước` : `${Math.floor(minutes / 1440)} ngày trước`; }
function received(value, changed = false) {
    board = displayBoard(value); sharedBy = value?.sharedBy || sharedBy; updatedAt = new Date();
    live.hidden = false;
    if (changed) { live.classList.remove('is-updated'); void live.offsetWidth; live.classList.add('is-updated'); clearTimeout(flashTimer); flashTimer = setTimeout(() => live.classList.remove('is-updated'), 1800); }
}
const summary = (room, now = new Date()) => {
    if (wardLogic.roomSummary) return wardLogic.roomSummary(room, now);
    const beds = room?.beds || [], occupied = beds.filter(b => b.occupied);
    const today = [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
    return {total:beds.length, occupied:occupied.length, male:occupied.filter(b=>b.gender==='male').length, female:occupied.filter(b=>b.gender==='female').length, critical:occupied.filter(b=>b.status==='critical').length, watch:occupied.filter(b=>b.status==='watch').length, due:occupied.filter(b=>!wardLogic.progressEntries(b).some(e=>String(e.dt || '').slice(0,10)===today)).length};
};
const presentButton = document.getElementById('ward-present');
const editButton = document.getElementById('ward-edit');
editButton.addEventListener('click', () => {
    if (!board || board.publicEdit !== true || !roomId) return;
    location.href = `ward-room.html?board=${encodeURIComponent(id)}&room=${encodeURIComponent(roomId)}&shared=1`;
});
let roomMap = null, mapCompatibility = null;
const clock = document.getElementById('ward-clock');
const progress = document.getElementById('ward-progress');
let presenting = false, paused = false, rotationTimer = null, clockTimer = null, fullscreenRequested = false, attentionExpanded = false;
let attentionFrame = 0;
function scrollAttention() {
    cancelAnimationFrame(attentionFrame);
    const list = root.querySelector('.wv-attn');
    if (!presenting || !list || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let previous = 0, position = 0;
    const step = time => {
        if (!list.isConnected || !presenting) return;
        const max = list.scrollHeight - list.clientHeight;
        if (max > 0 && previous) { position += Math.min(time - previous, 100) * .02; if (position > max + 20) position = 0; list.scrollTop = Math.min(position, max); }
        previous = time; attentionFrame = requestAnimationFrame(step);
    };
    attentionFrame = requestAnimationFrame(step);
}
const presentationRooms = () => board?.scopeRoomId == null ? (board?.rooms || []) : [];
function updateClock() {
    clock.textContent = new Intl.DateTimeFormat('vi-VN', {hour:'2-digit', minute:'2-digit', hour12:false}).format(new Date());
}
function updateProgress() {
    const rooms = presentationRooms();
    progress.innerHTML = rooms.length > 1 ? rooms.map((room, index) => `<button type="button" class="wv-present-dot${String(room.id) === String(roomId) ? ' is-active' : ''}" data-present-room="${index}" aria-label="${esc(room.name || `Phòng ${index + 1}`)}" aria-current="${String(room.id) === String(roomId) ? 'true' : 'false'}"></button>`).join('') + `<button type="button" class="wv-present-pause" aria-label="${paused ? 'Tiếp tục' : 'Tạm dừng'} chuyển phòng"><i class="fa-solid fa-${paused ? 'play' : 'pause'}" aria-hidden="true"></i></button>` : '';
    progress.querySelectorAll('[data-present-room]').forEach(button => button.onclick = () => { roomId = rooms[Number(button.dataset.presentRoom)].id; render(); resetRotation(); });
    const pauseButton = progress.querySelector('.wv-present-pause');
    if (pauseButton) pauseButton.onclick = togglePause;
}
function resetRotation() {
    clearInterval(rotationTimer); rotationTimer = null;
    if (presenting && !paused && presentationRooms().length > 1) rotationTimer = setInterval(() => changeRoom(1), 15000);
}
function changeRoom(delta) {
    const rooms = presentationRooms(); if (rooms.length < 2) return;
    const index = rooms.findIndex(room => String(room.id) === String(roomId));
    roomId = rooms[(Math.max(index, 0) + delta + rooms.length) % rooms.length].id;
    render(); resetRotation();
}
function togglePause() { paused = !paused; updateProgress(); resetRotation(); }
function setPresent(active, fromButton = false) {
    presenting = active; paused = false;
    document.body.classList.toggle('is-present', active);
    clearInterval(clockTimer); clockTimer = null;
    if (active) {
        updateClock(); clockTimer = setInterval(updateClock, 60000);
        if (fromButton && document.documentElement.requestFullscreen) { fullscreenRequested = true; document.documentElement.requestFullscreen().catch(() => { fullscreenRequested = false; }); }
    } else {
        const url = new URL(location.href); url.searchParams.delete('present'); history.replaceState(null, '', url);
        fullscreenRequested = false;
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
    if (board) render(); else updateProgress();
    resetRotation();
}
presentButton.addEventListener('click', () => setPresent(true, true));
document.addEventListener('keydown', event => {
    if (!presenting || document.querySelector('.wd-drawer-backdrop')) return;
    if (event.key === 'Escape') setPresent(false);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); changeRoom(event.key === 'ArrowLeft' ? -1 : 1); }
    else if (event.key === ' ' && presentationRooms().length > 1) { event.preventDefault(); togglePause(); }
});
document.addEventListener('fullscreenchange', () => { if (presenting && fullscreenRequested && !document.fullscreenElement) setPresent(false); });
const bedType = b => !b.occupied ? 'empty' : b.gender === 'male' ? 'male' : b.gender === 'female' ? 'female' : '';
const coord = n => Math.max(0, Math.floor(Number(n) || 0));
function matches(b) {
    if (presenting) return true;
    if (filter === 'empty' && b.occupied) return false;
    if ((filter === 'male' || filter === 'female') && (!b.occupied || b.gender !== filter)) return false;
    if (filter === 'watch' && (!b.occupied || !['critical','watch'].includes(b.status))) return false;
    return !search || [b.name,b.patientName,b.diagnosis,b.examiner,b.clinicalNote].some(v => String(v || '').toLocaleLowerCase('vi').includes(search));
}
function locked(text, ask = true) {
    root.classList.remove('wv-skel'); root.removeAttribute('aria-label');
    live.hidden = true; root.setAttribute('aria-busy', 'false');
    const email = typeof sharedBy === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sharedBy.trim()) ? sharedBy.trim() : '';
    root.innerHTML = `<section class="wv-state"><svg class="wv-state-art" viewBox="0 0 120 120" width="120" height="120" aria-hidden="true"><rect x="15" y="54" width="90" height="37" rx="12" fill="#e8edff"/><rect x="21" y="47" width="27" height="20" rx="8" fill="#fff"/><path d="M16 71h88v24M16 71v24" fill="none" stroke="#798bd0" stroke-width="5" stroke-linecap="round"/><path d="M75 33c-8-9-18 3 0 14 18-11 8-23 0-14Z" fill="#f3a9bb"/><circle cx="48" cy="75" r="2" fill="#798bd0"/><circle cx="58" cy="75" r="2" fill="#798bd0"/><path d="M49 82q4 4 8 0" fill="none" stroke="#798bd0" stroke-width="2" stroke-linecap="round"/></svg><h1>Không thể mở sơ đồ</h1><p>${esc(text)}</p><div class="wv-state-actions">${email ? `<a class="wv-button wv-state-secondary" href="mailto:${esc(encodeURIComponent(email))}">Liên hệ người chia sẻ</a>` : ''}<a class="wv-button wv-state-ghost" href="index.html">Về trang chủ</a></div></section>`;
}
function error(e) {
    sharedBy = e?.sharedBy || sharedBy;
    if (String(e?.code || '').includes('permission-denied')) locked('Link có thể đã hết hạn, bị thu hồi hoặc bạn chưa có quyền xem. Hãy liên hệ người chia sẻ để xin link mới.');
    else locked('Không tải được sơ đồ. Vui lòng thử lại hoặc xin link mới.', false);
}
function showDetails(b) {
    const layer = document.createElement('div'); layer.className = 'wd-drawer-backdrop';
    const days = calcHospitalDays(b.admitDate);
    const name = b.occupied ? b.patientName || 'Chưa ghi tên' : 'Giường trống';
    const initials = name.trim().split(/\s+/).slice(-2).map(part => Array.from(part)[0] || '').join('').toLocaleUpperCase('vi');
    const flags = wardLogic.FLAG_DEFS.filter(flag => Array.isArray(b.flags) && b.flags.includes(flag.key));
    const entries = wardLogic.progressEntries(b).slice(-3).reverse();
    layer.innerHTML = `<aside class="wd-drawer wv-detail" role="dialog" aria-modal="true" aria-label="Chi tiết giường"><div class="wv-drawer-head"><span>${esc(b.name || 'Giường')}</span><button class="wv-icon-button" data-close aria-label="Đóng"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div><div class="wv-detail-person"><span class="wv-detail-avatar">${esc(initials)}</span><div><h2>${esc(name)}</h2>${b.occupied ? `<p>${esc(b.age ?? '—')}t · ${b.gender === 'male' ? '♂' : b.gender === 'female' ? '♀' : '—'}</p>` : ''}</div></div>${b.occupied ? `<div class="wv-detail-chips">${days.valid ? `<span>Ngày ${days.dayOrdinal}</span>` : ''}<span>${esc(wardLogic.STATUS_LABELS[b.status] || b.status || '—')}</span></div><div class="wv-detail-chips">${flags.map(flag => `<span><i class="fa-solid ${esc(flag.icon)}" aria-hidden="true"></i> ${esc(flag.label)}</span>`).join('')}</div><section class="wv-detail-group"><h3>Hành chính</h3><p><b>Ngày vào viện:</b> ${esc(b.admitDate || '—')}</p><p><b>Người khám:</b> ${esc(b.examiner || '—')}</p></section><section class="wv-detail-group"><h3>Lâm sàng</h3><p><b>Chẩn đoán:</b> ${esc(b.diagnosis || '—')}</p><p><b>Bệnh sử:</b> ${esc(b.clinicalNote || '—')}</p></section><section class="wv-detail-group"><h3>Diễn tiến gần nhất</h3>${entries.map(entry => `<article><b>${esc(entry.dt || 'Chưa rõ thời gian')}</b><p>${esc(entry.note || '—')}</p>${entry.plan ? `<p>Xử trí: ${esc(entry.plan)}</p>` : ''}</article>`).join('') || '<p>Chưa có diễn tiến.</p>'}</section>` : ''}</aside>`;
    const previous = document.activeElement;
    document.body.append(layer); const close = () => { layer.remove(); document.removeEventListener('keydown', key); if (previous?.isConnected) previous.focus(); }; const key = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } else if (e.key === 'Tab') { const items = [...layer.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')].filter(el => el.getClientRects().length); if (!items.length) { e.preventDefault(); return; } if (e.shiftKey && (document.activeElement === items[0] || !layer.contains(document.activeElement))) { e.preventDefault(); items.at(-1).focus(); } else if (!e.shiftKey && (document.activeElement === items.at(-1) || !layer.contains(document.activeElement))) { e.preventDefault(); items[0].focus(); } } }; document.addEventListener('keydown', key); layer.onclick = e => { if (e.target === layer || e.target.closest('[data-close]')) close(); }; layer.querySelector('button').focus();
}
function render() {
    if (!board) return;
    root.classList.remove('wv-skel'); root.removeAttribute('aria-label');
    root.setAttribute('aria-busy', 'false');
    const rooms = board.rooms || []; let room = rooms.find(r => String(r.id) === String(roomId)); if (!room) { room = rooms[0]; roomId = room?.id; }
    editButton.hidden = board.publicEdit !== true;
    const stats = summary(room), user = auth.currentUser, email = user?.email?.toLowerCase();
    const canEdit = !!user && (user.uid === board.userId || (email && user.emailVerified && (board.editors || []).some(e => String(e).toLowerCase() === email)));
    const cols = Math.max(1, coord(board.gridCols), ...rooms.map(r => coord(r.col) + (Number(r.w) === 2 ? 2 : 1)));
    const chips = [['Đang nằm',`${stats.occupied}/${stats.total}`,''],['Nam',stats.male,''],['Nữ',stats.female,''],['Nặng',stats.critical,'is-critical'],['Theo dõi',stats.watch,'is-watch'],['Chưa khám',stats.due,'']];
    root.innerHTML = `<header class="wv-hero"><h1>${esc(room?.name || board.departmentName || board.title || 'Sơ đồ bệnh phòng')}</h1><p>${[board.hospitalName, board.departmentName].filter(Boolean).map(esc).join(' · ')}${board.hospitalName || board.departmentName ? ' · ' : ''}Cập nhật <span data-updated-age>${esc(updateAgeText())}</span>${board.publicEdit === true ? ' · Ai có link đều sửa được' : ''}</p>${canEdit ? `<a class="wv-button" href="${board.scopeRoomId != null ? `ward-room.html?board=${encodeURIComponent(board.parentBoardId || board.id)}&amp;room=${encodeURIComponent(board.scopeRoomId)}` : `ward-dept.html?board=${encodeURIComponent(board.id)}`}"><i class="fa-solid fa-pen" aria-hidden="true"></i> Mở chỉnh sửa</a>${board.scopeRoomId == null && room && room.kind !== 'sim_room' ? ` <a class="wv-button" href="ward-room.html?board=${encodeURIComponent(board.id)}&amp;room=${encodeURIComponent(room.id)}"><i class="fa-solid fa-bed" aria-hidden="true"></i> Chỉnh sửa phòng này</a>` : ''}` : ''}</header><section class="wv-stats" aria-label="Thống kê phòng">${chips.map(([label,value,tone]) => `<div class="wv-stat ${tone}${Number(String(value).split('/')[0]) === 0 ? ' is-zero' : ''}"><strong>${esc(value)}</strong><span>${esc(label)}</span></div>`).join('')}</section><section class="wv-controls"><label class="wv-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><span class="wv-sr-only">Tìm kiếm</span><input data-search type="search" placeholder="Tên, chẩn đoán, người khám…" value="${esc(search)}"></label><div class="wv-filters">${[['all','Tất cả'],['male','Nam'],['female','Nữ'],['watch','Nặng / Theo dõi'],['empty','Trống']].map(([v,l]) => `<button class="wv-button ${filter === v ? 'on' : ''}" data-filter="${v}" aria-pressed="${filter === v}">${l}</button>`).join('')}</div><div data-filter-status role="status" aria-live="polite"></div><button type="button" class="wv-button" data-clear-filter>Xóa lọc</button></section>${rooms.length > 1 && board.scopeRoomId == null ? `<section class="wv-card"><div class="wv-section-head"><div><h2>Sơ đồ khoa</h2></div><span>Chọn một phòng để xem</span></div><div class="wd-dept-grid" style="--cols:${cols}">${rooms.map(r => `<button class="wd-room-tile ${String(r.id) === String(roomId) ? 'is-active' : ''} ${r.kind === 'sim_room' ? 'is-sim' : ''}" style="grid-column:${coord(r.col)+1} / span ${Number(r.w) === 2 ? 2 : 1};grid-row:${coord(r.row)+1} / span ${Number(r.h) === 2 ? 2 : 1}" data-room="${esc(r.id)}" aria-pressed="${String(r.id) === String(roomId)}"><b>${esc(r.name || 'Phòng')}</b><span class="wd-mini-dots">${(r.beds || []).map(b => `<span class="wd-dot ${bedType(b)}"></span>`).join('')}</span></button>`).join('')}</div></section>` : ''}<section class="wv-card wv-map-card"><div data-room-map></div></section><nav class="wv-mobile-bar" aria-label="Thao tác nhanh"><button type="button" data-mobile-search><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><span>Tìm</span></button><button type="button" data-mobile-filter><i class="fa-solid fa-filter" aria-hidden="true"></i><span>Lọc</span></button><button type="button" data-mobile-refresh><i class="fa-solid fa-rotate" aria-hidden="true"></i><span>Làm mới</span></button></nav>`;
    root.querySelectorAll('[data-room]').forEach(el => { const item = rooms.find(r => String(r.id) === el.dataset.room); if (item?.kind === 'sim_room') { const role = Object.hasOwn(simLabels, item.simRole) ? item.simRole : 'other'; el.classList.add('is-sim', `tone-${roomTone(role)}`); el.insertAdjacentHTML('afterbegin', decorSvg(role)); el.insertAdjacentHTML('beforeend', `<span class="wd-sim-badge">${esc(simLabels[role])}</span>`); } });
    root.querySelector('[data-search]').oninput = e => { search = e.target.value.toLocaleLowerCase('vi'); saveFilters(); renderMap(room); };
    root.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { filter = b.dataset.filter; saveFilters(); root.querySelectorAll('[data-filter]').forEach(x => { x.classList.toggle('on', x.dataset.filter === filter); x.setAttribute('aria-pressed', String(x.dataset.filter === filter)); }); renderMap(room); });
    root.querySelectorAll('[data-room]').forEach(b => b.onclick = () => { roomId = b.dataset.room; render(); });
    root.querySelector('[data-clear-filter]').onclick = () => { filter = 'all'; search = ''; saveFilters(); root.querySelector('[data-search]').value = ''; root.querySelectorAll('[data-filter]').forEach(x => { x.classList.toggle('on', x.dataset.filter === filter); x.setAttribute('aria-pressed', String(x.dataset.filter === filter)); }); renderMap(room); root.querySelector('[data-search]').focus(); };
    renderMap(room);
    const print = document.createElement('section');
    print.className = 'wv-print-handover';
    const date = new Intl.DateTimeFormat('vi-VN').format(new Date());
    print.innerHTML = `<h2>Giao ban · ${esc(room?.name || 'Phòng')} · ${esc(date)}</h2><p>Đang nằm ${stats.occupied}/${stats.total}</p>${(room?.beds || []).filter(b => b.occupied).map(b => { const last = wardLogic.progressEntries(b).at(-1), days = calcHospitalDays(b.admitDate); return `<article><h3>${esc(b.name || 'Giường')} · ${esc(b.patientName || '—')}</h3><p>${esc(b.age || '—')}t · ${days.valid ? `Ngày ${days.dayOrdinal}` : 'Chưa rõ số ngày'} · ${esc(b.diagnosis || '—')}</p><p>Diễn tiến: ${esc(last?.note || '—')} — Xử trí: ${esc(last?.plan || '—')}</p></article>`; }).join('')}`;
    root.append(print);
    updateProgress(); updateAge();
}
function renderMap(room) {
    cancelAnimationFrame(attentionFrame);
    roomMap?.destroy(); roomMap = null;
    mapCompatibility?.disconnect(); mapCompatibility = null;
    const box = root.querySelector('[data-room-map]'); if (!box) return;
    if (!room || room.kind === 'sim_room') { root.querySelector('[data-filter-status]').textContent = (search || filter !== 'all') ? '0 kết quả' : ''; root.querySelector('[data-clear-filter]').hidden = !search && filter === 'all'; box.textContent = room ? 'Phòng chức năng / mô phỏng.' : 'Chưa có phòng.'; return; }
    const beds = room.beds || [];
    const status = root.querySelector('[data-filter-status]');
    const activeFilter = !!search || filter !== 'all';
    status.textContent = activeFilter ? `${beds.filter(matches).length} kết quả` : '';
    root.querySelector('[data-clear-filter]').hidden = !activeFilter;
    const attention = beds.map(b => {
        const days = calcHospitalDays(b.admitDate), isNew = Boolean(b.occupied && b.admitDate && days.valid && days.days <= 1);
        if (!b.occupied) return null;
        if (b.status === 'critical') return { bed:b, cls:'is-critical', label:wardLogic.STATUS_LABELS.critical };
        if (b.status === 'watch') return { bed:b, cls:'is-watch', label:wardLogic.STATUS_LABELS.watch };
        if (days.valid && days.days >= 14) return { bed:b, cls:'is-long', label:`${days.days} ngày` };
        if (isNew) return { bed:b, cls:'is-new', label:'Mới nhập' };
        return null;
    }).filter(Boolean);
    const orderedAttention = attention.sort((a,b) => ({'is-critical':0,'is-watch':1,'is-long':2,'is-new':3}[a.cls] - ({'is-critical':0,'is-watch':1,'is-long':2,'is-new':3}[b.cls])));
    const visibleAttention = presenting || attentionExpanded ? orderedAttention : orderedAttention.slice(0,4);
    box.innerHTML = `<div class="wv-attn" aria-label="Cần chú ý"><strong>Cần chú ý</strong>${visibleAttention.length ? visibleAttention.map(({bed,cls,label}) => `<button type="button" class="wv-attn-chip ${cls}" data-jump-bed="${esc(bed.id)}"><span>${esc(bed.name || 'Giường')}</span><small>${esc(label)}</small></button>`).join('') : '<span class="wv-attn-empty">Không có giường cần chú ý</span>'}${orderedAttention.length > 4 ? `<button type="button" class="wv-attn-chip is-ghost" data-attention-toggle>${attentionExpanded ? 'Thu gọn' : `+${orderedAttention.length - 4} khác`}</button>` : ''}</div><div class="wv-section-head wv-map-heading"><h2>Vị trí giường bệnh</h2><div class="wv-layout-switch" role="group" aria-label="Kiểu hiển thị"><button type="button" class="wv-button" data-layout="list" aria-pressed="${mobileLayout === 'list'}">Danh sách</button><button type="button" class="wv-button" data-layout="map" aria-pressed="${mobileLayout === 'map'}">Sơ đồ</button></div></div><div class="wv-results${mobileLayout === 'list' ? ' is-mobile-active' : ''}" aria-label="Danh sách giường">${beds.filter(matches).map(b => `<button type="button" class="wv-button" data-result-bed="${esc(b.id)}">${esc(b.name || 'Giường')} · ${esc(b.occupied ? b.patientName || 'Chưa ghi tên' : 'Trống')}</button>`).join('') || '<p>Không có kết quả.</p>'}</div><div class="wd-room-stage${mobileLayout === 'list' ? ' wv-mobile-hidden' : ''}"><div class="wv-map-host" data-scroll="intentional"></div></div>`;
    box.querySelector('[data-attention-toggle]')?.addEventListener('click', () => { attentionExpanded = !attentionExpanded; renderMap(room); });
    scrollAttention();
    box.querySelectorAll('[data-layout]').forEach(button => button.onclick = () => { mobileLayout = button.dataset.layout; renderMap(room); box.querySelector(`[data-layout="${mobileLayout}"]`)?.focus(); });
    const host = box.querySelector('.wv-map-host');
    const addBedCompatibility = () => host.querySelectorAll('[data-bed-id]').forEach(el => { el.dataset.bed = el.dataset.bedId; });
    mapCompatibility = new MutationObserver(addBedCompatibility);
    mapCompatibility.observe(host, {childList:true, subtree:true});
    roomMap = roomCanvas.mountRoomMap(host, {
        getRoom: () => room,
        bedHtml: (b, density) => bedTileHtml(b, {mode:'map', density, colorBy:'status', readOnly:true}),
        decorHtml: kind => decorSvg(kind),
        isDimmed: b => !matches(b),
        onActivate: bedId => { const bed = beds.find(b => String(b.id) === String(bedId)); if (bed) showDetails(bed); }
    });
    addBedCompatibility();
    box.querySelectorAll('[data-result-bed]').forEach(el => { const b = beds.find(x => String(x.id) === el.dataset.resultBed); if (b) el.onclick = () => showDetails(b); });
    box.querySelectorAll('[data-jump-bed]').forEach(el => el.onclick = () => {
        const listActive = !presenting && matchMedia('(max-width:719px)').matches && mobileLayout === 'list';
        const target = box.querySelector(`[${listActive ? 'data-result-bed' : 'data-bed-id'}="${CSS.escape(el.dataset.jumpBed)}"]`);
        if (target) { target.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block:'center', inline:'center'}); target.focus({preventScroll:true}); }
        else { const bed = beds.find(b => String(b.id) === el.dataset.jumpBed); if (bed) showDetails(bed); }
    });
    root.querySelector('[data-mobile-search]')?.addEventListener('click', () => root.querySelector('[data-search]')?.focus());
    root.querySelector('[data-mobile-filter]')?.addEventListener('click', () => root.querySelector('.wv-filters')?.scrollIntoView({behavior:'smooth',block:'center'}));
    root.querySelector('[data-mobile-refresh]')?.addEventListener('click', async () => { const fresh = await fetchBoardById(id); if (fresh) { received(fresh); render(); } });
}
async function start() {
    renderSkeleton();
    if (!id) return locked('Thiếu mã sơ đồ.', false);
    try {
        await auth.authStateReady();
        const initial = await fetchBoardById(id); if (!initial) return locked('Sơ đồ không tồn tại hoặc đã bị xóa. Hãy xin người chia sẻ một link mới.', false);
        received(initial); render(); resetRotation(); updateTimer = setInterval(updateAge, 30000);
        let firstSnapshot = true, previous = JSON.stringify(initial);
        unsubscribe = watchBoard(id, value => {
            if (!value) { board = null; resetRotation(); locked('Sơ đồ không còn tồn tại hoặc đã bị thu hồi. Hãy xin link mới.', false); return; }
            const snapshot = JSON.stringify(value), changed = snapshot !== previous;
            previous = snapshot;
            if (changed || !firstSnapshot) { if (changed) received(value, true); else board = displayBoard(value); } else board = displayBoard(value);
            firstSnapshot = false; live.hidden = false; render(); resetRotation();
        }, error);
    } catch (e) { error(e); }
}
window.addEventListener('pagehide', () => { roomMap?.destroy(); unsubscribe?.(); cancelAnimationFrame(attentionFrame); clearInterval(rotationTimer); clearInterval(clockTimer); clearInterval(updateTimer); clearTimeout(flashTimer); });
if (new URLSearchParams(location.search).get('present') === '1') setPresent(true);
start();
let mobileLayout = 'map';
