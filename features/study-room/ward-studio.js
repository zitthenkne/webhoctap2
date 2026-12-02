import { openWardShareModal } from './ward-share.js';
import { mountRoomEditor } from './ward-room-editor.js';
import { mountRoomMap } from './ward-editor-canvas.js';
import { openRoomWizard } from './ward-room-wizard.js';
import { bedTileHtml } from './ward-bed-tile.js';
import { openBedPopover } from './ward-bed-popover.js';
import { openBedChart } from './ward-bed-chart.js';
import { attachBedPeek } from './ward-bed-peek.js';
import { openCommandPalette } from './ward-command-palette.js';
import { openHandover } from './ward-handover.js';
import { deptStatsHtml } from './ward-dept-stats.js';
import { autoNameBeds } from '../medical-record/ward-layout-ops.js';
import { applyBedTemplate, boardHeat, groupProgressByDay, progressDue, roomSummary, dischargeBed, transferPatient, swapPatients, STATUS_SHORT, STATUS_LABELS, sortBeds, FLAG_DEFS, dueTasks, toggleTask, suggestBeds, suggestBedsInBoard } from '../medical-record/ward-logic.js';
import { calcHospitalDays, createBedObj, createRoomObj, createBoardObj, packRoomPosition, mapRecordToBed, wardStats, listBoards, getBoard, saveBoard, loadSharedBoard, retrySync } from '../medical-record/ward-store.js';
import { saveRecord } from '../medical-record/record-store.js';
import * as W from '../medical-record/ward-store.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const emptyArt = `<svg class="wd-empty-art" width="96" height="96" viewBox="0 0 96 96" aria-hidden="true" fill="none" stroke="var(--ward-accent-ink, #8c2353)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M68 21c-5-7-13 0-5 7l5 4 5-4c8-7 0-14-5-7Z" fill="#e86a9f"/><rect x="16" y="43" width="64" height="30" rx="8" fill="#f6c1d6"/><rect x="20" y="46" width="19" height="12" rx="4" fill="white"/><path d="M42 44v28M16 72v8m64-8v8"/></svg>`;
const statuses = STATUS_SHORT;
const options = (items, current) => items.map(([v, label]) => `<option value="${esc(v)}" ${String(v) === String(current) ? 'selected' : ''}>${esc(label)}</option>`).join('');
export const simLabels = { nurse_station:'Trạm điều dưỡng', corridor:'Hành lang', office:'P. Hành chính', duty:'P. Trực', procedure:'P. Thủ thuật', stairs:'Cầu thang', elevator:'Thang máy', other:'Phòng khác' };
const decorLabels = { aisle:'Lối đi', desk:'Bàn trực', cabinet:'Tủ thuốc', sink:'Bồn rửa', door:'Cửa', window:'Cửa sổ', pillar:'Cột/Vách' };
const dirs = ['up','right','down','left'];
const direction = bed => dirs.includes(bed.dir) ? bed.dir : 'up';
const span = n => Number(n) === 2 ? 2 : 1;
const overlaps = (a,b) => a.col < b.col + span(b.w) && a.col + span(a.w) > b.col && a.row < b.row + span(b.h) && a.row + span(a.h) > b.row;
export function bedSvg(gender, occupied, dir = 'up') {
    const color = !occupied ? '#e8d8bf' : gender === 'male' ? '#83bce8' : gender === 'female' ? '#ef9fc2' : '#dbc8d2';
    const angle = ({up:0,right:90,down:180,left:270})[dir] || 0;
    return `<svg aria-hidden="true" width="70" height="70" viewBox="0 0 70 70"><g transform="rotate(${angle} 35 35)"><rect x="13" y="3" width="44" height="64" rx="8" fill="#c99c7d" stroke="#9d7462" stroke-width="2"/><rect x="17" y="7" width="36" height="56" rx="6" fill="#fffaf1"/><rect x="20" y="10" width="30" height="15" rx="5" fill="#fff" stroke="#e7d8cc"/><path d="M18 30 Q35 26 52 30 V58 Q52 62 48 62 H22 Q18 62 18 58Z" fill="${color}" stroke="#b49aa1"/><path d="M19 34 Q35 31 51 34" fill="none" stroke="#fff" opacity=".5"/></g></svg>`;
}
export function decorSvg(kind) {
    const art = { aisle:'<ellipse cx="17" cy="16" rx="4" ry="7"/><ellipse cx="31" cy="30" rx="4" ry="7"/>', desk:'<rect x="6" y="10" width="36" height="28" rx="4" fill="#d7a77e"/><path d="M8 23h32M24 11v26M14 29h5M29 29h5"/>', cabinet:'<rect x="8" y="5" width="32" height="38" rx="4" fill="#e0eee8"/><path d="M24 6v36M18 23h-2m16 0h-2M21 14h6m-3-3v6"/>', sink:'<rect x="5" y="14" width="38" height="27" rx="8" fill="#d8eff3"/><ellipse cx="24" cy="28" rx="12" ry="8" fill="#fff"/><path d="M21 15V9q3-5 7 0v5"/>', door:'<path d="M8 41V7h32M8 41A34 34 0 0 1 42 7M8 41l26-20" fill="none"/>', window:'<rect x="6" y="7" width="36" height="34" rx="3" fill="#ccebf5"/><path d="M24 7v34M6 24h36"/>', pillar:'<rect x="10" y="7" width="28" height="34" rx="4" fill="#d4c6b4"/><path d="M14 12h20M14 36h20"/>', nurse_station:'<path d="M8 13h32l-4 23H12z" fill="#fff"/><path d="M20 23h8m-4-4v8"/>', procedure:'<path d="M20 8h8v12h12v8H28v12h-8V28H8v-8h12z" fill="#efafc4"/>', duty:'<path d="M31 8a16 16 0 1 0 9 28A15 15 0 0 1 31 8z" fill="#f4d48c"/><path d="M36 9v7m-3-3h6"/>', office:'<rect x="9" y="7" width="30" height="34" rx="3" fill="#ead5b9"/><path d="M16 15h17M16 22h17M16 29h12"/>', corridor:'<path d="M6 24h36m-8-8 8 8-8 8M14 16l-8 8 8 8" fill="none"/>', elevator:'<rect x="8" y="5" width="32" height="38" rx="3" fill="#d7eaf2"/><path d="M24 6v36M16 18l3-4 3 4m4 12 3 4 3-4"/>', stairs:'<path d="M6 38h8v-7h8v-7h8v-7h8V9" fill="none"/>', other:'<circle cx="24" cy="24" r="12" fill="#efc6d7"/>' };
    return `<svg aria-hidden="true" width="48" height="48" viewBox="0 0 48 48"><g stroke="#a37e78" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="#d9b4a3">${art[kind] || art.other}</g></svg>`;
}
const dock = (name, tools, current) => {
    const groups = [['Công cụ', tools]];
    return `<div class="wd-dept-dock" role="toolbar">${groups.map(([label, items]) => `<div class="wd-dock-group"><div class="wd-dock-label">${label}</div><div class="wd-palette-grid">${items.map(([v,l]) => `<button type="button" data-${name}-tool="${v}" class="wd-tool-card wd-tool-btn ${current === v ? 'on' : ''}" aria-pressed="${current === v}">${v.startsWith('bed_') || v === 'room' ? bedSvg(v.slice(4),v !== 'bed_empty') : decorSvg(v)}<span>${l}</span></button>`).join('')}</div></div>`).join('')}<p class="wd-dock-tip">Kéo thả hoặc chọn phòng rồi chạm vị trí muốn chuyển.</p></div>`;
};
export const roomTone = role => ({nurse_station:'mint', corridor:'cream', office:'lavender', duty:'butter', on_call:'butter', procedure:'lavender', elevator:'sky', stairs:'sky'})[role] || 'cream';
export function clinicalBed(bed, muted = false) {
    const days = calcHospitalDays(bed.admitDate), date = /^(\d{4})-(\d\d)-(\d\d)$/.exec(bed.admitDate || '');
    const gender = !bed.occupied ? 'Giường trống' : bed.gender === 'male' ? '♂ Nam' : bed.gender === 'female' ? '♀ Nữ' : 'Bệnh nhân';
    return `<span class="wd-bed-head"><span class="wd-bed-svg-sm">${bedSvg(bed.gender, bed.occupied, direction(bed))}</span><b>${esc(bed.name || 'Giường')} · ${gender}</b>${days.valid && bed.occupied ? `<span class="wd-days-chip">Ngày thứ ${days.dayOrdinal}${date ? ` (${date[3]}/${date[2]})` : ''}</span>` : ''}</span>${bed.occupied ? `<p class="wd-bed-patient"><b>${esc(bed.patientName || 'Chưa ghi tên')}</b>${bed.age ? ` · ${esc(bed.age)} tuổi` : ''}</p><p class="wd-bed-dx">${esc(bed.diagnosis || 'Chưa ghi chẩn đoán')}</p><span class="wd-bed-foot">Khám: ${esc(bed.examiner || '—')} ${bed.status ? `<span class="wd-status-pill ${esc(bed.status)}">${esc(statuses[bed.status] || bed.status)}</span>` : ''} ${bed.linkedRecordId ? '<span class="wd-ba-badge">Có BA</span>' : ''}</span>` : ''}`;
}

export function mountWardStudio({ container, scope = 'all', initialBoardId = '', initialRoomId = '', initialBedId = '', getRecords, getFolders, getActiveFolderId, getUser, onToast, onRecordCreated, onOpenRoom, onOpenDept }) {
    let stored = {};
    try { stored = JSON.parse(localStorage.getItem('wd-view-prefs') || '{}') || {}; } catch (_) {}
    const prefs = { density: ['compact','detail'].includes(stored.density) ? stored.density : 'detail', colorBy: ['gender','status','days'].includes(stored.colorBy) ? stored.colorBy : 'gender', layout: ['map','list'].includes(stored.layout) ? stored.layout : '', sort: ['bed','days','status','name'].includes(stored.sort) ? stored.sort : 'bed' };
    let deptSort = 'name';
    try { const saved = localStorage.getItem('wd-dept-sort'); if (['name', 'occupancy', 'critical', 'manual'].includes(saved)) deptSort = saved; } catch (_) {}
    const mobile = () => window.matchMedia('(max-width: 719px)').matches;
    const clampZoom = value => Math.max(0.6, Math.min(1.6, value));
    let viewZoom = 1, scrollLeft = 0, cleanupFloor = () => {}, compactCells = false;
    let syncing = false;
    function showSync() {
        const el = container.querySelector('.wd-sync'); if (!el) return;
        const info = W.getSyncState(boardId) || {}, state = info.state || 'local';
        const mins = info.lastSyncedAt ? Math.max(0, Math.floor((Date.now() - new Date(info.lastSyncedAt).getTime()) / 60000)) : 0;
        const label = state === 'synced' ? (info.lastSyncedAt ? `Đồng bộ ${mins} phút trước` : 'Đã đồng bộ') : ({saving:'Đang lưu', error:'Lỗi đồng bộ', local:'Chỉ trên máy'})[state] || 'Chỉ trên máy';
        el.innerHTML = `<span class="wd-sync-state is-${esc(state)}"><i class="fa-solid ${({synced:'fa-cloud',saving:'fa-rotate fa-spin',error:'fa-triangle-exclamation',local:'fa-mobile-screen'})[state] || 'fa-mobile-screen'}" aria-hidden="true"></i> ${esc(label)}</span> <button type="button" class="wd-sync-now" data-action="sync-now" aria-label="Đồng bộ ngay" ${syncing ? 'disabled' : ''}><i class="fa-solid fa-rotate ${syncing ? 'fa-spin' : ''}" aria-hidden="true"></i></button>${state === 'error' ? ' <button type="button" data-action="retry-sync">Thử lại</button>' : ''}`;
    }
    function showOffline() { const el = container.querySelector('.wd-offline'); if (!el) return; const n = W.pendingCount(); el.hidden = navigator.onLine; el.innerHTML = `<i class="fa-solid fa-wifi" aria-hidden="true"></i> Đang ngoại tuyến${n ? ` · ${n} thay đổi chờ đồng bộ` : ''}`; }
    async function syncNow() { if (syncing) return; syncing = true; showSync(); try { await W.syncWardNow(); } catch (_) { onToast?.('Không thể đồng bộ', 'error'); } finally { syncing = false; showSync(); showOffline(); } }
    const syncListener = e => { if (String(e.detail?.id) === String(boardId) && e.detail?.error?.code === 'permission-denied' && isShared()) { readOnly = true; editBeds = false; onToast?.('Chủ phòng đã tắt quyền chỉnh sửa', 'error'); render(); } showSync(); showOffline(); };
    const networkListener = () => { showOffline(); if (navigator.onLine) syncNow(); };
    window.addEventListener('ward-sync', syncListener);
    window.addEventListener('online', networkListener); window.addEventListener('offline', networkListener);
    const syncTimer = setInterval(showSync, 60000);
    try { const saved = Number(sessionStorage.getItem('wd-view-zoom')); if (saved > 0 && Number.isFinite(saved)) viewZoom = clampZoom(saved); } catch (_) {}
    function setZoom(value) {
        viewZoom = clampZoom(value);
        container.querySelector('.wd-floor')?.style.setProperty('--view-zoom', viewZoom);
        const label = container.querySelector('.wd-zoom-val');
        if (label) label.textContent = `${Math.round(viewZoom * 100)}%`;
        const scroller = container.querySelector('.wd-floor-scroll'), hint = container.querySelector('.wd-pan-hint');
        if (scroller && hint) { let seen = false; try { seen = localStorage.getItem('wd-pan-hint-seen') === '1'; } catch (_) {} hint.hidden = !mobile() || seen || scroller.scrollWidth <= scroller.clientWidth + 1; }
        try { sessionStorage.setItem('wd-view-zoom', String(viewZoom)); } catch (_) {}
    }
    function bindFloor() {
        const scroller = container.querySelector('.wd-floor-scroll'), hint = container.querySelector('.wd-pan-hint');
        if (!scroller) return;
        if (scope === 'room') {
            const grid = scroller.querySelector('.wd-bed-grid');
            const fit = () => {
                if (!grid || !scroller.clientWidth) return;
                grid.style.zoom = '1';
                const naturalWidth = grid.scrollWidth;
                grid.style.zoom = String(Math.min(1, scroller.clientWidth / Math.max(1, naturalWidth)));
            };
            let resizeTimer;
            const observer = new ResizeObserver(() => {
                fit();
                clearTimeout(resizeTimer);
                resizeTimer = setTimeout(() => {
                    const next = cellsAreCompact(room(board()));
                    if (next !== compactCells && !patientDrag) { compactCells = next; render(); }
                }, 150);
            });
            observer.observe(scroller); fit();
            cleanupFloor = () => { clearTimeout(resizeTimer); observer.disconnect(); };
            return;
        }
        scroller.dataset.scroll = 'intentional';
        let seen = false, pinch = null, userPan = false;
        try { seen = localStorage.getItem('wd-pan-hint-seen') === '1'; } catch (_) {}
        const updateHint = () => { if (hint) hint.hidden = !mobile() || seen || scroller.scrollWidth <= scroller.clientWidth + 1; };
        const onScroll = () => { if (userPan && Math.abs(scroller.scrollLeft - userPan) > 1) { seen = true; userPan = false; try { localStorage.setItem('wd-pan-hint-seen', '1'); } catch (_) {} updateHint(); } };
        const startPan = () => { userPan = scroller.scrollLeft || 0.00001; };
        const points = touches => ({ x:(touches[0].clientX + touches[1].clientX) / 2, y:(touches[0].clientY + touches[1].clientY) / 2, distance:Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY) });
        const move = e => {
            if (!pinch || e.touches.length !== 2) return;
            if (e.cancelable) e.preventDefault();
            const p = points(e.touches), rect = scroller.getBoundingClientRect();
            const next = clampZoom(pinch.zoom * p.distance / pinch.distance), ratio = next / pinch.zoom;
            setZoom(next);
            scroller.scrollLeft = pinch.x * ratio - (p.x - rect.left);
            scroller.scrollTop = pinch.y * ratio - (p.y - rect.top);
            updateHint();
        };
        const end = e => { if (e.touches.length < 2) { pinch = null; scroller.removeEventListener('touchmove', move); } };
        const start = e => {
            if (!mobile()) return;
            if (e.touches.length === 1) { startPan(); return; }
            if (e.touches.length !== 2) return;
            const p = points(e.touches), rect = scroller.getBoundingClientRect();
            if (!p.distance) return;
            userPan = false;
            pinch = { zoom:viewZoom, distance:p.distance, x:scroller.scrollLeft + p.x - rect.left, y:scroller.scrollTop + p.y - rect.top };
            scroller.addEventListener('touchmove', move, { passive:false });
        };
        scroller.addEventListener('touchstart', start, { passive:true });
        scroller.addEventListener('touchend', end); scroller.addEventListener('touchcancel', end);
        scroller.addEventListener('scroll', onScroll, { passive:true });
        scroller.addEventListener('wheel', startPan, { passive:true }); scroller.addEventListener('pointerdown', startPan, { passive:true });
        window.addEventListener('resize', updateHint);
        scroller.scrollLeft = scrollLeft; updateHint();
        cleanupFloor = () => { scroller.removeEventListener('touchstart', start); scroller.removeEventListener('touchmove', move); scroller.removeEventListener('touchend', end); scroller.removeEventListener('touchcancel', end); scroller.removeEventListener('scroll', onScroll); scroller.removeEventListener('wheel', startPan); scroller.removeEventListener('pointerdown', startPan); window.removeEventListener('resize', updateHint); };
    }
    let peek = null, roomMap = null, focusBed = '';
    let boardId = initialBoardId || (scope === 'all' ? new URLSearchParams(location.search).get('board') : '') || '', roomId = initialRoomId, pendingBedId = initialBedId, tab = 'map', filter = 'all', keyword = '', editRooms = false, editBeds = false, drawer = '', draft = null, wizard = null, dragging = null, picked = null, destroyed = false, deptTool = 'move', editor = null, popover = null, loadingBoard = !!boardId && !listBoards().some(b => String(b.id) === String(boardId));
    const sharedLink = new URLSearchParams(location.search).get('shared') === '1';
    let readOnly = sharedLink;
    if (sharedLink && boardId) loadingBoard = true;
    if (scope === 'room' && (!initialBoardId || !initialRoomId)) { try { const last = JSON.parse(localStorage.getItem('wd-last-room') || 'null'), saved = last && getBoard(last.boardId); if (saved?.rooms?.some(r => String(r.id) === String(last.roomId) && r.kind !== 'sim_room')) { boardId = last.boardId; roomId = last.roomId; loadingBoard = false; } } catch (_) {} }
    function syncRoomUrl(bedId = '') { if (scope !== 'room') return; const url = new URL(location.href); if (boardId) url.searchParams.set('board', boardId); else url.searchParams.delete('board'); if (roomId) url.searchParams.set('room', roomId); else url.searchParams.delete('room'); if (bedId) url.searchParams.set('bed', bedId); else url.searchParams.delete('bed'); history.replaceState(history.state, '', url); }
    const board = () => { const value = getBoard(boardId); if (value && sharedLink && !readOnly) value._sharedEdit = true; return value; };
    const isShared = () => sharedLink || !!(board()?.userId && getUser?.()?.uid && board().userId !== getUser().uid);
    const room = b => b?.rooms?.find(r => r.id === roomId && r.kind !== 'sim_room');
    const persist = b => { if (readOnly && isShared()) return; if (b.gridRows != null) b.rooms.forEach(r => { r._gridRows = b.gridRows; }); saveBoard(b); render(); };
    const selected = (b, id) => b.rooms.find(r => r.id === id);
    const findBed = (b, id) => room(b)?.beds.find(x => String(x.id) === String(id));
    const filters = new Set();
    let hideNames = Boolean(stored.hideNames), undoTimer, undoNotice, palette, searchTimer, searchIndex = 0, gesture = null;
    let flashBed = '';
    try { const jump = JSON.parse(sessionStorage.getItem('wd-search-jump') || 'null'); if (scope === 'room' && jump && String(jump.board) === String(boardId) && String(jump.room) === String(roomId)) { flashBed = String(jump.bed); sessionStorage.removeItem('wd-search-jump'); } } catch (_) {}
    const shownName = name => hideNames ? W.maskName(name) : name;
    function undoable(snapshot, label, dischargeId) {
        clearTimeout(undoTimer); undoNotice?.remove();
        const notice = document.createElement('div'); notice.className = 'wd-feature-toast'; notice.setAttribute('role', 'status');
        notice.append(document.createTextNode(label + ' '));
        const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Hoàn tác';
        button.onclick = () => { clearTimeout(undoTimer); popover?.close(); if (dischargeId) W.removeDischarge?.(snapshot.id, dischargeId); saveBoard(snapshot); boardId = snapshot.id; render(); notice.remove(); undoNotice = null; };
        notice.append(button); document.body.append(notice); undoNotice = notice;
        undoTimer = setTimeout(() => { notice.remove(); undoNotice = null; }, 5000);
    }
    const localDay = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
    function tasksFor(r) {
        return W.todayTasks?.(r, new Date()) ?? (r?.beds || []).flatMap(bed => {
            if (!bed.occupied) return [];
            const days = calcHospitalDays(bed.admitDate);
            return [[progressDue(bed), 'due', 'Chưa khám'], [bed.status === 'critical', 'critical', 'Nặng'], [days.valid && days.days >= 14, 'longStay', 'Nằm lâu'], [days.valid && days.days === 0, 'new', 'Mới nhập']].filter(x => x[0]).map(([,kind,label]) => ({bedId:bed.id, kind, label}));
        });
    }
    let railCollapsed = false;
    try { railCollapsed = localStorage.getItem('wd-rail-collapsed') === 'true'; } catch (_) {}
    function todayRail(b, r) {
        const grouped = new Map();
        for (const task of tasksFor(r)) {
            const bed = (r.beds || []).find(x => String(x.id) === String(task.bedId));
            if (!bed) continue;
            const key = String(bed.id);
            if (!grouped.has(key)) grouped.set(key, {bed, kinds:new Set()});
            grouped.get(key).kinds.add(task.kind);
        }
        for (const bed of r.beds || []) if (bed.occupied && dueTasks(bed).length && !grouped.has(String(bed.id))) grouped.set(String(bed.id), {bed, kinds:new Set()});
        const tasks = [...grouped.values()], labels = {due:['due','Chưa khám'], critical:['critical','Nặng'], longStay:['long','≥14 ngày'], new:['new','Mới nhập']};
        const items = tasks.map(({bed, kinds}) => {
            const name = shownName(bed.patientName) || 'Chưa ghi tên', bedName = bed.name || 'Giường', shortBed = bedName.match(/\d+/)?.[0];
            const badges = Object.entries(labels).filter(([kind]) => kinds.has(kind)).map(([, [cls, label]]) => `<span class="wd-badge is-${cls}">${label}</span>`).join('');
            const due = dueTasks(bed);
            return `<li class="wd-task"><button type="button" class="wd-task-main" data-feature-open="${esc(bed.id)}"><span class="wd-task-heading"><span class="wd-task-bed">${esc(shortBed ? `G${shortBed}` : bedName)}</span><span class="wd-task-name" title="${esc(name)}">${esc(name)}</span></span><span class="wd-task-badges">${badges}${due.length ? `<span class="wd-task-due-count">${due.length} việc</span>` : ''}</span></button>${kinds.has('due') ? `<button type="button" class="wd-task-done" data-examined="${esc(bed.id)}" aria-label="Đã khám ${esc(bedName)}"><i class="fa-solid fa-check"></i><span>Đã khám</span></button>` : ''}${due.length ? `<div class="wd-task-due-list">${due.slice(0,2).map(task => `<button type="button" data-task-bed="${esc(bed.id)}" data-task-id="${esc(task.id)}"><span aria-hidden="true"></span>${esc(task.text)}</button>`).join('')}</div>` : ''}</li>`;
        }).join('');
        const discharged = W.listDischarges(b.id, {days:7}).filter(x => String(x.roomId) === String(r.id));
        const dischargeItems = discharged.map(x => { const d = new Date(x.dischargedAt), name = shownName(x.bed.patientName) || 'Chưa ghi tên', bedName = x.bed.name || 'Giường', number = bedName.match(/\d+/)?.[0]; return `<li class="wd-task"><div class="wd-task-main"><span class="wd-task-name">${esc(name)}</span><small class="wd-discharge-meta">${esc(number ? `G${number}` : bedName)} · ra ngày ${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}</small></div><button type="button" class="wd-task-done" data-restore-discharge="${esc(x.id)}">Khôi phục</button></li>`; }).join('');
        return `<aside class="wd-rail ${railCollapsed ? 'is-collapsed' : ''}"><button type="button" class="wd-rail-toggle wd-rail-expand" data-action="toggle-rail" aria-label="${railCollapsed ? 'Mở rộng' : 'Thu gọn'} thanh bên" title="${railCollapsed ? 'Mở rộng' : 'Thu gọn'} thanh bên"><i class="fa-solid fa-angles-${railCollapsed ? 'left' : 'right'}" aria-hidden="true"></i></button><div class="wd-rail-counts" aria-label="Số việc và bệnh nhân cần chú ý"><i class="fa-solid fa-list-check" aria-hidden="true"></i><span>${tasks.length}</span><i class="fa-solid fa-heart-pulse" aria-hidden="true"></i><span>${(r.beds || []).filter(bed => bed.occupied && ['critical', 'watch'].includes(bed.status)).length}</span></div><details class="wd-rail-card" ${matchMedia('(min-width:1100px)').matches ? 'open' : ''}><summary><h2>Việc hôm nay</h2><span class="wd-count">${tasks.length}</span><button type="button" class="wd-rail-toggle wd-rail-collapse" data-action="toggle-rail" aria-label="${railCollapsed ? 'Mở rộng' : 'Thu gọn'} thanh bên" title="${railCollapsed ? 'Mở rộng' : 'Thu gọn'} thanh bên"><i class="fa-solid fa-angles-${railCollapsed ? 'left' : 'right'}" aria-hidden="true"></i></button></summary>${tasks.length ? `<ul class="wd-task-list">${items}</ul>${tasks.length > 6 ? `<button type="button" data-action="tasks-all">Xem tất cả (${tasks.length})</button>` : ''}` : '<p class="wd-empty-note"><i class="fa-regular fa-circle-check"></i> Không có việc cần làm</p>'}</details>${attention(r)}${discharged.length ? `<details class="wd-rail-card"><summary><h2>Đã ra viện 7 ngày</h2><span class="wd-count">${discharged.length}</span></summary><ul class="wd-task-list is-all">${dischargeItems}</ul></details>` : ''}</aside>`;
    }
    function roomFlowMeta(b, r) {
        const flow = W.roomFlow?.(r, new Date()) ?? {admittedToday:(r.beds || []).filter(x => x.occupied && String(x.admitDate || '').slice(0,10) === localDay()).length};
        const out = W.dischargesToday?.(b.id, r.id) ?? (W.listDischarges?.(b.id, {days:1}) || []).filter(x => String(x.roomId) === String(r.id) && localDay(new Date(x.dischargedAt)) === localDay()).length;
        return flow.admittedToday || out ? `Nhập ${flow.admittedToday || 0} · Ra ${out} hôm nay` : '';
    }
    function roomRatio(s) {
        const other = Math.max(0, s.occupied - s.male - s.female), total = s.total || 1;
        return `<div class="wd-ratio-wrap"><div class="wd-ratio" role="img" aria-label="Nam ${s.male}, nữ ${s.female}, khác ${other}, trống ${s.empty}">${[s.male,s.female,other,s.empty].map((n,i) => `<i title="${['Nam','Nữ','Khác','Trống'][i]} ${n}" style="flex:${n / total}"></i>`).join('')}</div><div class="wd-ratio-legend"><span>Nam</span><span>Nữ</span><span>Khác</span><span>Trống</span></div></div>`;
    }
    function restoreDischarge(entry, bedId) {
        const b = board(), r = room(b), bed = r?.beds.find(x => String(x.id) === String(bedId));
        if (!bed || bed.occupied) { onToast?.('Giường đích không còn trống', 'error'); return false; }
        const position = Object.fromEntries(['id','name','col','row','w','h','dir'].map(key => [key, bed[key]]));
        Object.assign(bed, structuredClone(entry.bed), position); saveBoard(b); W.removeDischarge(b.id, entry.id); render(); onToast?.('Đã khôi phục bệnh nhân'); return true;
    }
    function openAdmit(restore = null) {
        const b = board(); if (!b) return;
        const dialog = document.createElement('div'); dialog.className = 'wd-feature-overlay';
        dialog.innerHTML = `<section class="wd-feature-dialog" role="dialog" aria-modal="true" aria-label="Gợi ý giường"><h2>Nhận bệnh nhân</h2><label>Giới tính <select data-gender-choice><option value="">Chưa chọn</option><option value="male">Nam</option><option value="female">Nữ</option></select></label><div data-suggestions></div><button type="button" data-close>Đóng</button></section>`;
        const draw = () => { const gender = dialog.querySelector('select').value; if (!gender && !restore) { dialog.querySelector('[data-suggestions]').innerHTML = '<p>Chọn giới tính để xem gợi ý.</p>'; return; } const suggestions = scope === 'room' ? suggestBeds(room(b), {gender}).map(x => ({...x, roomId})) : suggestBedsInBoard(b, {gender}); dialog.querySelector('[data-suggestions]').innerHTML = suggestions.slice(0,5).map(x => { const r = b.rooms.find(y => String(y.id) === String(x.roomId)), bed = r?.beds.find(y => String(y.id) === String(x.bedId)); return bed ? `<button type="button" data-suggest-room="${esc(r.id)}" data-suggest-bed="${esc(bed.id)}">${esc(r.name)} · ${esc(bed.name)} · ${esc(x.reason)}</button>` : ''; }).join('') || '<p>Không còn giường trống.</p>'; };
        if (restore) { dialog.querySelector('h2').textContent = `Khôi phục ${restore.bed.patientName || 'bệnh nhân'}`; dialog.querySelector('select').value = restore.bed.gender || ''; }
        dialog.addEventListener('change', draw); dialog.addEventListener('click', e => { const choice = e.target.closest('[data-suggest-bed]'); if (choice) { if (restore) { if (restoreDischarge(restore, choice.dataset.suggestBed)) dialog.remove(); return; } dialog.remove(); if (scope === 'dept' && onOpenRoom) { onOpenRoom(b.id, choice.dataset.suggestRoom, choice.dataset.suggestBed); return; } roomId = choice.dataset.suggestRoom; editBeds = false; render(); openChart(choice.dataset.suggestBed, 'patient'); } else if (e.target === dialog || e.target.closest('[data-close]')) dialog.remove(); }); document.body.append(dialog); draw(); dialog.querySelector('select').focus();
    }
    function showHandover() { openHandover({ board: board(), roomId: scope === 'room' ? roomId : null, hideNames }); }
    function showCommands() {
        const b = board(); if (!b) return;
        const rooms = b.rooms.filter(x => x.kind !== 'sim_room');
        const beds = rooms.flatMap(r => (r.beds || []).map(bed => ({...bed, roomId:r.id, roomName:r.name, patientName:shownName(bed.patientName)})));
        const commands = [{id:'admit',label:'Nhận bệnh nhân'}, {id:'transfer',label:'Chuyển giường'}, {id:'discharge',label:'Xuất viện'}, {id:'handover',label:'Giao ban'}, {id:'share',label:'Chia sẻ'}, {id:'arrange',label:'Sắp xếp'}, ...rooms.map(r => ({id:`room:${r.id}`,label:`Đến ${r.name}`}))];
        palette = openCommandPalette({commands, beds, onJumpBed: bed => { if (scope === 'dept' && onOpenRoom) { onOpenRoom(b.id, bed.roomId, bed.id); return; } roomId = bed.roomId; editBeds = false; render(); openChart(bed.id); }, onRun: id => {
            if (readOnly && ['admit', 'transfer', 'discharge', 'arrange'].includes(id)) { onToast?.('Link này chỉ cho xem'); return; }
            if (id === 'admit') return openAdmit();
            if (id.startsWith('room:')) { const next = id.slice(5); if (scope === 'dept' && onOpenRoom) onOpenRoom(b.id, next); else { roomId = next; editBeds = false; syncRoomUrl(); render(); } return; }
            if (id === 'share') { openWardShareModal({board:b, roomId:scope === 'room' ? roomId : null}); return; }
            if (id === 'arrange') { if (scope === 'dept') { editRooms = true; tab = 'map'; } else editBeds = true; render(); return; }
            if (id === 'handover') { showHandover(); return; }
            const bed = (room(b)?.beds || []).find(x => x.occupied); if (bed) openChart(bed.id); else onToast?.('Chọn phòng có bệnh nhân trước', 'error');
        }});
    }
    const normalize = s => W.normalizeVi?.(s) ?? String(s ?? '').toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    const searchMatch = bed => W.matchBed?.(bed, keyword) ?? normalize([bed.name, bed.patientName, bed.diagnosis, bed.examiner, bed.note, bed.notes].join(' ')).includes(normalize(keyword));
    function searchResults() {
        const input = container.querySelector('.wd-dept-toolbar [data-field="search"]');
        if (!input) return;
        let wrap = input.parentElement;
        if (!wrap.classList.contains('wd-search-wrap')) { wrap = document.createElement('div'); wrap.className = 'wd-search-wrap'; input.before(wrap); wrap.append(input); }
        wrap.querySelector('.wd-search-results')?.remove();
        if (!keyword.trim()) return;
        const groups = (board()?.rooms || []).filter(r => r.kind !== 'sim_room').map(r => ({ room:r, beds:(r.beds || []).filter(searchMatch) })).filter(g => g.beds.length);
        const panel = document.createElement('div'); panel.className = 'wd-search-results'; panel.setAttribute('role', 'listbox');
        let index = 0;
        panel.innerHTML = groups.map(g => `<div class="wd-search-group">${esc(g.room.name || 'Phòng')}</div>${g.beds.map(bed => `<button type="button" role="option" data-search-room="${esc(g.room.id)}" data-search-bed="${esc(bed.id)}" data-search-index="${index++}">${markText(bed.name || 'Giường')} · ${markText(shownName(bed.patientName) || 'Giường trống')} · ${markText(bed.diagnosis || '—')}</button>`).join('')}`).join('') || '<div class="wd-search-group">Không có kết quả</div>';
        wrap.append(panel); searchIndex = Math.min(searchIndex, Math.max(0, index - 1));
        panel.querySelector(`[data-search-index="${searchIndex}"]`)?.classList.add('is-active');
    }
    function jumpSearch(button) {
        const b = board(); if (!b || !button) return;
        try { sessionStorage.setItem('wd-search-jump', JSON.stringify({board:b.id, room:button.dataset.searchRoom, bed:button.dataset.searchBed})); } catch (_) {}
        if (onOpenRoom) onOpenRoom(b.id, button.dataset.searchRoom);
    }
    const matchesFilter = (bed, value) => value === 'all' || (value.startsWith('flag:') ? bed.occupied && (bed.flags || []).includes(value.slice(5)) : value === 'due' ? progressDue(bed) : value === 'long' ? bed.occupied && calcHospitalDays(bed.admitDate).valid && calcHospitalDays(bed.admitDate).days >= 14 : value === 'empty' ? !bed.occupied : value === 'watch' ? bed.occupied && ['watch', 'critical'].includes(bed.status) : bed.occupied && bed.gender === value);
    const match = bed => searchMatch(bed) && [...filters].every(value => matchesFilter(bed, value));
    const activeFilter = value => value === 'all' ? filters.size === 0 : filters.has(value);
    const markText = value => {
        const text = String(value ?? ''), query = normalize(keyword.trim());
        if (!query) return esc(text);
        const chars = Array.from(text), normalized = chars.map(normalize), joined = normalized.join(''), start = joined.indexOf(query);
        if (start < 0) return esc(text);
        let offset = 0, first = -1, last = 0;
        normalized.forEach((part, i) => { if (first < 0 && offset + part.length > start) first = i; if (offset < start + query.length) last = i + 1; offset += part.length; });
        return first < 0 ? esc(text) : `${esc(chars.slice(0, first).join(''))}<mark>${esc(chars.slice(first, last).join(''))}</mark>${esc(chars.slice(last).join(''))}`;
    };
    function cellsAreCompact(r) {
        const grid = container.querySelector('.wd-bed-grid');
        const width = grid?.parentElement?.clientWidth || container.clientWidth;
        const cols = Math.max(2, Math.min(12, Math.floor(Number(r?.bedCols) || 2)));
        const gap = grid ? parseFloat(getComputedStyle(grid).columnGap) || 0 : 0;
        return (width - gap * (cols - 1)) / cols < 140;
    }
    function card(bed, aisle) {
        return `<div class="wd-bed-card ${scope === 'room' ? 'wd-view-tile' : ''} ${!bed.occupied ? 'empty is-empty' : esc(bed.gender)} dir-${direction(bed)} ${span(bed.w) === 2 ? 'w2' : ''} ${span(bed.h) === 2 ? 'h2' : ''} ${match(bed) ? (scope === 'room' && (keyword || filter !== 'all') ? 'is-highlight' : '') : (scope === 'room' ? 'is-dim' : 'wd-muted')}" ${scope === 'room' && bed.occupied ? 'draggable="true"' : ''} data-bed="${esc(bed.id)}" data-bed-id="${esc(bed.id)}" role="button" tabindex="${scope !== 'room' || String(bed.id) === focusBed ? 0 : -1}" style="z-index:1;grid-column:${bed.col + 1} / span ${span(bed.w)};grid-row:${bed.row + 1 + (aisle != null && bed.row > aisle ? 1 : 0)} / span ${span(bed.h)}">${scope === 'room' ? bedTileHtml(bed, { mode: 'view', hideNames, density:compactCells ? 'compact' : prefs.density, colorBy:prefs.colorBy, highlight: match(bed) && !!(keyword || filter !== 'all') }) : clinicalBed(bed)}</div>`;
    }
    const layoutFor = r => prefs.layout || (mobile() && (container.clientWidth - 48) / Math.max(2, Number(r?.bedCols) || 2) < 64 ? 'list' : 'map');
    function viewBar(r) {
        const group = (key, label, items) => `<div class="wd-seg" data-pref="${key}" role="group" aria-label="${label}">${items.map(([v,l]) => { const active = (key === 'layout' ? layoutFor(r) : prefs[key]) === v; return `<button type="button" data-value="${v}" class="${active ? 'is-active' : ''}" aria-pressed="${active}">${l}</button>`; }).join('')}</div>`;
        const density = group('density','Mật độ',[['compact','Gọn'],['detail','Chi tiết']]);
        const color = group('colorBy','Tô màu',[['gender','Giới'],['status','Tình trạng'],['days','Số ngày']]);
        const layout = group('layout','Bố cục',[['map','Sơ đồ'],['list','Danh sách']]);
        return `<div class="wd-viewbar"><h2>Sơ đồ</h2><div class="wd-viewbar-actions">${layout}<details class="wd-options"><summary><i class="fa-solid fa-sliders"></i><span>Hiển thị</span></summary><div class="wd-options-panel"><div><span class="wd-options-label">Mật độ</span>${density}</div><div><span class="wd-options-label">Tô màu</span>${color}</div></div></details>${layoutFor(r) === 'list' ? `<select class="wd-sort" aria-label="Sắp xếp">${options([['bed','Theo giường'],['days','Ngày nằm'],['status','Tình trạng'],['name','Tên']], prefs.sort)}</select>` : ''}</div></div>`;
    }
    function attention(r) {
        const beds = (r.beds || []).filter(bed => bed.occupied && ['critical', 'watch'].includes(bed.status));
        const items = beds.map(bed => {
            const name = shownName(bed.patientName) || 'Chưa ghi tên', bedName = bed.name || 'Giường', number = bedName.match(/\d+/)?.[0];
            return `<li class="wd-task"><button type="button" class="wd-task-main" data-jump-bed="${esc(bed.id)}"><span class="wd-task-heading"><span class="wd-task-bed">${esc(number ? `G${number}` : bedName)}</span><span class="wd-task-name" title="${esc(name)}">${esc(name)}</span></span><span class="wd-task-badges"><span class="wd-badge is-${bed.status}">${bed.status === 'critical' ? 'Nặng' : 'Theo dõi'}</span></span></button></li>`;
        }).join('');
        return beds.length ? `<details class="wd-rail-card" open><summary><h2>Cần chú ý</h2><span class="wd-count">${beds.length}</span></summary><ul class="wd-task-list is-all">${items}</ul></details>` : (!(r.beds || []).some(bed => bed.occupied) ? `<details class="wd-rail-card" open><summary><h2>Bệnh nhân</h2></summary><div class="wds-empty">${emptyArt}<p>Phòng chưa có bệnh nhân</p></div></details>` : '');
    }
    function listRow(bed) {
        const days = calcHospitalDays(bed.admitDate), gender = bed.gender === 'male' ? 'Nam' : bed.gender === 'female' ? 'Nữ' : '';
        const clinical = (label, value, className = '') => value ? `<span class="${className}" title="${esc(value)}"><span class="wd-bed-row-label">${label}</span>${markText(value)}</span>` : '';
        const groups = groupProgressByDay(bed), latestDay = groups[0], latestEntry = latestDay?.entries?.[0];
        const progress = latestEntry ? `${latestDay.hospitalDay ? `Ngày ${latestDay.hospitalDay} · ` : ''}${latestDay.label} ${String(latestEntry.dt || '').slice(11,16)} — ${latestEntry.note || ''}. Xử trí: ${latestEntry.plan || ''}` : '';
        if (!bed.occupied) return `<div class="wd-bed-row is-empty ${match(bed) ? '' : 'is-dim'}" ${match(bed) ? '' : 'hidden'} data-bed="${esc(bed.id)}" data-bed-id="${esc(bed.id)}" role="button" tabindex="${String(bed.id) === focusBed ? 0 : -1}"><b>${esc(bed.name || 'Giường')} · Giường trống</b><button type="button" data-quick-admit="${esc(bed.id)}">Nhận</button></div>`;
        return `<div class="wd-bed-row is-${esc(bed.status || 'none')} ${match(bed) ? '' : 'is-dim'}" data-bed="${esc(bed.id)}" data-bed-id="${esc(bed.id)}" role="button" tabindex="${String(bed.id) === focusBed ? 0 : -1}"><b>${markText(bed.name || 'Giường')}</b><span>${markText(shownName(bed.patientName) || 'Chưa ghi tên')}</span><span>${esc([bed.age ? `${bed.age} tuổi` : '',gender].filter(Boolean).join(' · '))}</span>${days.valid ? `<span>Ngày ${days.dayOrdinal}</span>` : ''}<span>${esc(statuses[bed.status] || '')}</span>${clinical('Lý do', bed.admitReason)}${clinical('Bệnh sử', bed.history, 'wd-bed-row-history')}${clinical('Chẩn đoán', bed.diagnosis)}${latestEntry || progressDue(bed) ? `<span class="wd-bed-row-progress"><span class="wd-bed-row-label">Theo dõi</span>${progressDue(bed) ? '<span class="wd-due-chip">Chưa khám hôm nay</span> ' : ''}${esc(progress)}${latestEntry ? `<button type="button" class="wd-tile-more" data-open-progress="${esc(bed.id)}" aria-label="Xem chi tiết theo dõi diễn tiến"><i class="fa-solid fa-clock-rotate-left"></i> Xem chi tiết</button>` : ''}</span>` : ''}${bed.linkedRecordId ? `<button type="button" class="wd-tile-rec" data-open-record="${esc(bed.id)}" aria-label="Mở bệnh án"><i class="fa-solid fa-file-medical"></i></button>` : ''}</div>`;
    }
    function roomHero(b, r, boards) {
        const stat = r ? wardStats(b, r.id) : null;
        const pct = stat?.totalBeds ? Math.round(stat.occupiedBeds * 100 / stat.totalBeds) : 0;
        const date = new Date(Number(b?._t) || NaN);
        const updated = Number.isNaN(date.getTime()) ? 'Chưa cập nhật' : `Cập\u00a0nhật\u00a0${new Intl.DateTimeFormat('vi-VN', {hour:'2-digit', minute:'2-digit'}).format(date)}`;
        const summary = r ? roomSummary(r) : null;
        const pills = stat ? [['all','Tất cả',stat.totalBeds],['male','Nam',stat.maleCount],['female','Nữ',stat.femaleCount],['watch','Theo dõi / Nặng',stat.watchCount + stat.criticalCount],['empty','Trống',stat.totalBeds - stat.occupiedBeds],['due','Chưa khám hôm nay',summary.due],['long','≥14 ngày',summary.longStay]] : [];
        return `<div class="wd-shell"><section class="wd-roomhero"><div class="wd-roomhero-top"><div class="wd-crumb"><button type="button" class="wd-back" data-action="open-dept" aria-label="Sơ đồ khoa"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button>${b ? `<select class="wd-crumb-select" data-field="board" aria-label="Chọn khoa">${options(boards.map(x => [x.id,x.title || x.departmentName || 'Khoa']), boardId)}</select><span aria-hidden="true">›</span><select class="wd-crumb-select" data-field="room" aria-label="Chọn phòng">${options(b.rooms.filter(x => x.kind !== 'sim_room').map(x => [x.id,x.name]), roomId)}</select>` : ''}</div><div class="wd-roomhero-actions">${b ? `<button type="button" class="wd-btn--primary wd-admit-btn" data-action="admit-suggest"><i class="fa-solid fa-user-plus"></i><span>Nhận bệnh nhân</span></button><div class="wd-segment" aria-label="Chế độ phòng"><button type="button" data-action="view-beds" class="${!editBeds ? 'is-active' : ''}" aria-pressed="${!editBeds}">Xem</button><button type="button" data-action="edit-beds" class="${editBeds ? 'is-active' : ''}" aria-pressed="${editBeds}">Sắp xếp</button></div><button type="button" data-action="handover" aria-label="Giao ban"><i class="fa-solid fa-clipboard" aria-hidden="true"></i><span>Giao ban</span></button><button type="button" data-action="share-room" aria-label="Chia sẻ phòng"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i></button>` : ''}<details><summary aria-label="Thêm lựa chọn"><i class="fa-solid fa-ellipsis" aria-hidden="true"></i></summary><button type="button" data-action="create">Tạo khoa mới</button>${b ? `<button type="button" class="wd-only-m" data-action="handover">Giao ban</button><button type="button" class="wd-only-m" data-action="share-room">Chia sẻ phòng</button><button type="button" data-action="share-board">Chia sẻ cả khoa</button><button type="button" data-action="toggle-names" aria-pressed="${hideNames}">${hideNames ? 'Hiện tên' : 'Ẩn tên'}</button><button type="button" data-action="commands">Bảng lệnh <kbd>Ctrl K</kbd></button>` : ''}</details></div></div>${b ? `<div class="wd-roomhero-main"><div><h1 class="wd-roomhero-title">${esc(r?.name || 'Bệnh phòng')} ${r ? '<button type="button" data-action="edit-room-info" aria-label="Sửa thông tin phòng"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>' : ''}</h1><p class="wd-roomhero-meta">${[b.departmentName || b.title,b.hospitalName,updated,r ? roomFlowMeta(b,r) : ''].filter(Boolean).map(esc).join(' · ')}</p></div><div class="wd-occ" style="--pct:${pct}" role="img" title="${stat?.occupiedBeds || 0}/${stat?.totalBeds || 0} giường đang có bệnh nhân" aria-label="${stat?.occupiedBeds || 0}/${stat?.totalBeds || 0} giường đang có bệnh nhân"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.915" fill="none" stroke="var(--hp-soft, #fdeef4)" stroke-width="3"></circle><circle cx="18" cy="18" r="15.915" fill="none" stroke="var(--hp, #f4a9c6)" stroke-width="3" stroke-dasharray="${pct} 100" transform="rotate(-90 18 18)"></circle></svg><span>${pct}%</span></div>${!editBeds ? `<div class="wd-stat-pills">${pills.filter(([v,,n]) => v === 'all' || n > 0 || activeFilter(v)).map(([v,label,n]) => `<button type="button" class="wd-stat-pill ${filter === v ? 'is-active' : ''}" data-filter="${v}" aria-pressed="${filter === v}">${label} <b>${n}</b></button>`).join('')}</div>${r ? roomRatio(summary) : ''}` : ''}</div>${!editBeds ? `<div class="wd-roomhero-tools"><input class="wd-search" data-field="keyword" type="search" aria-label="Tìm bệnh nhân, giường" placeholder="Tìm bệnh nhân, giường… (/)" value="${esc(keyword)}"></div>` : ''}` : ''}</section>${b ? `<nav class="wd-room-strip" aria-label="Danh sách phòng">${b.rooms.filter(x => x.kind !== 'sim_room').map(x => { const st = wardStats(b,x.id), p = st.totalBeds ? Math.round(st.occupiedBeds * 100 / st.totalBeds) : 0; return `<button type="button" class="wd-room-card ${String(x.id) === String(roomId) ? 'is-active' : ''}" data-room-id="${esc(x.id)}"><span>${esc(x.name || 'Phòng')}</span><span class="wd-room-card-bar" style="--pct:${p};--fill:var(--ward-${p < 70 ? 'stable' : p <= 90 ? 'watch' : 'critical'})"></span><span class="wd-room-card-count">${st.occupiedBeds}/${st.totalBeds}</span>${st.criticalCount > 0 ? `<span class="wd-room-crit" title="${st.criticalCount} BN nặng"><i class="fa-solid fa-heart-pulse"></i>${st.criticalCount}</span>` : ''} </button>`; }).join('')}<button type="button" class="wd-room-card is-add" data-action="add-room">+ Phòng</button></nav>` : ''}`;
    }
    function updateMatches() {
        const b = board(), r = room(b);
        if (r) {
            const panel = container.querySelector('.wd-rail');
            if (panel) { const open = panel.querySelector('details')?.open, all = panel.querySelector('.wd-task-list')?.classList.contains('is-all'); panel.outerHTML = todayRail(b, r); const rail = container.querySelector('.wd-rail'); if (rail) { rail.querySelector('details').open = open; rail.querySelector('.wd-task-list')?.classList.toggle('is-all', !!all); } }
            const stat = wardStats(b, r.id), pct = stat.totalBeds ? Math.round(stat.occupiedBeds * 100 / stat.totalBeds) : 0;
            const values = Object.fromEntries(['all','male','female','watch','empty','due','long'].map(key => [key, r.beds.filter(bed => searchMatch(bed) && matchesFilter(bed, key)).length]));
            const pillContainer = container.querySelector('.wd-stat-pills');
            if (pillContainer) pillContainer.innerHTML = [['all','Tất cả'],['male','Nam'],['female','Nữ'],['watch','Theo dõi / Nặng'],['empty','Trống'],['due','Chưa khám hôm nay'],['long','≥14 ngày']].filter(([v]) => v === 'all' || values[v] > 0 || activeFilter(v)).map(([v,label]) => `<button type="button" class="wd-stat-pill ${activeFilter(v) ? 'is-active' : ''}" data-filter="${v}" aria-pressed="${activeFilter(v)}">${label} <b>${values[v]}</b></button>`).join('') + (filter !== 'all' || keyword.trim() ? '<button type="button" class="wd-clear-chip" data-action="clear-filter">Xóa lọc ×</button>' : '');
            if (pillContainer) pillContainer.insertAdjacentHTML('beforeend', FLAG_DEFS.map(def => { const value = `flag:${def.key}`, count = r.beds.filter(bed => searchMatch(bed) && matchesFilter(bed, value)).length; return count || activeFilter(value) ? `<button type="button" class="wd-stat-pill ${activeFilter(value) ? 'is-active' : ''}" data-filter="${esc(value)}" aria-pressed="${activeFilter(value)}"><i class="fa-solid ${esc(def.icon)}" aria-hidden="true"></i> ${esc(def.label)} <b>${count}</b></button>` : ''; }).join(''));
            const occ = container.querySelector('.wd-occ');
            if (occ) { occ.style.setProperty('--pct', pct); occ.setAttribute('aria-label', `${stat.occupiedBeds}/${stat.totalBeds} giường đang có bệnh nhân`); occ.title = `${stat.occupiedBeds}/${stat.totalBeds} giường đang có bệnh nhân`; occ.querySelector('span').textContent = `${pct}%`; occ.querySelectorAll('circle')[1].setAttribute('stroke-dasharray', `${pct} 100`); }
            const roomCard = [...container.querySelectorAll('.wd-room-card[data-room-id]')].find(el => el.dataset.roomId === String(r.id));
            if (roomCard) { roomCard.querySelector('.wd-room-card-bar').style.setProperty('--pct', pct); roomCard.querySelector('.wd-room-card-bar').style.setProperty('--fill', `var(--ward-${pct < 70 ? 'stable' : pct <= 90 ? 'watch' : 'critical'})`); roomCard.querySelector('.wd-room-card-count').textContent = `${stat.occupiedBeds}/${stat.totalBeds}`; roomCard.querySelector('.wd-room-crit')?.remove(); if (stat.criticalCount > 0) roomCard.insertAdjacentHTML('beforeend', `<span class="wd-room-crit" title="${stat.criticalCount} BN nặng"><i class="fa-solid fa-heart-pulse"></i>${stat.criticalCount}</span>`); }
            const meta = container.querySelector('.wd-roomhero-meta');
            if (meta && b._t) { meta.textContent = [b.departmentName || b.title, b.hospitalName, `Cập\u00a0nhật\u00a0${new Intl.DateTimeFormat('vi-VN', {hour:'2-digit', minute:'2-digit'}).format(new Date(Number(b._t)))}`, roomFlowMeta(b,r)].filter(Boolean).join(' · '); meta.insertAdjacentHTML('beforeend', ' · <span class="wd-sync" aria-live="polite"></span>'); showSync(); }
            const ratio = container.querySelector('.wd-ratio-wrap'); if (ratio) ratio.outerHTML = roomRatio(roomSummary(r));
        }
        container.querySelectorAll('.wd-bed-card[data-bed]').forEach(el => {
            const bed = r?.beds?.find(x => String(x.id) === el.dataset.bed);
            if (!bed) return;
            const matches = match(bed), highlight = matches && !!(keyword || filter !== 'all');
            el.classList.toggle('is-dim', !matches);
            el.classList.toggle('is-highlight', highlight);
            el.innerHTML = bedTileHtml(bed, {mode:'view', hideNames, density:compactCells ? 'compact' : prefs.density, colorBy:prefs.colorBy, highlight});
        });
        container.querySelectorAll('[data-room-map] .wd-ed-item[data-bed]').forEach(el => {
            const bed = r?.beds?.find(x => String(x.id) === el.dataset.bed);
            if (bed) el.classList.toggle('is-dim', !match(bed));
        });
        container.querySelectorAll('.wd-bed-row[data-bed]').forEach(el => { const bed = r?.beds?.find(x => String(x.id) === el.dataset.bed); if (bed) { el.outerHTML = listRow(bed); } });
        container.querySelectorAll('.wd-bed-row[data-bed]').forEach(el => { const bed = r?.beds?.find(x => String(x.id) === el.dataset.bed); el.hidden = !bed || !match(bed); });
        if (keyword.trim() && r) container.querySelectorAll('.wd-bed-row[data-bed], .wd-bed-card[data-bed]').forEach(el => {
            const bed = r.beds.find(x => String(x.id) === el.dataset.bed);
            if (!bed || !searchMatch(bed)) return;
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
            for (const node of nodes) { if (node.parentElement.closest('mark, button')) continue; const html = markText(node.nodeValue); if (html.includes('<mark>')) { const span = document.createElement('span'); span.innerHTML = html; node.replaceWith(span); } }
        });
        const result = container.querySelector('.wd-filter-result');
        if (result && r) { result.hidden = !keyword.trim() && filter === 'all'; const count = r.beds.filter(match).length; result.querySelector('span').textContent = `${count} kết quả${layoutFor(r) === 'map' ? ' · Giường không khớp được làm mờ' : ''}`; result.querySelector('.wd-no-results').hidden = count !== 0; }
        container.querySelectorAll('[data-filter]').forEach(el => { const active = activeFilter(el.dataset.filter); el.classList.toggle('is-active', active); el.classList.toggle('on', active); el.setAttribute('aria-pressed', String(active)); });
    }
    function animateBed(id, className) {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const el = [...container.querySelectorAll('[data-bed-id]')].find(node => node.dataset.bedId === String(id));
        if (!el) return;
        el.classList.remove(className); void el.offsetWidth; el.classList.add(className);
        setTimeout(() => el.classList.remove(className), 700);
    }
    function openChart(id, focus = null) {
        if (readOnly) { onToast?.('Link này chỉ cho xem'); return; }
        const b = board(), r = room(b), bed = findBed(b, id);
        if (!bed || !r) return;
        focusBed = String(id);
        container.querySelectorAll('.wd-view-tile[data-bed], .wd-bed-row[data-bed]').forEach(node => { node.tabIndex = node.dataset.bed === focusBed ? 0 : -1; });
        popover?.close();
        const navigate = delta => {
            const beds = [...(room(board())?.beds || [])].sort((a, z) => (Number(a.row) || 0) - (Number(z.row) || 0) || (Number(a.col) || 0) - (Number(z.col) || 0));
            const next = beds[beds.findIndex(x => String(x.id) === String(id)) + delta];
            if (next) openChart(next.id);
        };
        popover = openBedChart({
            bed, boardId: b.id, roomId: r.id, roomName: r.name, beds: r.beds, rooms: b.scopeRoomId == null ? b.rooms.filter(x => x.kind !== 'sim_room' && Array.isArray(x.beds)) : [], focus,
            onChange(patch) {
                const current = board(), target = findBed(current, id), currentRoom = room(current);
                if (!target || !currentRoom) return;
                const admitted = !target.occupied && patch.occupied === true;
                Object.assign(target, patch);
                saveBoard(current); updateMatches(); popover?.update(target, currentRoom.beds);
                if (admitted) animateBed(id, 'wd-celebrate');
            },
            onDischarge() {
                const current = board(), currentRoom = room(current);
                if (!currentRoom) return;
                const index = currentRoom.beds.findIndex(x => String(x.id) === String(id));
                if (index < 0) return;
                const snapshot = structuredClone(current), entry = W.recordDischarge?.(current.id, currentRoom.id, currentRoom.beds[index]);
                currentRoom.beds[index] = dischargeBed(currentRoom.beds[index]);
                saveBoard(current); render(); popover?.update(currentRoom.beds[index], currentRoom.beds);
                animateBed(id, 'wd-sparkle');
                undoable(snapshot, 'Đã xuất viện', entry?.id);
            },
            onTransfer(toBedId, toRoomId) {
                const current = board(), currentRoom = room(current);
                const destination = current?.rooms?.find(x => String(x.id) === String(toRoomId));
                const from = currentRoom?.beds?.find(x => String(x.id) === String(id)), to = destination?.beds?.find(x => String(x.id) === String(toBedId));
                if (!from?.occupied || !to || to.occupied || from === to) { onToast?.('Giường đích không còn trống', 'error'); return; }
                const snapshot = structuredClone(current), moved = transferPatient([from, to], from.id, to.id);
                currentRoom.beds[currentRoom.beds.indexOf(from)] = moved[0]; destination.beds[destination.beds.indexOf(to)] = moved[1];
                saveBoard(current); roomId = destination.id; syncRoomUrl(); render(); openChart(toBedId); undoable(snapshot, 'Đã chuyển giường');
            },
            onOpenFull() {
                const target = findBed(board(), id);
                if (!target) return;
                popover?.close(); drawer = target.id; draft = {...target}; syncRoomUrl(drawer); render();
            },
            onPrev: () => navigate(-1), onNext: () => navigate(1),
            onClose() { popover = null; }
        });
    }
    function openQuickBed(id, options = {}) {
        if (readOnly) { onToast?.('Link này chỉ cho xem'); return; }
        const b = board(), r = room(b), bed = r?.beds?.find(x => String(x.id) === String(id));
        const anchor = [...container.querySelectorAll('.wd-bed-card[data-bed], .wd-view-tile[data-bed], .wd-bed-row[data-bed]')].find(el => el.dataset.bed === String(id));
        if (!bed || !anchor) return;
        popover?.close();
        const navigate = delta => {
            const sorted = [...(room(board())?.beds || [])].sort((a,z) => (Number(a.row) || 0) - (Number(z.row) || 0) || (Number(a.col) || 0) - (Number(z.col) || 0));
            const index = sorted.findIndex(x => String(x.id) === String(id)), next = sorted[index + delta];
            if (next) openQuickBed(next.id);
        };
        popover = openBedPopover({anchor, bed, roomName:r.name, beds:r.beds, dims:{bedCols:r.bedCols,bedRows:r.bedRows}, focusSection: options.focusSection,
            onChange(patch) {
                const current = board(), target = findBed(current,id);
                if (!target) return;
                const admitted = !target.occupied && patch.occupied === true;
                for (const key of ['name','dir','occupied','patientName','age','gender','admitDate','admitReason','history','diagnosis','status','examiner','clinicalNote','linkedRecordId']) if (Object.hasOwn(patch,key)) target[key] = patch[key];
                saveBoard(current); updateMatches();
                if (admitted) animateBed(id, 'wd-celebrate');
            },
            onOpenFull() { const target = findBed(board(),id); if (!target) return; drawer = target.id; draft = {...target}; syncRoomUrl(drawer); render(); },
            onPrev:() => navigate(-1), onNext:() => navigate(1), onSaveNext:() => navigate(1),
            onClose() { popover = null; }
        });
        // Compatibility with popovers that do not yet expose the save-and-next control.
        const panel = document.querySelector('.wd-pop');
        const footer = panel?.querySelector('.wd-pop-footer');
        if (footer && ![...footer.querySelectorAll('button')].some(button => button.textContent.includes('Lưu & sang giường kế'))) {
            const nextButton = document.createElement('button');
            nextButton.type = 'button'; nextButton.textContent = 'Lưu & sang giường kế';
            nextButton.addEventListener('click', () => { popover?.close(); navigate(1); });
            footer.append(nextButton);
            panel.addEventListener('keydown', event => {
                const field = event.target.closest('.wd-pop-field');
                const label = field?.querySelector('.wd-pop-field-heading span')?.textContent;
                if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && (label === 'Họ tên' || label === 'Chẩn đoán')) {
                    event.preventDefault(); event.stopPropagation(); popover?.close(); navigate(1);
                }
            });
        }
    }
    function render() {
        if (destroyed) return;
        const previousScroll = container.querySelector('.wd-floor-scroll');
        if (previousScroll) scrollLeft = previousScroll.scrollLeft;
        cleanupFloor(); cleanupFloor = () => {};
        roomMap?.destroy(); roomMap = null;
        peek?.destroy(); peek = null;
        const boards = listBoards(); if (loadingBoard) { editor?.destroy(); editor = null; container.innerHTML = `<div class="wd-skeleton" role="status" aria-label="Đang tải sơ đồ"><div class="wd-skeleton-header"></div><div class="wd-skeleton-strip"></div><div class="wd-skeleton-grid">${'<div></div>'.repeat(6)}</div></div>`; return; } if (board() && !boards.some(b => String(b.id) === String(boardId))) boards.push(board()); if (!boards.some(b => String(b.id) === String(boardId))) boardId = boards[0]?.id || '';
        const b = board(); if (b && !room(b)) roomId = b.rooms.find(r => r.kind !== 'sim_room')?.id || '';
        const r = room(b), cols = Math.max(2, Math.min(8, Number(b?.gridCols) || 4)), rows = b ? rowsLimit(b) : 2;
        if (scope === 'room' && r) { try { localStorage.setItem('wd-last-room', JSON.stringify({boardId:b.id, roomId:r.id})); } catch (_) {} }
        if (scope === 'room' && r) compactCells = cellsAreCompact(r);
        if (scope === 'room' && pendingBedId && b) { const bed = r?.beds?.find(x => String(x.id) === String(pendingBedId)); if (bed) { drawer = bed.id; draft = { ...bed }; } pendingBedId = ''; }
        let html = scope === 'room' ? roomHero(b, r, boards) : scope === 'dept' ? `<section class="wd-dept-toolbar"><div class="wd-dept-toolbar-top"><select data-field="board" aria-label="Chọn khoa">${options(boards.map(x => [x.id, x.title || x.departmentName || 'Khoa']), boardId)}</select>${b ? '<button type="button" class="wd-dept-icon" data-action="share-board" aria-label="Chia sẻ khoa"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i></button>' : ''}<details class="wd-dept-menu"><summary aria-label="Thêm lựa chọn"><i class="fa-solid fa-ellipsis" aria-hidden="true"></i></summary><div><button type="button" data-action="create">Tạo khoa mới</button>${b ? `<button type="button" data-action="add-sim">Phòng mô phỏng</button><button type="button" data-action="edit-rooms" aria-pressed="${editRooms}">${editRooms ? 'Xong thiết kế' : 'Thiết kế mặt bằng'}</button><button type="button" data-action="rename-department">Đổi tên khoa</button><button type="button" data-action="toggle-names" aria-pressed="${hideNames}">${hideNames ? 'Hiện tên' : 'Ẩn tên'}</button><button type="button" data-action="commands">Bảng lệnh <kbd>Ctrl K</kbd></button>` : ''}</div></details>${b ? '<button type="button" class="wd-btn--primary wd-admit-btn" data-action="admit-suggest"><i class="fa-solid fa-user-plus"></i><span>Nhận bệnh nhân</span></button>' : ''}</div>${b ? `<div class="wd-dept-tabs" aria-label="Chế độ khoa"><button type="button" data-action="tab-map" class="${tab === 'map' ? 'on' : ''}" aria-pressed="${tab === 'map'}">Sơ đồ</button><button type="button" data-action="tab-patients" class="${tab === 'patients' ? 'on' : ''}" aria-pressed="${tab === 'patients'}">Toàn cảnh</button></div><input data-field="search" type="search" aria-label="Tìm bệnh nhân, giường" placeholder="Tìm bệnh nhân, giường…" value="${esc(keyword)}">` : ''}</section>` : `<div class="wd-top-bar"><label>Khoa <select data-field="board">${options(boards.map(x => [x.id, x.title || x.departmentName || 'Khoa']), boardId)}</select></label><button class="wd-btn wd-btn-primary" data-action="create">+ Tạo khoa/phòng mới</button>${b ? `<input data-field="search" type="search" placeholder="Tìm bệnh nhân, giường…" value="${esc(keyword)}"><div class="wd-seg"><button data-action="tab-map" class="${tab === 'map' ? 'on' : ''}">Sơ đồ Khoa &amp; Phòng</button><button data-action="tab-patients" class="${tab === 'patients' ? 'on' : ''}">Toàn cảnh BN</button></div><button class="wd-btn wd-btn-pink" data-action="share-board">Chia sẻ Khoa</button>` : ''}</div>`;
        if (!b) { editor?.destroy(); editor = null; container.innerHTML = html + (scope === 'room' ? `<section class="wd-hero"><h1>Bắt đầu sơ đồ phòng bệnh</h1><p>Tạo không gian để sắp xếp giường và theo dõi bệnh nhân.</p><div class="wd-hero-grid">${[['hospital','Tạo khoa &amp; phòng','Tạo sơ đồ theo nhu cầu của bạn.','create','Tạo mới'],['wand-magic-sparkles','Dùng phòng mẫu','Khám phá sơ đồ với dữ liệu mẫu.','demo-board','Dùng mẫu'],['map','Mở sơ đồ khoa','Quay lại mặt bằng khoa.','open-dept','Mở sơ đồ']].map(([icon,title,desc,action,label]) => `<article class="wd-hero-card"><i class="fa-solid fa-${icon}" aria-hidden="true"></i><h2>${title}</h2><p>${desc}</p><button type="button" data-action="${action}">${label}</button></article>`).join('')}</div></section></div>` : '<p>Chưa có khoa. Tạo khoa để bắt đầu.</p>'); return; }
        if (scope === 'dept' && tab === 'map') html += deptStatsHtml(b, new Date());
        const totals = wardStats(b);
        if (scope !== 'room') html += `<div class="${scope === 'room' ? 'wd-filterbar' : 'wd-filter-row'}"><div class="wd-filter-chips">${[['all','Tất cả'],['male','♂ Nam'],['female','♀ Nữ'],['watch','Theo dõi / Nặng'],['empty','Trống']].filter(([v]) => v === 'all' || activeFilter(v) || b.rooms.filter(x => x.kind !== 'sim_room').flatMap(x => x.beds || []).some(bed => searchMatch(bed) && matchesFilter(bed, v))).map(([v,l]) => `<button data-filter="${v}" class="wd-pill ${v} ${filter === v ? 'on' : ''}">${l}</button>`).join('')}</div>${scope === 'room' ? `<input data-field="search" type="search" aria-label="Tìm bệnh nhân, giường" placeholder="Tìm bệnh nhân, giường…" value="${esc(keyword)}">` : ''}${scope === 'dept' ? '' : `<span class="wd-stats-summary">${totals.occupiedBeds}/${totals.totalBeds} giường · Nam ${totals.maleCount} · Nữ ${totals.femaleCount}</span>`}</div>`;
        if (scope !== 'room') {
            const count = b.rooms.filter(x => x.kind !== 'sim_room').flatMap(x => x.beds || []).filter(match).length;
            html += `<div class="wd-filter-result" aria-live="polite" ${!keyword.trim() && filter === 'all' ? 'hidden' : ''}><span>${count} kết quả</span> <button type="button" data-action="clear-filter">Xóa lọc</button></div>`;

        const fades = [...container.querySelectorAll('.wd-room-strip, .wd-stat-pills, .wd-viewbar')];
        const updateFades = () => fades.forEach(el => {
            el.classList.toggle('can-scroll-left', el.scrollLeft > 1);
            el.classList.toggle('can-scroll-right', el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
        });
        fades.forEach(el => el.addEventListener('scroll', updateFades, {passive:true}));
        const fadeObserver = new ResizeObserver(updateFades);
        fades.forEach(el => fadeObserver.observe(el));
        updateFades();
        const cleanupPrevious = cleanupFloor;
        cleanupFloor = () => { cleanupPrevious(); fadeObserver.disconnect(); fades.forEach(el => el.removeEventListener('scroll', updateFades)); };
        }
        const patientRooms = b.rooms.filter(x => x.kind !== 'sim_room');
        const heat = new Map(boardHeat(b).map(x => [x.roomId, x]));
        const emptyDept = `<div class="wds-empty">${emptyArt}<h3>Khoa chưa có phòng</h3><p>Thêm phòng đầu tiên để bắt đầu.</p><button type="button" class="wd-btn--primary" data-action="add-room">+ Thêm phòng</button></div>`;
        if (scope !== 'room' && tab === 'patients') {
            const filtering = Boolean(keyword.trim()) || filters.size > 0, shownRooms = filtering ? patientRooms.filter(x => (x.beds || []).some(match)) : patientRooms;
            html += `<section class="wd-card"><h2>Toàn cảnh bệnh nhân</h2>${!patientRooms.length ? emptyDept : !shownRooms.length ? '<p class="wd-no-results">Không có giường khớp.</p>' : `<button type="button" class="wds-overview-toggle" data-action="toggle-overview">Thu gọn tất cả</button><div class="wds-overview">${shownRooms.map(x => { const stat = wardStats(b, x.id), h = heat.get(x.id); return `<details open><summary>${esc(x.name)} · ${stat.occupiedBeds}/${stat.totalBeds} ${h?.critical ? `<span class="wds-heat-badge is-critical">${h.critical} Nặng</span>` : ''}</summary><div class="wds-patient-list">${(x.beds || []).filter(match).map(bed => `<button data-open-room="${esc(x.id)}" data-open-bed="${esc(bed.id)}">${esc(bed.name)} · ${esc(bed.patientName || 'Giường trống')} · ${esc(statuses[bed.status] || '')}</button>`).join('') || '<span>Không có kết quả</span>'}</div></details>`; }).join('')}</div>`}</section>`;
        } else if (scope !== 'room') {
            html += `<section class="wd-card"><div class="wd-card-head"><div class="wd-card-head-left"><h2>${scope === 'dept' ? 'Mặt bằng khoa' : 'Sơ đồ mặt bằng Khoa'}</h2>${scope === 'dept' ? '' : `<input data-field="department" aria-label="Tên khoa" style="border-radius:999px;width:14em;max-width:100%" value="${esc(b.departmentName)}">`}</div>${scope === 'dept' ? `<label class="wd-dept-sort">Sắp xếp: <select data-field="deptSort" aria-label="Sắp xếp phòng">${options([['name','Tên'],['occupancy','Lấp đầy'],['critical','Nặng'],['manual','Thủ công']], deptSort)}</select></label>` : `<div class="wd-card-head-right"><button class="wd-btn" data-action="add-room">+ Thêm phòng</button><button class="wd-btn" data-action="add-sim">+ Phòng mô phỏng</button><button class="wd-btn-builder ${editRooms ? 'on' : ''}" data-action="edit-rooms">Thiết kế mặt bằng</button><button class="wd-btn" data-action="share-board">Chia sẻ Sơ đồ Khoa</button></div>`}</div>${editRooms ? `<div class="wd-builder-banner">Chọn mảnh ghép hoặc kéo thả đổi chỗ <label>Cột <select data-field="gridCols">${options([2,3,4,5,6,7,8].map(n => [n,n]), cols)}</select></label> × <label>Hàng <select data-field="gridRows">${options([2,3,4,5,6,7,8].map(n => [n,n]), rows)}</select></label></div>${dock('dept', [['move','Kéo thả'],['room','Bệnh phòng'],...Object.entries(simLabels).filter(([v]) => !['other','elevator'].includes(v)),['size','Đổi cỡ 1×1/2×1/1×2/2×2'],['erase','Xóa phòng']], deptTool)}` : ''}<div class="wd-scroll"><div class="wd-dept-grid ${editRooms ? 'is-blueprint' : ''} ${scope === 'dept' && !editRooms && deptSort === 'manual' ? 'is-manual' : ''}" style="--cols:${cols}">`;
            html = html.replace(scope === 'dept' ? 'Mặt bằng khoa</h2>' : 'Sơ đồ mặt bằng Khoa</h2>', match => `${match}<span class="wds-heat-legend">Màu nền = mức lấp đầy</span>`);
            if (!patientRooms.length && !editRooms) html += `</div></div>${emptyDept}<div class="wd-scroll"><div class="wd-dept-grid wds-empty-grid" style="--cols:${cols}">`;
            if (editRooms) for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) html += `<button type="button" class="wd-grid-cell is-stampable" data-room-cell data-col="${x}" data-row="${y}" style="grid-column:${x+1};grid-row:${y+1}" aria-label="Ô khoa ${x+1}, ${y+1}"></button>`;
            const roomCards = scope === 'dept' && !editRooms && deptSort !== 'manual' ? [...b.rooms].sort((a, z) => {
                const name = () => String(a.name || '').localeCompare(String(z.name || ''), 'vi', {numeric:true});
                const aStat = wardStats(b, a.id), zStat = wardStats(b, z.id);
                if (deptSort === 'occupancy') return (zStat.totalBeds ? zStat.occupiedBeds / zStat.totalBeds : 0) - (aStat.totalBeds ? aStat.occupiedBeds / aStat.totalBeds : 0) || name();
                if (deptSort === 'critical') return zStat.criticalCount - aStat.criticalCount || name();
                return name();
            }) : b.rooms;
            for (const x of roomCards) {
                const stat = wardStats(b, x.id), sim = x.kind === 'sim_room', h = heat.get(x.id), badgeItems = h ? [h.critical && `<span class="wds-heat-badge is-critical">${h.critical} Nặng</span>`, h.due && `<span class="wds-heat-badge is-due">${h.due} chưa khám</span>`, h.longStay && '<span class="wds-heat-badge is-long">≥14 ngày</span>'].filter(Boolean) : [], badges = badgeItems.slice(0,3).join('') + (badgeItems.length > 3 ? `<span class="wds-heat-badge">+${badgeItems.length - 3}</span>` : '');
                html += `<div class="wd-room-tile wds-room ${!sim ? 'wds-heat' : ''} ${!sim && h?.critical ? 'is-critical' : ''} ${x.id === roomId ? 'is-active' : ''} ${picked?.kind === 'room' && picked.id === x.id ? 'is-picked' : ''} ${sim ? 'is-sim' : ''} ${x.w === 2 ? 'w2' : ''} ${x.h === 2 ? 'h2' : ''}" data-room="${esc(x.id)}" ${scope === 'dept' && !editRooms && deptSort === 'manual' && !readOnly ? 'draggable="true"' : ''} style="--heat:${Math.max(0, Math.min(100, (h?.occupancy || 0) * 100))}%;z-index:1;touch-action:${editRooms ? 'none' : 'auto'};grid-column:${x.col + 1}/span ${x.w || 1};grid-row:${x.row + 1}/span ${x.h || 1}"><button data-select-room="${esc(x.id)}"><span class="wd-room-head"><span style="display:inline-flex;width:32px;height:32px">${sim ? '<i class="fa-solid fa-flask" aria-hidden="true"></i>' : bedSvg('',false).replace(/width="\d+" height="\d+"/, 'width="32" height="32"')}</span><b>${esc(x.name)}</b></span><span class="wd-sim-badge">${sim ? 'Mô phỏng' : `${stat.occupiedBeds}/${stat.totalBeds} giường`}</span><span class="wds-heat-badges">${badges}</span>${sim ? '' : `<span class="wd-mini-dots">${(x.beds || []).map(y => `<i class="wd-dot ${!y.occupied ? 'empty' : esc(y.gender)}"></i>`).join('')}</span>`}</button>${editRooms ? `<div class="wd-room-controls wds-room-controls"><button data-room-action="rename" data-id="${esc(x.id)}">Sửa</button><button data-room-action="delete" data-id="${esc(x.id)}">×</button></div>` : ''}</div>`;
            }
            if (scope === 'dept' && !editRooms) html += `<button type="button" class="wd-dept-add-room" data-action="add-room" style="grid-row:${Math.max(0, ...b.rooms.map(x => x.row + span(x.h))) + 1};grid-column:1">+ Phòng</button>`;
            html += `</div>${editRooms ? '<button type="button" class="wd-grid-edge-add" data-edge="gridCols">+ Cột</button><button type="button" class="wd-grid-edge-add" data-edge="gridRows">+ Hàng</button>' : ''}</div></section>`;
        }
            if (r && scope !== 'dept' && (scope === 'room' || tab === 'map')) {
                const stat = wardStats(b, r.id), aisle = r.aisleAfterRow, shift = y => y + (aisle != null && y > aisle ? 1 : 0);
                const cols = Math.max(2, Math.min(12, Math.floor(Number(r.bedCols) || 2))), rows = Math.max(1, Math.floor(Number(r.bedRows) || 1));
                if (!r.beds.some(x => String(x.id) === focusBed)) focusBed = String(r.beds[0]?.id || '');
                html += scope === 'room' ? `<div class="wd-room-layout ${editBeds ? 'is-editing' : ''} ${railCollapsed ? 'is-rail-collapsed' : ''}"><section class="wd-room-stage">` : `<section class="wd-card has-tape"><span class="wd-tape">${esc(r.name)}</span><div class="wd-card-head"><div class="wd-card-head-left"><h2>Sơ đồ giường · ${esc(r.name)}</h2><select data-field="room" aria-label="Chọn phòng">${options(b.rooms.filter(x => x.kind !== 'sim_room').map(x => [x.id,x.name]), r.id)}</select><span>${stat.occupiedBeds}/${stat.totalBeds} đang nằm</span></div><div class="wd-card-head-right"><button class="wd-btn-builder ${editBeds ? 'on' : ''}" data-action="edit-beds">Thiết kế sơ đồ kẻ ô</button><button class="wd-btn" data-action="share-room">Chia sẻ Phòng này</button></div></div>`;
                if (editBeds) html += '<div class="wd-editor-host" data-room-editor></div>';
                else {
                if (scope === 'room') html += `<style>.wd-room-stage .wd-bed-row{grid-template-columns:minmax(70px,.7fr) minmax(110px,1.4fr) minmax(75px,.8fr) minmax(65px,.7fr) minmax(80px,.8fr) repeat(4,minmax(120px,1.5fr)) auto}.wd-room-stage .wd-bed-row>span:nth-child(n+7){display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}@media(max-width:719px){.wd-room-stage .wd-bed-row{grid-template-columns:minmax(70px,auto) minmax(0,1fr)}.wd-room-stage .wd-bed-row> :nth-child(n+3){grid-row:auto;grid-column:2}.wd-room-stage .wd-bed-row> :nth-child(3){grid-column:1 / -1}}</style>` + viewBar(r) + '<div class="wd-filter-result" aria-live="polite"><span></span> <button type="button" data-action="clear-filter">Xóa lọc</button><p class="wd-no-results" hidden>Không tìm thấy kết quả</p></div>';
                if (!r.beds.length && scope === 'room') html += `<div class="wds-empty">${emptyArt}<h3>Phòng chưa có giường</h3><button type="button" class="wd-btn--primary" data-action="edit-beds">Sắp xếp giường</button></div>`;
                else {
                if (!r.beds.length) html += '<button type="button" class="wd-btn wd-btn-primary" style="min-height:48px;width:100%" data-action="edit-beds">Xếp giường cho phòng này</button>';
                if (scope === 'room' && layoutFor(r) === 'list') html += `<div class="wd-bed-list">${sortBeds(r.beds, prefs.sort).map(listRow).join('')}</div>`;
                else if (scope === 'room') html += '<div class="wd-room-map-host" data-room-map></div>';
                else {
                const track = 'var(--view-track, calc((100cqw - 32px - (var(--bed-cols) - 1) * var(--wd-gap)) / var(--bed-cols) * var(--wd-row-ratio)))';
                const aisleRow = Number(aisle), hasAisle = aisle != null && Number.isInteger(aisleRow) && aisleRow >= 0 && aisleRow < rows - 1;
                const rowTracks = Array.from({length: rows}, (_, row) => {
                    const occupying = r.beds.filter(bed => Number(bed.row) <= row && Number(bed.row) + span(bed.h) > row);
                    return scope === 'room' && occupying.length && occupying.every(bed => !bed.occupied) ? 'minmax(64px,auto)' : track;
                });
                if (hasAisle) rowTracks.splice(aisleRow + 1, 0, '20px');
                const tracks = `;grid-template-rows:${rowTracks.join(' ')}`;
                html += `<div class="wd-scroll">${scope === 'room' ? '<div class="wd-pan-hint" hidden>⟷ Kéo ngang để xem cả phòng</div><style>@media(max-width:719px){.wd-room-stage .wd-bed-grid{--view-track:calc(var(--tile-w) * var(--view-zoom) * var(--wd-row-ratio, 1));grid-auto-rows:var(--view-track)!important}}</style>' : ''}<div class="wd-floor ${prefs.density === 'detail' ? 'is-density-detail' : 'is-density-compact'}" style="--view-zoom:${viewZoom}" data-door="${esc(r.doorSide || '')}" data-window="${esc(r.windowSide || '')}">${r.doorSide ? '<span class="wd-door-label" aria-hidden="true">Cửa</span>' : ''}<div class="wd-floor-scroll"><div class="wd-bed-grid ${cols <= 4 ? 'is-few-cols' : ''}" style="--bed-cols:${cols};--bed-rows:${rows}${tracks}">`;
                html += r.beds.map(bed => card(bed, aisle)).join('');
                html += (r.decorTiles || []).map(t => `<button type="button" class="wd-decor-tile ${esc(t.kind)}" data-decor="${esc(t.kind)}" data-col="${t.col}" data-row="${t.row}" style="z-index:1;grid-column:${t.col+1};grid-row:${shift(t.row)+1}">${decorSvg(t.kind)}<small>${esc(decorLabels[t.kind] || t.kind)}</small></button>`).join('');
                if (aisle != null) html += `<div class="wd-floor-aisle" style="grid-row:${Number(aisle)+2}" aria-label="Lối đi"><i class="fa-solid fa-person-walking" aria-hidden="true"></i></div>`;
                html += `</div></div></div></div>`;
                }
                }
                }
                html += `</section>${scope === 'room' ? (editBeds ? '' : todayRail(b, r)) + '</div>' : ''}`;
            }
        if (scope === 'room' && !r) html += '<section class="wd-card wd-welcome"><h2>Chưa có bệnh phòng</h2><p>Hãy bấm <b>+ Tạo phòng mới</b> hoặc <b>+ Tạo khoa/phòng mới</b> để bắt đầu.</p></section>';
        if (drawer && draft) html += drawerHtml();
        if (scope === 'room') html += `${r && !editBeds ? '<nav class="wd-bottombar" aria-label="Thao tác nhanh"><button type="button" class="wd-btn--primary" data-action="admit-suggest"><i class="fa-solid fa-user-plus"></i><span>Nhận BN</span></button><button type="button" data-action="focus-search"><i class="fa-solid fa-magnifying-glass"></i><span>Tìm</span></button><button type="button" data-action="handover"><i class="fa-solid fa-clipboard"></i><span>Giao ban</span></button></nav>' : ''}</div>`;
        editor?.destroy(); editor = null;
        container.innerHTML = html;
        if (scope === 'room' || scope === 'dept') {
            const hour = new Date().getHours(), greeting = hour >= 5 && hour < 11 ? 'Chào buổi sáng 🌸' : hour < 14 && hour >= 11 ? 'Chào buổi trưa ☀️' : hour >= 14 && hour < 18 ? 'Chào buổi chiều 🌤' : 'Chào buổi tối 🌙';
            const count = (scope === 'room' ? (r ? [r] : []) : (b.rooms || []).filter(x => x.kind !== 'sim_room')).reduce((n, item) => n + tasksFor(item).length, 0);
            const heading = container.querySelector(scope === 'room' ? '.wd-roomhero-title' : '.wd-dept-toolbar-top');
            heading?.insertAdjacentHTML('beforebegin', `<div class="wd-greeting">${greeting}${count ? ` · ${count} việc hôm nay` : ''}</div>`);
            if (scope === 'dept') searchResults();
            if (scope === 'room' && r && !editBeds) {
                const rooms = b.rooms.filter(x => x.kind !== 'sim_room');
                container.querySelector('.wd-roomhero-title')?.insertAdjacentHTML('afterend', `<div class="wd-room-dots" aria-label="Vị trí phòng">${rooms.map(x => `<span class="${String(x.id) === String(roomId) ? 'is-active' : ''}"></span>`).join('')}</div>`);
            }
        }
        const mapHost = container.querySelector('[data-room-map]');
        if (mapHost) {
            const prepareBeds = () => mapHost.querySelectorAll('.wd-ed-item.is-bed[data-bed-id]').forEach(el => {
                const bed = findBed(board(), el.dataset.bedId);
                el.dataset.bed = el.dataset.bedId;
                el.classList.add('wd-view-tile');
                el.draggable = !!bed?.occupied;
            });
            roomMap = mountRoomMap(mapHost, {
                getRoom: () => { const current = room(board()); return hideNames ? { ...current, beds:current.beds.map(bed => ({ ...bed, patientName:W.maskName(bed.patientName) })) } : current; },
                bedHtml: (bed, density) => bedTileHtml(bed, { mode:'map', density:prefs.density === 'compact' ? 'compact' : density, colorBy:prefs.colorBy, hideNames }),
                decorHtml: decorSvg,
                isDimmed: bed => !!(keyword.trim() || filter !== 'all') && !match(bed),
                onActivate(id, event) {
                    if (suppressClick) return;
                    const quick = event.target.closest('[data-quick-admit]');
                    event.stopPropagation();
                    openChart(id, quick ? 'patient' : null);
                }
            });
            prepareBeds();
            const observer = new MutationObserver(prepareBeds);
            observer.observe(mapHost, {childList:true});
            mapHost.addEventListener('dragstart', patientDragStart); mapHost.addEventListener('dragover', patientDragOver); mapHost.addEventListener('drop', patientDrop); mapHost.addEventListener('dragend', patientDragEnd);
            const previous = cleanupFloor; cleanupFloor = () => { previous(); observer.disconnect(); mapHost.removeEventListener('dragstart', patientDragStart); mapHost.removeEventListener('dragover', patientDragOver); mapHost.removeEventListener('drop', patientDrop); mapHost.removeEventListener('dragend', patientDragEnd); };
        }
        if (flashBed && scope === 'room') { const id = flashBed; flashBed = ''; requestAnimationFrame(() => { const node = [...container.querySelectorAll('.wd-view-tile[data-bed], .wd-bed-row[data-bed]')].find(el => el.dataset.bed === id); if (node) { node.scrollIntoView({block:'center', inline:'center'}); node.classList.add('wd-flash'); setTimeout(() => node.classList.remove('wd-flash'), 900); } }); }
        if (isShared()) {
            container.querySelectorAll('[data-action="share-room"], [data-action="share-board"], [data-action="create"], [data-action="rename-department"], [data-action="delete-board"], [data-action="delete-room"], [data-action="add-room"], [data-action="add-sim"], [data-field="department"]').forEach(el => { el.hidden = true; });
            const header = container.querySelector('.wd-roomhero-top, .wd-dept-toolbar-top, .wd-top-bar');
            if (header) { const badge = document.createElement('span'); badge.className = 'wd-shared-badge'; badge.title = `Của ${b.sharedBy || 'chủ'}`; badge.innerHTML = readOnly ? 'Link này chỉ cho xem' : '<i class="fa-solid fa-user-group" aria-hidden="true"></i> Đang sửa chung'; header.append(badge); }
            if (readOnly) container.querySelectorAll('[data-action="edit-beds"], [data-action="edit-rooms"], [data-action="edit-room-info"], [data-action="admit-suggest"]').forEach(el => { el.hidden = true; });
        }


        if (scope !== 'room') {
            const beds = b.rooms.filter(x => x.kind !== 'sim_room').flatMap(x => x.beds || []);
            container.querySelectorAll('[data-filter]').forEach(el => {
                const active = activeFilter(el.dataset.filter);
                el.classList.toggle('on', active); el.setAttribute('aria-pressed', String(active));
                el.insertAdjacentHTML('beforeend', ` <b>${beds.filter(bed => searchMatch(bed) && matchesFilter(bed, el.dataset.filter)).length}</b>`);
            });
            container.querySelectorAll('.wd-scroll').forEach(el => { el.dataset.scroll = 'intentional'; });
            if (keyword.trim()) container.querySelectorAll('.wds-patient-list button').forEach(el => { el.innerHTML = markText(el.textContent); });
        }
        if (scope === 'dept') {
            const selector = container.querySelector('[data-field="board"]');
            for (const option of selector.options) { const item = boards.find(x => String(x.id) === option.value); if (item?.departmentName) option.textContent = item.departmentName; }
            const chips = container.querySelector('.wd-filter-chips');
            const update = () => { chips.classList.toggle('can-scroll-left', chips.scrollLeft > 1); chips.classList.toggle('can-scroll-right', chips.scrollLeft + chips.clientWidth < chips.scrollWidth - 1); };
            chips.addEventListener('scroll', update, {passive:true});
            const observer = new ResizeObserver(update); observer.observe(chips); update();
            const previous = cleanupFloor; cleanupFloor = () => { previous(); observer.disconnect(); chips.removeEventListener('scroll', update); };
        }
        if (scope === 'room') { container.querySelectorAll('.wd-room-strip > .wd-room-card[data-room-id] > span:first-child').forEach(span => { span.title = span.textContent; }); if (r && !editBeds) updateMatches(); if (!container.querySelector('.wd-sync')) container.querySelector('.wd-roomhero-meta')?.insertAdjacentHTML('beforeend', ' · <span class="wd-sync" aria-live="polite"></span>'); container.querySelector('.wd-shell')?.insertAdjacentHTML('afterbegin', '<div class="wd-offline" role="status" hidden></div>'); showSync(); showOffline(); container.querySelector('.wd-room-card.is-active')?.scrollIntoView({block:'nearest', inline:'nearest'}); }
        if (scope === 'room' && r) {
            const shell = container.querySelector('.wd-shell'), hero = container.querySelector('.wd-roomhero'), stat = wardStats(b, r.id), summary = roomSummary(r);
            shell.insertAdjacentHTML('afterbegin', `<div class="wd-sticky-anchor"><div class="wd-sticky-room" inert><strong title="${esc(r.name || 'Bệnh phòng')}">${esc(r.name || 'Bệnh phòng')}</strong><span class="wd-sticky-count">${stat.occupiedBeds}/${stat.totalBeds}</span>${stat.criticalCount ? `<span class="wd-sticky-badge is-critical">${stat.criticalCount} Nặng</span>` : ''}${summary.due ? `<span class="wd-sticky-badge is-due">${summary.due} Chưa khám</span>` : ''}<span class="wd-sticky-spacer"></span><button type="button" class="wd-btn--primary" data-action="admit-suggest">Nhận bệnh nhân</button><button type="button" class="wd-sticky-search" data-action="focus-search" aria-label="Tìm bệnh nhân, giường"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button></div></div>`);
            const bar = shell.querySelector('.wd-sticky-room');
            const observer = new IntersectionObserver(([entry]) => { const visible = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0; bar.classList.toggle('is-visible', visible); bar.inert = !visible; });
            observer.observe(hero);
            const previous = cleanupFloor; cleanupFloor = () => { previous(); observer.disconnect(); };
        }
        bindFloor();
        if (scope === 'room' && r && !editBeds && !prefs.layout) {
            let current = layoutFor(r);
            const observer = new ResizeObserver(() => { const next = layoutFor(r); if (next !== current) { current = next; render(); } });
            observer.observe(container);
            const previous = cleanupFloor; cleanupFloor = () => { previous(); observer.disconnect(); };
        }
        const peekRoot = scope === 'room' && !editBeds && container.querySelector('[data-room-map], .wd-floor, .wd-bed-list');
        if (peekRoot) peek = attachBedPeek(peekRoot, { getBed: id => findBed(board(), id), getRoomName: () => room(board())?.name || '', hideNames });
        const host = container.querySelector('[data-room-editor]');
        if (host) {
            editor = mountRoomEditor(host, {
                getRoom: () => room(board()),
                commit(nextRoom, label) {
                    const current = board();
                    const id = String(nextRoom?.id ?? roomId);
                    if (!current || !current.rooms.some(x => String(x.id) === id)) return;
                    current.rooms = current.rooms.map(x => String(x.id) === id ? { ...x, ...nextRoom } : x);
                    saveBoard(current);
                    editor?.render();
                    if (scope === 'room') updateMatches();
                    const totals = wardStats(current);
                    const stats = container.querySelector('.wd-stats-summary');
                    if (stats) stats.textContent = `${totals.occupiedBeds}/${totals.totalBeds} giường · Nam ${totals.maleCount} · Nữ ${totals.femaleCount}`;
                },
                rooms: scope === 'room' ? undefined : () => (board()?.rooms || []).filter(x => x.kind !== 'sim_room').map(x => ({ id:x.id, name:x.name, bedCount:(x.beds || []).length, occupied:(x.beds || []).filter(bed => bed.occupied).length })),
                onSwitchRoom(id) { roomId = id; syncRoomUrl(); render(); },
                onAddRoom() { openAddRoom(false, true); },
                onEditRoomInfo() { openEditRoom(room(board())); },
                onOpenBed(id) {
                    const bed = findBed(board(), id);
                    if (!bed) return;
                    drawer = bed.id; draft = { ...bed }; syncRoomUrl(drawer); render();
                },
                toast: onToast,
                bedHtml: (bed, selected) => bedTileHtml(bed, { mode:'edit', selected, hideNames }),
                decorHtml: decorSvg
            });
            editor.render();
        }
    }
    function placeRooms(b, additions, expand = false) {
        const placed = [...b.rooms], cols = colsFor(b);
        let rows = rowsLimit(b);
        for (const item of additions) {
            let pos = null;
            while (!pos) {
                for (let y = 0; y < rows && !pos; y++) for (let x = 0; x < cols; x++) {
                    const candidate = { ...item, col:x, row:y };
                    if (x + span(item.w) <= cols && y + span(item.h) <= rows && !placed.some(other => overlaps(candidate, other))) { pos = candidate; break; }
                }
                if (pos || !expand || rows >= 8) break;
                rows++;
            }
            if (!pos) { onToast?.('Không đủ ô trống cho phòng. Hãy mở rộng mặt bằng.', 'error'); return false; }
            placed.push(pos);
        }
        b.rooms = placed;
        if (expand) b.gridRows = rows;
        return true;
    }
    function launchWizard(config) {
        wizard?.close();
        wizard = openRoomWizard({ ...config, simRoles:Object.entries(simLabels), onClose() { wizard = null; } });
    }
    function openCreate() {
        const folder = getFolders().find(x => String(x.id) === String(getActiveFolderId()));
        launchWizard({ mode:'board', initial:{ departmentName:folder?.ten || folder?.name || '', hospitalName:'', name:'Phòng 301', count:4, template:'2rows' }, existingRooms:[],
            onSubmit(result) {
                const fresh = createBoardObj({ title:result.departmentName, departmentName:result.departmentName, hospitalName:result.hospitalName, folderId:getActiveFolderId() || '' });
                fresh.rooms = [];
                if (!placeRooms(fresh, result.rooms, true)) return;
                boardId = fresh.id; roomId = fresh.rooms.find(x => x.kind !== 'sim_room')?.id || fresh.rooms[0]?.id || '';
                editBeds = !!result.openEditor; syncRoomUrl(); persist(fresh);
            }
        });
    }
    function openDemo() {
        const fresh = createBoardObj({ title:'Khoa Nội (mẫu)', departmentName:'Khoa Nội (mẫu)', folderId:getActiveFolderId() || '' });
        const first = autoNameBeds(applyBedTemplate(createRoomObj({ name:'Phòng 301' }), 'facing', 6));
        const second = autoNameBeds(applyBedTemplate(createRoomObj({ name:'Phòng 302' }), 'grid2', 4));
        Object.assign(first.beds[0], { occupied:true, patientName:'Bệnh nhân A', gender:'male', status:'watch' });
        Object.assign(first.beds[1], { occupied:true, patientName:'Bệnh nhân B', gender:'female', status:'stable' });
        fresh.rooms = [];
        if (!placeRooms(fresh, [first, second], true)) return;
        boardId = fresh.id; roomId = first.id; editBeds = false; syncRoomUrl(); persist(fresh);
    }
    function openAddRoom(sim = false, openEditor = false) {
        const current = board(); if (!current) return;
        launchWizard({ mode:'room', initial:{ name:sim ? simLabels.nurse_station : `Phòng ${current.rooms.filter(x => x.kind !== 'sim_room').length + 1}`, kind:sim ? 'sim_room' : 'patient_room', simRole:'nurse_station', count:4, template:'2rows', openEditor }, existingRooms:current.rooms.filter(x => x.kind !== 'sim_room'),
            onSubmit(result) {
                const b = getBoard(current.id); if (!b || !placeRooms(b, result.rooms)) return;
                const added = result.rooms.find(x => x.kind !== 'sim_room');
                if (added) roomId = added.id;
                if (added && (openEditor || result.openEditor)) editBeds = true;
                syncRoomUrl(); persist(b);
            }
        });
    }
    function openEditRoom(item) {
        if (!item) return;
        const current = board(); if (!current) return;
        launchWizard({ mode:'edit', initial:{ ...item }, existingRooms:current.rooms, onSubmit(result) {
            const b = getBoard(current.id), updated = result.rooms[0], old = b && selected(b, item.id);
            if (!old || !updated) return;
            Object.assign(old, { name:updated.name, kind:updated.kind, simRole:updated.simRole, doorSide:updated.doorSide });
            syncRoomUrl(); persist(b);
        } });
    }
    function drawerHtml() {
        const d = draft, days = calcHospitalDays(d.admitDate), r = room(board());
        const label = !d.occupied ? 'Giường trống' : d.gender === 'male' ? '♂ Nam' : d.gender === 'female' ? '♀ Nữ' : 'Bệnh nhân';
        return `<div class="wd-drawer-backdrop"><aside class="wd-drawer" role="dialog" aria-modal="true" aria-label="Chi tiết giường"><div class="wd-drawer-head"><h2>Chi tiết Giường ${esc(d.name)} — ${esc(r?.name)}</h2><span class="wd-pill">${label}</span><button data-action="close-drawer" aria-label="Đóng">×</button></div><div class="wd-drawer-linkbox"><label>Gắn / đồng bộ bệnh án <select data-draft="record"><option value="">Chọn bệnh án</option>${options(getRecords().map(x => [x.id, `${x.hanhChinh?.hoTen || 'Chưa ghi tên'} · ${x.id}`]), d.linkedRecordId)}</select></label>${d.linkedRecordId ? '<button data-action="view-record">Xem</button><button data-action="edit-record">Sửa</button>' : '<button data-action="new-record">Viết bệnh án đầy đủ</button>'}</div><div class="wd-gender-row">${[['male','♂ Nam'],['female','♀ Nữ'],['empty','Giường trống']].map(([v,l]) => `<button class="wd-pill ${v} ${(v === 'empty' ? !d.occupied : d.occupied && d.gender === v) ? 'on' : ''}" data-gender="${v}">${l}</button>`).join('')}</div><label>Tên giường <input data-draft="name" value="${esc(d.name)}"></label><div class="wd-form-2col"><label>Họ tên BN <input data-draft="patientName" value="${esc(d.patientName)}"></label><label>Tuổi <input data-draft="age" value="${esc(d.age)}"></label></div><label>Ngày nhập viện <input type="date" data-draft="admitDate" value="${esc(d.admitDate)}"></label><span class="wd-days-live">${days.valid ? `Đã nhập ${days.days} ngày · Ngày thứ ${days.dayOrdinal}` : ''}</span><div class="wd-examiner-row"><label>Người khám <input data-draft="examiner" value="${esc(d.examiner)}"></label><button data-action="my-name">Điền tên tôi</button></div><div class="wd-status-pills">${Object.entries(statuses).map(([v,l]) => `<button class="wd-pill ${d.status === v ? 'on' : ''}" data-status="${v}">${l}</button>`).join('')}</div><label>Chẩn đoán <textarea data-draft="diagnosis">${esc(d.diagnosis)}</textarea></label><label>Diễn tiến / Bệnh sao <textarea data-draft="clinicalNote">${esc(d.clinicalNote)}</textarea></label><div class="wd-drawer-foot"><button data-action="empty-bed">Làm trống giường</button><button data-action="delete-bed">Xóa giường</button><button class="wd-btn-primary" data-action="save-bed">Lưu thay đổi</button></div></aside></div>`;
    }
    function saveDraft() { const b = board(), bed = findBed(b, drawer); if (!bed) return false; Object.assign(bed, draft); saveBoard(b); return true; }
    async function click(e) {
        if (e.target.closest('[data-room-editor]')) return;
        const quick = e.target.closest('[data-quick-admit], [data-add-progress], [data-open-chart], [data-open-progress]');
        if (quick && container.contains(quick) && scope === 'room' && !editBeds) {
            e.stopPropagation();
            const id = quick.dataset.quickAdmit || quick.dataset.addProgress || quick.dataset.openChart || quick.dataset.openProgress;
            openChart(id, quick.hasAttribute('data-quick-admit') ? 'patient' : quick.hasAttribute('data-add-progress') ? 'add-progress' : quick.hasAttribute('data-open-progress') ? 'progress' : null);
            return;
        }
        const progress = e.target.closest('[data-open-progress]');
        if (progress && container.contains(progress)) { e.stopPropagation(); openQuickBed(progress.dataset.openProgress, { focusSection: 'progress' }); return; }
        const record = e.target.closest('[data-open-record]');
        if (record && container.contains(record)) { e.stopPropagation(); const bed = findBed(board(), record.dataset.openRecord); if (bed?.linkedRecordId) location.href = `../medical-record/xem-benh-an.html?id=${encodeURIComponent(bed.linkedRecordId)}`; return; }
        const backdrop = e.target.matches('.wds-overlay, .wd-drawer-backdrop') ? e.target : null;
        if (backdrop) { drawer = ''; draft = null; syncRoomUrl(); render(); return; }
        const target = e.target.closest('button, [data-bed]'); if (!target || !container.contains(target)) return;
        const b = board(), r = room(b), action = target.dataset.action;
        if (readOnly && (['edit-beds', 'edit-rooms', 'edit-room-info', 'admit-suggest'].includes(action) || target.dataset.restoreDischarge || target.dataset.examined || target.dataset.taskId)) { onToast?.('Link này chỉ cho xem'); return; }
        if (target.dataset.taskId && r) { const index = r.beds.findIndex(bed => String(bed.id) === target.dataset.taskBed); if (index >= 0) { r.beds[index] = toggleTask(r.beds[index], target.dataset.taskId); saveBoard(b); updateMatches(); } return; }
        if (action === 'focus-search') { const search = container.querySelector('input.wd-search'); search?.focus(); search?.scrollIntoView({block:'center'}); return; }
        if (action === 'toggle-rail') { e.preventDefault(); railCollapsed = !railCollapsed; try { localStorage.setItem('wd-rail-collapsed', String(railCollapsed)); } catch (_) {} container.querySelector('.wd-room-layout')?.classList.toggle('is-rail-collapsed', railCollapsed); const rail = container.querySelector('.wd-rail'); rail?.classList.toggle('is-collapsed', railCollapsed); rail?.querySelectorAll('.wd-rail-toggle').forEach(target => { target.setAttribute('aria-label', `${railCollapsed ? 'Mở rộng' : 'Thu gọn'} thanh bên`); target.title = target.getAttribute('aria-label'); target.innerHTML = `<i class="fa-solid fa-angles-${railCollapsed ? 'left' : 'right'}" aria-hidden="true"></i>`; }); return; }
        if (action === 'tasks-all') { container.querySelector('.wd-task-list')?.classList.toggle('is-all'); return; }
        if (action === 'commands') { showCommands(); return; }
        if (action === 'admit-suggest') { openAdmit(); return; }
        if (action === 'sync-now') { syncNow(); return; }
        if (target.dataset.restoreDischarge) { const entry = W.listDischarges(b.id, {days:7}).find(x => x.id === target.dataset.restoreDischarge && String(x.roomId) === String(r?.id)); if (entry) { const oldBed = r.beds.find(x => String(x.id) === String(entry.bed.id)); if (oldBed && !oldBed.occupied) restoreDischarge(entry, oldBed.id); else openAdmit(entry); } return; }
        if (action === 'toggle-names') { hideNames = !hideNames; try { localStorage.setItem('wd-view-prefs', JSON.stringify({...prefs, hideNames})); } catch (_) {} render(); return; }
        if (target.dataset.featureOpen) { openChart(target.dataset.featureOpen); return; }
        if (target.dataset.examined) { const bed = findBed(b, target.dataset.examined); if (bed && progressDue(bed)) { bed.progressLog = [...W.progressEntries(bed), W.newProgressEntry({note:'Đã khám hôm nay'})]; persist(b); } return; }
        if (action === 'retry-sync') { retrySync(boardId).catch(() => {}); return; }
        if (action === 'clear-filter') { keyword = ''; filters.clear(); filter = 'all'; if (scope !== 'room') render(); else { const search = container.querySelector('.wd-search'); if (search) search.value = ''; updateMatches(); } return; }
        if (target.dataset.viewZoom) { const op = target.dataset.viewZoom; setZoom(op === 'reset' ? 1 : Math.round((viewZoom + (op === 'in' ? 0.1 : -0.1)) * 10) / 10); return; }
        const seg = target.closest('.wd-seg[data-pref]');
        if (seg && target.dataset.value && Object.hasOwn(prefs, seg.dataset.pref)) { prefs[seg.dataset.pref] = target.dataset.value; try { localStorage.setItem('wd-view-prefs', JSON.stringify({...prefs, hideNames})); } catch (_) {} popover?.close(); render(); return; }
        if (target.dataset.jumpBed) { const id = target.dataset.jumpBed; const node = [...container.querySelectorAll('.wd-view-tile[data-bed], .wd-bed-row[data-bed]')].find(el => el.dataset.bed === id); if (node) { node.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block:'center', inline:'center'}); node.classList.remove('is-pinged'); void node.offsetWidth; node.classList.add('is-pinged'); setTimeout(() => node.classList.remove('is-pinged'), 1200); } return; }
        if (target.dataset.status && draft) { draft.status = target.dataset.status; render(); return; }
        if (action === 'open-dept') { onOpenDept?.(boardId); return; }
        if (action === 'create') { openCreate(); return; }
        if (action === 'rename-department') { const name = prompt('Tên khoa', b.departmentName || ''); if (name !== null) { b.departmentName = name; persist(b); } return; }
        if (action === 'demo-board') { openDemo(); return; }
        if (target.dataset.deptTool) { picked = null; deptTool = target.dataset.deptTool; render(); return; }
        if (target.dataset.step || target.dataset.edge) { const field = target.dataset.step || target.dataset.edge, input = container.querySelector(`[data-field="${field}"]`); if (!input) return; input.value = Math.max(Number(input.min) || (field === 'gridRows' ? 2 : 0), Math.min(Number(input.max) || 8, Number(input.value) + Number(target.dataset.delta || 1))); if (field !== 'count') change({target:input}); return; }
        if (editRooms && deptTool === 'move' && target.hasAttribute('data-room-cell') && picked?.kind === 'room') { movePicked(b, 'room', picked.id, Number(target.dataset.col), Number(target.dataset.row)); return; }
        if (editRooms && deptTool === 'move' && target.dataset.selectRoom && !dragging?.moved) { choose('room', target.dataset.selectRoom, b); return; }
        if (target.dataset.roomAction === 'rename') { openEditRoom(selected(b, target.dataset.id)); return; }
        if (target.dataset.roomAction === 'delete') { const x = selected(b, target.dataset.id); if (x && confirm(`Xóa ${x.name || 'phòng'}? Có ${(x.beds || []).filter(bed => bed.occupied).length} giường có bệnh nhân.`)) { b.rooms = b.rooms.filter(y => y.id !== x.id); persist(b); } return; }
        if (target.hasAttribute('data-room-cell') && editRooms && !['move','erase','size'].includes(deptTool)) { const col = Number(target.dataset.col), row = Number(target.dataset.row), sim = deptTool !== 'room'; if (b.rooms.some(x => overlaps(x,{col,row}))) return; const name = sim ? simLabels[deptTool] : `Phòng ${b.rooms.filter(x => x.kind !== 'sim_room').length + 1}`; const x = createRoomObj({ name, kind: sim ? 'sim_room' : 'patient_room', simRole: sim ? deptTool : 'other', col, row }); b.rooms.push(x); if (!sim) roomId = x.id; persist(b); return; }
        if (target.dataset.filter) { const value = target.dataset.filter; if (value === 'all') filters.clear(); else if (filters.has(value)) filters.delete(value); else filters.add(value); filter = filters.size ? 'selected' : 'all'; if (scope === 'room') updateMatches(); else render(); return; }
        if (target.dataset.roomId) { popover?.close(); roomId = target.dataset.roomId; drawer = ''; draft = null; syncRoomUrl(); render(); return; }
        if (action === 'edit-room-info') { openEditRoom(r); return; }
        if (target.dataset.gender) { draft.gender = target.dataset.gender === 'empty' ? '' : target.dataset.gender; draft.occupied = target.dataset.gender !== 'empty'; render(); return; }
        if (target.dataset.openRoom) { if (scope === 'dept' && onOpenRoom) { onOpenRoom(b.id, target.dataset.openRoom, target.dataset.openBed); return; } roomId = target.dataset.openRoom; drawer = target.dataset.openBed; draft = { ...findBed(b, drawer) }; syncRoomUrl(drawer); render(); return; }
        if (target.dataset.selectRoom && !dragging?.moved) { const x = selected(b, target.dataset.selectRoom); if (!x) return; if (editRooms && deptTool === 'erase') { if (confirm(`Xóa ${x.name || 'phòng'}? Có ${(x.beds || []).filter(bed => bed.occupied).length} giường có bệnh nhân.`)) { b.rooms = b.rooms.filter(y => y.id !== x.id); persist(b); } } else if (editRooms && deptTool === 'size') { const sizes = [[1,1],[2,1],[1,2],[2,2]], i = sizes.findIndex(([w,h]) => w === span(x.w) && h === span(x.h)), [w,h] = sizes[(i+1)%4], next = {...x,w,h}; if (x.col+w <= colsFor(b) && x.row+h <= rowsLimit(b) && !b.rooms.some(y => y.id !== x.id && overlaps(next,y))) { Object.assign(x,{w,h}); persist(b); } else onToast?.('Không đủ chỗ để đổi cỡ phòng.', 'error'); } else if (x.kind !== 'sim_room') { if (scope === 'dept' && !editRooms && onOpenRoom) { onOpenRoom(b.id, x.id); return; } roomId = x.id; syncRoomUrl(); render(); } return; }
        if (action === 'open-dept') { onOpenDept?.(b?.id || boardId || ''); return; }
        if (target.dataset.bed && !dragging?.moved) { const bed = findBed(b, target.dataset.bed); if (!bed) return; if (scope === 'room') { openChart(bed.id); return; } drawer = bed.id; draft = { ...bed }; syncRoomUrl(drawer); render(); return; }
        if (!b) return;
        if (action === 'handover') { showHandover(); return; }
        if (action === 'add-room' || action === 'add-sim') { openAddRoom(action === 'add-sim'); return; }
        if (action === 'toggle-overview') { const groups = [...container.querySelectorAll('.wds-overview > details')], open = groups.some(group => group.open); groups.forEach(group => { group.open = !open; }); target.textContent = open ? 'Mở tất cả' : 'Thu gọn tất cả'; return; }
        if (action === 'tab-map' || action === 'tab-patients') { tab = action === 'tab-map' ? 'map' : 'patients'; render(); }
        else if (action === 'edit-rooms') { picked = null; editRooms = !editRooms; if (scope === 'dept') tab = 'map'; render(); }
        else if (action === 'edit-beds' || action === 'view-beds') { picked = null; editBeds = action === 'edit-beds' ? (scope === 'room' ? true : !editBeds) : false; render(); }
        else if (action === 'share-board' || action === 'share-room') { try { openWardShareModal({ board: b, roomId: action === 'share-room' ? roomId : null, onBoardUpdated: updated => { if (updated?.id === b.id) render(); } }); } catch (err) { onToast?.(err.message, 'error'); } }
        else if (action === 'close-drawer') { drawer = ''; draft = null; syncRoomUrl(); render(); }
        else if (action === 'my-name') { draft.examiner = getUser()?.displayName || ''; render(); }
        else if (action === 'save-bed') { saveDraft(); drawer = ''; draft = null; syncRoomUrl(); render(); }
        else if (action === 'empty-bed') { if (!confirm(`Làm trống ${draft.name || 'giường'} · ${draft.patientName || 'Chưa ghi tên'}?`)) return; draft = createBedObj({ id: draft.id, name: draft.name, col: draft.col, row: draft.row, dir:draft.dir, w:draft.w, h:draft.h }); saveDraft(); drawer = ''; draft = null; syncRoomUrl(); render(); }
        else if (action === 'delete-bed') { if (!confirm(`Xóa ${draft.name || 'giường'} · ${draft.patientName || 'Chưa ghi tên'}?`)) return; r.beds = r.beds.filter(x => x.id !== drawer); drawer = ''; draft = null; syncRoomUrl(); persist(b); }
        else if (['new-record','view-record','edit-record'].includes(action)) { if (action === 'new-record') { const id = `BA-${Date.now()}`, fid = getActiveFolderId() || b.folderId || '', folder = getFolders().find(x => x.id === fid); const rec = { id, hanhChinh: { hoTen:draft.patientName, tuoi:draft.age, gioiTinh:draft.gender === 'male' ? 'Nam' : draft.gender === 'female' ? 'Nữ' : '', ngayVaoVien:draft.admitDate, benhVien:b.hospitalName, khoa:b.departmentName }, sinhVien: { hoTen:draft.examiner }, chanDoanSoBo:draft.diagnosis, thuMuc: folder ? { id: folder.id, ten: folder.ten || folder.name || '' } : { id: fid } }; await saveRecord(rec); draft.linkedRecordId = id; draft.occupied = true; saveDraft(); onRecordCreated?.(rec); } else saveDraft(); location.href = `../medical-record/${action === 'view-record' ? 'xem-benh-an' : 'tao-benh-an'}.html?id=${encodeURIComponent(draft.linkedRecordId)}`; }
    }
    function change(e) {
        if (e.target.closest('[data-room-editor]')) return;
        if (e.target.matches('.wd-sort')) { prefs.sort = e.target.value; try { localStorage.setItem('wd-view-prefs', JSON.stringify({...prefs, hideNames})); } catch (_) {} render(); return; }
        const field = e.target.dataset.field, key = e.target.dataset.draft, b = board(), r = room(b);
        if (key) { if (key === 'record') { const rec = getRecords().find(x => String(x.id) === e.target.value); if (rec) Object.assign(draft,mapRecordToBed(rec)); render(); } else { draft[key] = e.target.value; if (key === 'admitDate') render(); } return; }
        if (!field || field === 'search' || field === 'keyword' || field === 'count') return;
        if (field === 'deptSort') { deptSort = e.target.value; try { localStorage.setItem('wd-dept-sort', deptSort); } catch (_) {} render(); return; }
        if (field === 'board') { picked = null; boardId = e.target.value; roomId = board()?.rooms?.find(x => x.kind !== 'sim_room')?.id || ''; drawer = ''; draft = null; syncRoomUrl(); render(); return; }
        if (field === 'room') { picked = null; roomId = e.target.value; drawer = ''; draft = null; syncRoomUrl(); render(); return; }
        if (field === 'department') b.departmentName = e.target.value;
        else if (field === 'gridCols') { const n = Number(e.target.value); if (b.rooms.some(x => x.col + span(x.w) > n)) { onToast?.('Không thể thu nhỏ: còn phòng ngoài giới hạn.', 'error'); render(); return; } b.gridCols = n; }
        else if (field === 'gridRows') { b.gridRows = Math.max(Number(e.target.value), ...b.rooms.map(x => x.row + (x.h || 1))); }
        persist(b);
    }
    function input(e) { if (e.target.dataset.draft && e.target.dataset.draft !== 'record') { draft[e.target.dataset.draft] = e.target.value; if (e.target.dataset.draft === 'admitDate') { const days = calcHospitalDays(e.target.value), live = container.querySelector('.wd-days-live'); if (live) live.textContent = days.valid ? `Đã nhập ${days.days} ngày · Ngày thứ ${days.dayOrdinal}` : ''; } } const field = e.target.dataset.field; if (field === 'keyword' || field === 'search') { const value = e.target.value, pos = e.target.selectionStart; clearTimeout(searchTimer); searchTimer = setTimeout(() => { keyword = value; searchIndex = 0; if (field === 'keyword') updateMatches(); else { const focused = document.activeElement === e.target; render(); const el = container.querySelector('[data-field="search"]'); if (focused) { el?.focus(); if (pos !== null) el?.setSelectionRange(pos,pos); } } }, 120); } }
    function pointerDown(e) { const node = e.target.closest('.wds-room'); if (!node || e.target.closest('.wds-room-controls') || !editRooms || deptTool !== 'move') return; dragging = { node, id: node.dataset.room, x:e.clientX, y:e.clientY, moved:false, pointer:e.pointerId }; node.style.touchAction = 'none'; node.setPointerCapture(e.pointerId); }
    function validTarget(b, kind, id, col, row) { const item = selected(b,id); return !!item && col >= 0 && row >= 0 && col + span(item.w) <= colsFor(b) && row + span(item.h) <= rowsLimit(b); }
    function movePicked(b, kind, id, col, row) { if (!validTarget(b,kind,id,col,row)) { onToast?.('Vị trí không hợp lệ.', 'error'); return; } const next = packRoomPosition(b.rooms,id,col,row,colsFor(b)); if (next.some(x => x.row + span(x.h) > rowsLimit(b))) { onToast?.('Không đủ chỗ để đổi vị trí.', 'error'); return; } b.rooms = next; picked = null; persist(b); }
    function choose(kind,id,b) { if (picked?.kind === kind && picked.id === id) { picked = null; render(); return; } if (picked?.kind === kind) { const item = selected(b,id); if (item) movePicked(b,kind,picked.id,item.col,item.row); return; } picked = {kind,id}; render(); }
    function dropCell(d, e) { const grid = container.querySelector('.wd-dept-grid'); return grid && [...grid.querySelectorAll('[data-room-cell]')].find(el => { const rect = el.getBoundingClientRect(); return e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom; }); }
    function clearDrop() { container.querySelectorAll('.wd-grid-cell.is-drop, .wd-grid-cell.is-drop-bad').forEach(el => { el.classList.remove('is-drop','is-drop-bad'); el.style.zIndex = ''; el.style.pointerEvents = ''; }); }
    function pointerMove(e) { if (!dragging || dragging.pointer !== e.pointerId) return; if (Math.hypot(e.clientX-dragging.x,e.clientY-dragging.y) >= 6) dragging.moved = true; if (dragging.moved) { dragging.node.style.opacity = '.55'; dragging.node.style.translate = `${e.clientX-dragging.x}px ${e.clientY-dragging.y}px`; clearDrop(); const hit = dropCell(dragging,e); if (hit) { hit.classList.add(validTarget(board(),'room',dragging.id,Number(hit.dataset.col),Number(hit.dataset.row)) ? 'is-drop' : 'is-drop-bad'); hit.style.zIndex = '2'; hit.style.pointerEvents = 'none'; } } }
    function pointerUp(e) {
        if (!dragging || dragging.pointer !== e.pointerId) return;
        const d = dragging;
        if (d.moved && e.type !== 'pointercancel') { const hit = dropCell(d,e); if (hit) movePicked(board(),'room',d.id,Number(hit.dataset.col),Number(hit.dataset.row)); }
        clearDrop(); d.node.style.opacity = ''; d.node.style.translate = '';
        setTimeout(() => { dragging = null; }, 0);
    }
    let roomOrderDrag = null, roomOrderHold = null;
    function roomOrderTarget(x, y) { return document.elementFromPoint(x, y)?.closest('.wd-dept-grid.is-manual .wds-room[data-room]'); }
    function markRoomOrder(target) { container.querySelectorAll('.is-room-order-drop').forEach(el => el.classList.remove('is-room-order-drop')); if (target && target.dataset.room !== roomOrderDrag?.id) target.classList.add('is-room-order-drop'); }
    function finishRoomOrder(target) {
        const id = roomOrderDrag?.id; roomOrderDrag = null; markRoomOrder(null);
        const current = board(); if (!id || !target || !current || readOnly) return;
        const from = current.rooms.findIndex(x => String(x.id) === id), to = current.rooms.findIndex(x => String(x.id) === target.dataset.room);
        if (from < 0 || to < 0 || from === to) return;
        current.rooms.splice(to, 0, current.rooms.splice(from, 1)[0]); saveBoard(current); render();
    }
    const orderDragStart = e => { const tile = e.target.closest('.wd-dept-grid.is-manual .wds-room[draggable="true"]'); if (!tile) return; roomOrderDrag = {id:tile.dataset.room}; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', tile.dataset.room); };
    const orderDragOver = e => { if (!roomOrderDrag) return; const tile = e.target.closest('.wd-dept-grid.is-manual .wds-room'); if (tile) { e.preventDefault(); markRoomOrder(tile); } };
    const orderDrop = e => { if (!roomOrderDrag) return; e.preventDefault(); finishRoomOrder(e.target.closest('.wd-dept-grid.is-manual .wds-room')); };
    const orderDragEnd = () => { roomOrderDrag = null; markRoomOrder(null); };
    const orderDown = e => { const tile = e.target.closest('.wd-dept-grid.is-manual .wds-room[draggable="true"]'); if (!tile || e.pointerType !== 'touch') return; roomOrderHold = {id:tile.dataset.room, pointer:e.pointerId, x:e.clientX, y:e.clientY, active:false}; roomOrderHold.timer = setTimeout(() => { if (roomOrderHold) { roomOrderHold.active = true; roomOrderDrag = {id:roomOrderHold.id}; tile.setPointerCapture(e.pointerId); } }, 400); };
    const orderMove = e => { if (!roomOrderHold || roomOrderHold.pointer !== e.pointerId) return; if (!roomOrderHold.active && Math.hypot(e.clientX-roomOrderHold.x,e.clientY-roomOrderHold.y) > 8) { clearTimeout(roomOrderHold.timer); roomOrderHold = null; return; } if (roomOrderHold.active) { e.preventDefault(); markRoomOrder(roomOrderTarget(e.clientX,e.clientY)); } };
    const orderUp = e => { if (!roomOrderHold || roomOrderHold.pointer !== e.pointerId) return; clearTimeout(roomOrderHold.timer); const active = roomOrderHold.active; roomOrderHold = null; if (active) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 500); finishRoomOrder(e.type === 'pointercancel' ? null : roomOrderTarget(e.clientX,e.clientY)); } };
    container.addEventListener('dragstart',orderDragStart); container.addEventListener('dragover',orderDragOver); container.addEventListener('drop',orderDrop); container.addEventListener('dragend',orderDragEnd);
    container.addEventListener('pointerdown',orderDown); container.addEventListener('pointermove',orderMove); container.addEventListener('pointerup',orderUp); container.addEventListener('pointercancel',orderUp);
    function colsFor(b) { return Math.max(2, Math.min(8, Number(b.gridCols) || 4)); }
    function rowsLimit(b) { return Math.max(2, Math.min(8, Math.max(Number(b.rooms[0]?._gridRows ?? b.gridRows) || 2, ...b.rooms.map(x => x.row + (x.h || 1))))); }
    const external = () => { if (!draft && !wizard && !dragging && !popover) render(); };
    let quickStatus = null, hold = null, suppressClick = false, patientDrag = null;
    function clearPatientDrag() {
        container.querySelectorAll('.is-patient-dragging, .is-patient-drop').forEach(el => el.classList.remove('is-patient-dragging', 'is-patient-drop'));
        patientDrag = null;
    }
    function patientTarget(x, y) { return document.elementFromPoint(x, y)?.closest('.wd-view-tile[data-bed]'); }
    function markPatientTarget(tile) {
        container.querySelectorAll('.is-patient-drop').forEach(el => el.classList.remove('is-patient-drop'));
        if (tile && container.contains(tile) && tile.dataset.bed !== patientDrag?.id) tile.classList.add('is-patient-drop');
    }
    function dropPatient(tile) {
        const sourceId = patientDrag?.id, targetId = tile?.dataset.bed;
        clearPatientDrag();
        const current = board(), r = room(current), from = findBed(current, sourceId), to = findBed(current, targetId);
        if (!r || !from?.occupied || !to || from === to) return;
        const message = to.occupied ? `Đổi chỗ ${shownName(from.patientName) || 'Bệnh nhân'} ⇄ ${shownName(to.patientName) || 'Bệnh nhân'}?` : `Chuyển ${shownName(from.patientName) || 'Bệnh nhân'} từ ${from.name} sang ${to.name}?`;
        const swapping = to.occupied, overlay = document.createElement('div');
        overlay.className = 'wd-feature-overlay';
        overlay.innerHTML = `<div class="wd-feature-dialog" role="dialog" aria-modal="true" aria-label="${esc(message)}"><p>${esc(message)}</p><button type="button" data-cancel>Hủy</button> <button type="button" data-confirm>${swapping ? 'Đổi chỗ' : 'Chuyển'}</button></div>`;
        overlay.addEventListener('click', e => {
            if (e.target === overlay || e.target.closest('[data-cancel]')) { overlay.remove(); return; }
            if (!e.target.closest('[data-confirm]')) return;
            overlay.remove();
            const latest = board(), latestRoom = room(latest), a = findBed(latest, sourceId), b = findBed(latest, targetId);
            if (!latestRoom || !a?.occupied || !b || Boolean(b.occupied) !== swapping) return;
            const snapshot = structuredClone(latest);
            if (swapping) latestRoom.beds = swapPatients(latestRoom, a.id, b.id).beds;
            else latestRoom.beds = transferPatient(latestRoom.beds, a.id, b.id);
            saveBoard(latest); render(); undoable(snapshot, swapping ? 'Đã đổi chỗ' : 'Đã chuyển giường');
        });
        document.body.append(overlay); overlay.querySelector('[data-cancel]').focus();
    }
    const patientDragStart = e => {
        const tile = e.target.closest('.wd-view-tile[data-bed]');
        if (readOnly || scope !== 'room' || editBeds || !tile || !findBed(board(), tile.dataset.bed)?.occupied) { e.preventDefault(); return; }
        clearTimeout(hold?.timer); hold = null; closeQuickStatus();
        patientDrag = { id:tile.dataset.bed }; tile.classList.add('is-patient-dragging');
        e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', tile.dataset.bed);
    };
    const patientDragOver = e => { if (!patientDrag) return; const tile = e.target.closest('.wd-view-tile[data-bed]'); if (tile && tile.dataset.bed !== patientDrag.id) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } markPatientTarget(tile); };
    const patientDrop = e => { if (!patientDrag) return; e.preventDefault(); dropPatient(e.target.closest('.wd-view-tile[data-bed]')); };
    const patientDragEnd = () => clearPatientDrag();
    function closeQuickStatus() { quickStatus?.remove(); quickStatus = null; }
    function openQuickStatus(id, x, y) {
        const bed = findBed(board(), id);
        if (scope !== 'room' || editBeds || !bed?.occupied) return;
        closeQuickStatus(); popover?.close();
        const menu = document.createElement('div'); menu.className = 'wd-quick-status'; menu.setAttribute('role', 'menu');
        menu.innerHTML = `<div class="wd-quick-status-title">${esc(bed.name || 'Giường')} · ${esc(shownName(bed.patientName) || 'Chưa ghi tên')}</div>${Object.entries(STATUS_LABELS).map(([status, label]) => `<button type="button" role="menuitem" class="wd-quick-status-chip ${status === bed.status ? 'is-current' : ''}" data-quick-status="${esc(status)}" style="--status-bg:var(--ward-${esc(status)}-bg);--status-color:var(--ward-${esc(status)})">${status === bed.status ? '<i class="fa-solid fa-check" aria-hidden="true"></i> ' : ''}${esc(label)}</button>`).join('')}<button type="button" role="menuitem" class="wd-quick-status-open">Mở hồ sơ</button>`;
        container.append(menu); quickStatus = menu;
        const rect = menu.getBoundingClientRect();
        menu.style.left = `${Math.max(12, Math.min(x, window.innerWidth - rect.width - 12))}px`;
        menu.style.top = `${Math.max(12, Math.min(y, window.innerHeight - rect.height - 12))}px`;
        menu.addEventListener('click', e => {
            const chip = e.target.closest('[data-quick-status]');
            if (chip) {
                const current = board(), target = findBed(current, id), status = chip.dataset.quickStatus;
                if (!target?.occupied) { closeQuickStatus(); return; }
                const snapshot = structuredClone(current); target.status = status; saveBoard(current); closeQuickStatus(); render(); undoable(snapshot, `Đã đổi sang ${STATUS_LABELS[status]}`);
            } else if (e.target.closest('.wd-quick-status-open')) { closeQuickStatus(); openChart(id); }
        });
        menu.querySelector('[data-quick-status]')?.focus();
    }
    const quickContext = e => { const tile = e.target.closest('.wd-view-tile[data-bed], .wd-bed-row[data-bed]'); if (readOnly || scope !== 'room' || editBeds || !tile || !findBed(board(), tile.dataset.bed)?.occupied) return; e.preventDefault(); openQuickStatus(tile.dataset.bed, e.clientX, e.clientY); };
    const holdDown = e => { const tile = e.target.closest('.wd-view-tile[data-bed], .wd-bed-row[data-bed]'); if (readOnly || scope !== 'room' || editBeds || e.button !== 0 || !tile || !findBed(board(), tile.dataset.bed)?.occupied) return; clearTimeout(hold?.timer); hold = {id:e.pointerId, x:e.clientX, y:e.clientY, tile, touch:e.pointerType !== 'mouse', ready:false, moved:false, timer:setTimeout(() => { if (!hold) return; hold.ready = true; if (hold.touch && tile.classList.contains('wd-view-tile')) tile.setPointerCapture(e.pointerId); }, 500)}; };
    const holdMove = e => { if (hold?.id !== e.pointerId) return; const distance = Math.hypot(e.clientX - hold.x, e.clientY - hold.y); if (!hold.ready && distance > 12) { clearTimeout(hold.timer); hold = null; return; } if (hold.ready && hold.touch && hold.tile.classList.contains('wd-view-tile') && distance > 12) { if (!hold.moved) { hold.moved = true; suppressClick = true; closeQuickStatus(); patientDrag = {id:hold.tile.dataset.bed}; hold.tile.classList.add('is-patient-dragging'); } e.preventDefault(); markPatientTarget(patientTarget(e.clientX, e.clientY)); } };
    const holdEnd = e => { if (hold?.id !== e.pointerId) return; clearTimeout(hold.timer); if (hold.moved) { if (e.type !== 'pointercancel') dropPatient(patientTarget(e.clientX, e.clientY)); else clearPatientDrag(); } else if (hold.ready && e.type !== 'pointercancel') { suppressClick = true; openQuickStatus(hold.tile.dataset.bed, e.clientX, e.clientY); } hold = null; if (suppressClick) setTimeout(() => { suppressClick = false; }, 0); };
    const outsideQuick = e => { if (quickStatus && !quickStatus.contains(e.target)) closeQuickStatus(); };
    const suppressHeldClick = e => { if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopImmediatePropagation(); } };
    const roomKeys = e => {
        if (e.key === 'Escape' && quickStatus) { e.preventDefault(); closeQuickStatus(); return; }
        if (e.defaultPrevented || scope !== 'room' || editBeds || !room(board()) || e.ctrlKey || e.metaKey || e.altKey || e.target.isContentEditable || e.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') || quickStatus || popover || drawer || wizard || palette || document.querySelector('[role="dialog"]:not([hidden]), .wd-feature-overlay, .wd-sheet')) return;
        const key = e.key.toLowerCase();
        if (key === 'j' || key === 'k') {
            const tiles = [...container.querySelectorAll('.wd-view-tile[data-bed], .wd-bed-row[data-bed]')].filter(el => !el.hidden);
            if (!tiles.length) return;
            const index = tiles.indexOf(document.activeElement), next = tiles[index < 0 ? (key === 'j' ? 0 : tiles.length - 1) : (index + (key === 'j' ? 1 : -1) + tiles.length) % tiles.length];
            tiles.forEach(el => { el.tabIndex = el === next ? 0 : -1; }); focusBed = next.dataset.bed; next.focus(); next.scrollIntoView({block:'nearest'}); e.preventDefault();
        } else if (key === 'n' || key === 'g') { e.preventDefault(); container.querySelector(`[data-action="${key === 'n' ? 'admit-suggest' : 'handover'}"]`)?.click(); }
        else if (e.key === '?') { e.preventDefault(); showCommands(); }
    };
    const keydown = e => {
        const node = e.target;
        if (!node.matches('.wd-bed-card[data-bed], .wd-bed-row[data-bed]')) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); node.click(); return; }
        if (scope !== 'room' || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
        const beds = room(board())?.beds || [], current = beds.find(x => String(x.id) === node.dataset.bed);
        if (!current) return;
        const horizontal = e.key === 'ArrowLeft' || e.key === 'ArrowRight', sign = ['ArrowRight','ArrowDown'].includes(e.key) ? 1 : -1;
        const primary = horizontal ? 'col' : 'row', secondary = horizontal ? 'row' : 'col';
        const candidates = beds.filter(x => (Number(x[primary]) - Number(current[primary])) * sign > 0).sort((a,z) => Math.abs(Number(a[primary])-Number(current[primary])) - Math.abs(Number(z[primary])-Number(current[primary])) || Math.abs(Number(a[secondary])-Number(current[secondary])) - Math.abs(Number(z[secondary])-Number(current[secondary])));
        if (!candidates.length) return;
        const next = [...container.querySelectorAll('.wd-view-tile[data-bed], .wd-bed-row[data-bed]')].find(el => el.dataset.bed === String(candidates[0].id));
        if (next) { e.preventDefault(); node.tabIndex = -1; next.tabIndex = 0; focusBed = next.dataset.bed; next.focus(); }
    };
    const searchKeydown = e => { if (e.defaultPrevented) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.target.closest('[data-room-editor]')) { e.preventDefault(); showCommands(); return; } if (scope !== 'room') return; const search = container.querySelector('.wd-search'); if (!search) return; const editing = e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName); if (e.key === '/' && !editing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); search.focus(); } else if (e.key === 'Escape' && e.target === search) { e.preventDefault(); search.value = ''; keyword = ''; updateMatches(); search.blur(); } else if (e.key === 'Enter' && e.target === search && keyword.trim()) { e.preventDefault(); const r = room(board()); const node = [...container.querySelectorAll('.wd-view-tile[data-bed], .wd-bed-row[data-bed]')].find(el => !el.hidden && r?.beds.some(bed => String(bed.id) === el.dataset.bed && match(bed))); if (node) { node.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block:'center', inline:'center'}); node.classList.remove('wd-flash'); void node.offsetWidth; node.classList.add('wd-flash'); setTimeout(() => node.classList.remove('wd-flash'), 900); } } };
    const studioInput = e => { if (!e.target.closest('[data-room-editor]')) input(e); };
    const searchControls = e => {
        const input = e.target.closest('[data-field="search"], [data-field="keyword"]'); if (!input) return;
        if (e.key === 'Escape') { clearTimeout(searchTimer); input.value = ''; keyword = ''; searchIndex = 0; if (scope === 'room') updateMatches(); else { render(); container.querySelector('[data-field="search"]')?.focus(); } e.preventDefault(); e.stopImmediatePropagation(); return; }
        if (scope !== 'dept') return;
        const items = [...container.querySelectorAll('[data-search-index]')];
        if (['ArrowDown','ArrowUp'].includes(e.key) && items.length) { e.preventDefault(); searchIndex = (searchIndex + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach((item, i) => item.classList.toggle('is-active', i === searchIndex)); items[searchIndex].scrollIntoView({block:'nearest'}); }
        else if (e.key === 'Enter' && items.length) { e.preventDefault(); jumpSearch(items[searchIndex]); }
    };
    const resultClick = e => { const item = e.target.closest('[data-search-room]'); if (item) { e.preventDefault(); e.stopImmediatePropagation(); jumpSearch(item); } };
    const touchStart = e => { if (!mobile() || e.touches.length !== 1) return; const t = e.touches[0]; gesture = {x:t.clientX, y:t.clientY, area:!!e.target.closest('.wd-room-stage, .wd-bed-list, [data-room-map]'), top:window.scrollY <= 0 && document.documentElement.scrollTop <= 0, blocked:!!patientDrag || !!e.target.closest('.is-patient-dragging')}; };
    const touchMove = e => { if (!gesture || e.touches.length !== 1) return; const dx = e.touches[0].clientX - gesture.x, dy = e.touches[0].clientY - gesture.y; if (gesture.top && dy > 0 && Math.abs(dx) < 40) { let indicator = container.querySelector('.wd-pull-sync'); if (!indicator) { indicator = document.createElement('div'); indicator.className = 'wd-pull-sync'; indicator.setAttribute('role', 'status'); indicator.setAttribute('aria-label', 'Đồng bộ'); container.prepend(indicator); } indicator.classList.toggle('is-ready', dy > 70); } };
    const touchEnd = e => { if (!gesture) return; const start = gesture; gesture = null; const t = e.changedTouches[0], dx = t ? t.clientX - start.x : 0, dy = t ? t.clientY - start.y : 0; container.querySelector('.wd-pull-sync')?.remove(); if (e.type === 'touchcancel') return; if (start.top && dy > 70 && Math.abs(dx) < 40) { const indicator = document.createElement('div'); indicator.className = 'wd-pull-sync is-ready'; container.prepend(indicator); Promise.resolve(syncNow()).finally(() => indicator.remove()); return; } if (scope !== 'room' || editBeds || !start.area || start.blocked || patientDrag || Math.abs(dx) <= 60 || Math.abs(dy) >= 40) return; const rooms = (board()?.rooms || []).filter(r => r.kind !== 'sim_room'), i = rooms.findIndex(r => String(r.id) === String(roomId)), next = rooms[i + (dx < 0 ? 1 : -1)]; if (!next) return; roomId = next.id; syncRoomUrl(); render(); const stage = container.querySelector('.wd-room-stage'); if (stage) { stage.classList.add(dx < 0 ? 'wd-slide-next' : 'wd-slide-prev'); setTimeout(() => stage.classList.remove('wd-slide-next', 'wd-slide-prev'), 180); } };
    container.addEventListener('keydown', searchControls, true); container.addEventListener('click', resultClick, true); container.addEventListener('touchstart', touchStart, {passive:true}); container.addEventListener('touchmove', touchMove, {passive:true}); container.addEventListener('touchend', touchEnd); container.addEventListener('touchcancel', touchEnd);
    container.addEventListener('click',suppressHeldClick,true); container.addEventListener('click',click); container.addEventListener('keydown',keydown); container.addEventListener('change',change); container.addEventListener('input',studioInput); container.addEventListener('pointerdown',pointerDown); container.addEventListener('pointermove',pointerMove); container.addEventListener('pointerup',pointerUp); container.addEventListener('pointercancel',pointerUp); container.addEventListener('contextmenu',quickContext); container.addEventListener('pointerdown',holdDown); container.addEventListener('pointermove',holdMove); container.addEventListener('pointerup',holdEnd); container.addEventListener('pointercancel',holdEnd); document.addEventListener('pointerdown',outsideQuick); document.addEventListener('keydown',roomKeys); window.addEventListener('benhphong:change',external); document.addEventListener('keydown',searchKeydown);
    if (loadingBoard) { const requested = boardId; loadSharedBoard(requested).then(value => { if (!value) onToast?.('Không tìm thấy sơ đồ được chia sẻ.', 'error'); else if (sharedLink) { readOnly = value.publicEdit !== true; if (readOnly) onToast?.('Link này chỉ cho xem'); } }).catch(err => onToast?.(err.message || 'Không tải được sơ đồ.', 'error')).finally(() => { loadingBoard = false; if (!destroyed) render(); }); }
    render();
    return { refresh: external, destroy() { destroyed = true; clearTimeout(roomOrderHold?.timer); container.removeEventListener('dragstart',orderDragStart); container.removeEventListener('dragover',orderDragOver); container.removeEventListener('drop',orderDrop); container.removeEventListener('dragend',orderDragEnd); container.removeEventListener('pointerdown',orderDown); container.removeEventListener('pointermove',orderMove); container.removeEventListener('pointerup',orderUp); container.removeEventListener('pointercancel',orderUp); clearInterval(syncTimer); window.removeEventListener('online', networkListener); window.removeEventListener('offline', networkListener); clearTimeout(undoTimer); clearTimeout(hold?.timer); closeQuickStatus(); undoNotice?.remove(); palette?.close(); cleanupFloor(); roomMap?.destroy(); roomMap = null; peek?.destroy(); peek = null; popover?.close(); wizard?.close(); wizard = null; editor?.destroy(); editor = null; container.removeEventListener('click',suppressHeldClick,true); container.removeEventListener('click',click); container.removeEventListener('keydown',keydown); container.removeEventListener('change',change); container.removeEventListener('input',studioInput); container.removeEventListener('pointerdown',pointerDown); container.removeEventListener('pointermove',pointerMove); container.removeEventListener('pointerup',pointerUp); container.removeEventListener('pointercancel',pointerUp); container.removeEventListener('contextmenu',quickContext); container.removeEventListener('pointerdown',holdDown); container.removeEventListener('pointermove',holdMove); container.removeEventListener('pointerup',holdEnd); container.removeEventListener('pointercancel',holdEnd); document.removeEventListener('pointerdown',outsideQuick); document.removeEventListener('keydown',roomKeys); window.removeEventListener('benhphong:change',external); window.removeEventListener('ward-sync',syncListener); document.removeEventListener('keydown',searchKeydown); container.innerHTML = ''; } };
}
