import { swapBeds } from '../medical-record/ward-layout-ops.js';
import { maskName } from '../medical-record/ward-logic.js';
import { orientRoomForPortrait } from '../medical-record/ward-store.js';

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const size = value => Number(value) === 2 ? 2 : 1;
const intersects = (a, b) => a.col < b.col + size(b.w) && a.col + size(a.w) > b.col && a.row < b.row + size(b.h) && a.row + size(a.h) > b.row;
const aisleIndex = room => room.aisleAfterRow != null && Number.isInteger(Number(room.aisleAfterRow)) && Number(room.aisleAfterRow) >= 0 && Number(room.aisleAfterRow) < Number(room.bedRows) - 1 ? Number(room.aisleAfterRow) : -1;
const rowTrack = (row, room) => Number(row) + 1 + (aisleIndex(room) >= 0 && Number(row) > aisleIndex(room) ? 1 : 0);
const rowPlacement = (row, height, room) => `${rowTrack(row, room)} / ${rowTrack(Number(row) + height - 1, room) + 1}`;

function roomGridHtml(room, { bedHtml, decorHtml, selection = new Set(), landed = new Set(), selectedBed, onMoveTo, tool, hideNames, readOnly = false, isDimmed = () => false, density = 'full' }) {
    const cols = Math.max(1, Number(room.bedCols) || 1), rows = Math.max(1, Number(room.bedRows) || 1), aisle = aisleIndex(room);
    const tracks = aisle < 0 ? `repeat(${rows},var(--cell))` : `repeat(${aisle + 1},var(--cell)) var(--aisle) repeat(${rows - aisle - 1},var(--cell))`;
    const cells = Array.from({ length: cols * rows }, (_, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        const occupied = (room.beds || []).some(b => intersects(b, { col, row })) || (room.decorTiles || []).some(tile => intersects(tile, { col, row }));
        return `<div class="wd-ed-cell" data-col="${col}" data-row="${row}" style="grid-column:${col + 1};grid-row:${rowTrack(row, room)}">${!readOnly && tool === 'select' && !occupied ? `<div class="wd-ed-cell-add"><button type="button" data-place-col="${col}" data-place-row="${row}">+ Giường</button>${selectedBed && onMoveTo ? `<button type="button" data-move-col="${col}" data-move-row="${row}">Chuyển ${escapeHtml(selectedBed.name)} tới đây</button>` : ''}</div>` : ''}</div>`;
    }).join('');
    const decor = (room.decorTiles || []).map(tile => `<div class="wd-ed-item is-decor${tile.kind === 'door' ? ' is-door' : ''}" style="grid-column:${Number(tile.col) + 1};grid-row:${rowTrack(tile.row, room)}">${decorHtml(tile.kind)}</div>`).join('');
    const beds = (room.beds || []).map(bed => {
        const selected = selection.has(bed.id);
        const nearDoor = (room.doorSide === 'top' && Number(bed.row) === 0 || room.doorSide === 'bottom' && Number(bed.row) + size(bed.h) === rows) && Number(bed.col) < cols / 2 && Number(bed.col) + size(bed.w) > cols / 2 || (room.doorSide === 'left' && Number(bed.col) === 0 || room.doorSide === 'right' && Number(bed.col) + size(bed.w) === cols) && Number(bed.row) < rows / 2 && Number(bed.row) + size(bed.h) > rows / 2;
        const patient = bed.occupied ? ((typeof hideNames === 'function' ? hideNames() : hideNames) ? maskName(bed.patientName) : bed.patientName) || 'có bệnh nhân' : 'trống';
        const bedName = String(bed.name || '').trim();
        const label = `${/^giường(?:\s|$)/i.test(bedName) ? bedName : `Giường ${bedName}`.trim()}, ${patient}${readOnly ? '' : `, hàng ${Number(bed.row) + 1} cột ${Number(bed.col) + 1}`}`;
        return `<div class="wd-ed-item is-bed${nearDoor ? ' is-near-door' : ''}${selected ? ' is-selected' : ''}${landed.has(String(bed.id)) ? ' is-landed' : ''}${readOnly && isDimmed(bed) ? ' is-dim' : ''}" role="${readOnly ? 'button' : 'group'}"${readOnly ? ' tabindex="0"' : ''} aria-label="${escapeHtml(label)}" data-bed-id="${escapeHtml(bed.id)}" style="grid-column:${Number(bed.col) + 1} / span ${size(bed.w)};grid-row:${rowPlacement(bed.row, size(bed.h), room)}">${bedHtml(bed, readOnly ? density : selected)}</div>`;
    }).join('');
    const aisleHtml = aisle >= 0 ? `<div class="wd-ed-aisle" style="grid-column:1 / -1;grid-row:${aisle + 2}"><i class="fa-solid fa-person-walking" aria-hidden="true"></i> Lối đi</div>` : '';
    const opening = (kind, label) => { const pos = `${Math.max(0, Math.min(1, Number(room[`${kind}Pos`] ?? .5) || 0)) * 100}%`; return `<div class="wd-ed-${kind}" data-edge data-opening="${kind}" style="--opening-pos:${pos}" aria-label="${label}"${readOnly ? '' : ' tabindex="0" role="button"'}>${readOnly ? '' : `<div class="wd-ed-${kind}-handle" aria-hidden="true"></div>`}</div><span class="wd-ed-${kind}-label" style="--opening-pos:${pos}" aria-hidden="true">${label}</span>`; };
    return { cols, rows, tracks, content: `${cells}${decor}${beds}${aisleHtml}`, walls: opening('door', 'Cửa') + opening('window', 'Cửa sổ') };
}

/** Mount a read-only room grid; activation and room state belong to the caller. */
export function mountRoomMap(host, { getRoom, bedHtml, decorHtml, isDimmed = () => false, onActivate = () => {}, minCell = 72, maxCell = 180 }) {
    let destroyed = false;
    function update() {
        if (destroyed) return;
        const original = getRoom(), oriented = host.clientWidth < 720 ? orientRoomForPortrait(original) : { room: original, rotation: 0 }, room = oriented.room, cols = Math.max(1, Number(room.bedCols) || 1);
        const available = host.clientWidth - 74;
        const cell = Math.max(1, Math.min(maxCell, (available - (cols - 1) * 8) / cols));
        const density = cell < 88 ? 'compact' : 'full';
        const grid = roomGridHtml(room, { bedHtml, decorHtml, isDimmed, density, readOnly: true });
        const focused = host.contains(document.activeElement) ? document.activeElement.closest('[data-bed-id]')?.dataset.bedId : null;
        host.innerHTML = `<div class="wd-map-ro" data-rotation="${oriented.rotation}" data-density="${density}"><div class="wd-ed-grid" data-door="${escapeHtml(room.doorSide)}" data-window="${escapeHtml(room.windowSide)}" style="--cell:${cell}px;--aisle:22px;--cols:${grid.cols};--rows:${grid.rows};--row-tracks:${grid.tracks}">${grid.content}${grid.walls}</div></div>`;
        if (focused != null) [...host.querySelectorAll('[data-bed-id]')].find(el => el.dataset.bedId === focused)?.focus();
    }
    function target(e) { const el = e.target.closest('[data-bed-id]'); return el && host.contains(el) ? el : null; }
    function activate(e) {
        const el = target(e), bed = el && (getRoom().beds || []).find(item => String(item.id) === el.dataset.bedId);
        if (bed) onActivate(bed.id, e);
    }
    function keydown(e) {
        const el = target(e);
        if (!el) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(e); return; }
        const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!dir) return;
        const beds = getRoom().beds || [], current = beds.find(b => String(b.id) === el.dataset.bedId);
        if (!current) return;
        const candidates = beds.filter(b => b !== current && ((Number(b.col) - Number(current.col)) * dir[0] + (Number(b.row) - Number(current.row)) * dir[1]) > 0);
        candidates.sort((a, b) => {
            const score = bed => { const dx = Number(bed.col) - Number(current.col), dy = Number(bed.row) - Number(current.row); return Math.abs(dx * dir[0] + dy * dir[1]) + Math.abs(dx * dir[1] + dy * dir[0]) * 2; };
            return score(a) - score(b);
        });
        if (candidates.length) { e.preventDefault(); [...host.querySelectorAll('[data-bed-id]')].find(item => item.dataset.bedId === String(candidates[0].id))?.focus(); }
    }
    host.addEventListener('click', activate);
    host.addEventListener('keydown', keydown);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(host);
    update();
    return { update, destroy() { destroyed = true; observer?.disconnect(); host.removeEventListener('click', activate); host.removeEventListener('keydown', keydown); host.innerHTML = ''; } };
}

/** Mount an interactive room grid; callbacks own the room and selection state. */
export function createRoomCanvas(host, options) {
    const { getRoom, getSelection, setSelection, getTool, getZoom, onZoom, bedHtml: renderBedHtml, decorHtml, onMoveBeds, onSwapBeds, onMoveTo, onTileAction, onPaintCell, onPlaceBed, onContextMenu, onInsertLine, onRemoveLine, onBedAction, onQuickEdit, onRename, onAddLine, onOpening, hideNames = false, getHudHidden = () => false } = options;
    const bedHtml = (bed, selected) => renderBedHtml((typeof hideNames === 'function' ? hideNames() : hideNames) ? { ...bed, patientName: maskName(bed.patientName) } : bed, selected);
    let gesture = null;
    let longPress = null;
    let scrollFrame = 0, dragPointer = null;
    let suppressContext = false;
    let destroyed = false;
    const touches = new Map();
    let pinch = null;
    let lastTap = null;
    let previousBeds = null;
    let landedTimer = null;
    let selectedOpening = null;

    function render() {
        if (destroyed) return;
        const room = getRoom();
        const positions = new Map((room.beds || []).map(b => [String(b.id), `${b.col},${b.row}`]));
        const landed = new Set(previousBeds ? [...positions].filter(([id, pos]) => !previousBeds.has(id) || previousBeds.get(id) !== pos).map(([id]) => id) : []);
        previousBeds = positions;
        const selection = getSelection();
        const cols = Math.max(1, Number(room.bedCols) || 1);
        const rows = Math.max(1, Number(room.bedRows) || 1);
        const selectedBed = getTool() === 'select' && selection.size === 1 ? (room.beds || []).find(b => selection.has(b.id)) : null;
        const ruler = (axis, count) => Array.from({ length: count }, (_, i) => `<div class="wd-ed-ruler-cell"><button type="button" class="wd-ed-ruler-number" data-line-menu="${i}" data-axis="${axis}" aria-label="Tùy chọn ${axis === 'col' ? 'cột' : 'hàng'} ${i + 1}">${i + 1}</button><button type="button" class="wd-ed-line-btn" data-line-add="${i + 1}" data-axis="${axis}" aria-label="Thêm ${axis === 'col' ? 'cột' : 'hàng'} sau ${i + 1}">+</button><button type="button" class="wd-ed-line-btn" data-line-del="${i}" data-axis="${axis}" aria-label="Xóa ${axis === 'col' ? 'cột' : 'hàng'} ${i + 1}">−</button></div>`).join('');
        const { tracks, content, walls } = roomGridHtml(room, { bedHtml, decorHtml, selection, landed, selectedBed, onMoveTo, tool: getTool(), hideNames });
        const zoom = Math.min(2, Math.max(.1, Number(getZoom()) || 1));
        let controls = '';
        if (selectedBed && !getHudHidden()) {
            const b = selectedBed, pos = `grid-column:${Number(b.col) + 1} / span ${size(b.w)};grid-row:${rowPlacement(b.row, size(b.h), room)}`;
            const actions = [['rotate', 'rotate-right', 'Xoay'], ['duplicate', 'clone', 'Nhân bản'], ['delete', 'trash', 'Xóa'], ['more', 'ellipsis', 'Thêm']];
            controls = `<div class="wd-ed-controls" style="${pos}"><div class="wd-ed-hud" data-tour="hud">${actions.map(([action, icon, label]) => `<button type="button" data-bed-action="${action}" data-id="${escapeHtml(b.id)}" aria-label="${label}" title="${label}"><i class="fa-solid fa-${icon}" aria-hidden="true"></i></button>`).join('')}</div></div>`;
        }
        const edges = `${rows < 12 ? '<button type="button" class="wd-ed-edge-add is-row" data-add-line="row" aria-label="Thêm hàng"><span class="wd-ed-edge-content"><i class="fa-solid fa-plus" aria-hidden="true"></i> <span class="wd-ed-edge-label">Hàng</span></span></button>' : ''}${cols < 12 ? '<button type="button" class="wd-ed-edge-add is-col" data-add-line="col" aria-label="Thêm cột"><span class="wd-ed-edge-content"><i class="fa-solid fa-plus" aria-hidden="true"></i> <span class="wd-ed-edge-label">Cột</span></span></button>' : ''}`;
        const rulerY = Array.from({length: rows}, (_, i) => `<div style="grid-row:${rowTrack(i, room)}">${ruler('row', 1).replaceAll('data-line-menu="0"', `data-line-menu="${i}"`).replaceAll('data-line-add="1"', `data-line-add="${i + 1}"`).replaceAll('data-line-del="0"', `data-line-del="${i}"`).replaceAll('hàng 1', `hàng ${i + 1}`).replaceAll('sau 1', `sau ${i + 1}`).replace('>1</button>', `>${i + 1}</button>`)}</div>`).join('');
        host.innerHTML = `<div class="wd-ed-canvas"><div class="wd-ed-stage" data-density="${88 * zoom < 110 ? 'compact' : 'full'}" style="--wd-zoom:${zoom};--cols:${cols};--rows:${rows};--row-tracks:${tracks}"><div class="wd-ed-ruler-x">${ruler('col', cols)}</div><div class="wd-ed-ruler-y">${rulerY}</div><div class="wd-ed-grid" data-door="${escapeHtml(room.doorSide)}" data-window="${escapeHtml(room.windowSide)}" tabindex="0">${content}${controls}${walls}${edges}</div></div></div>`;
        if (selectedOpening) host.querySelector(`[data-opening="${selectedOpening}"]`)?.classList.add('is-selected');
        host.querySelectorAll('.wd-ed-item.is-bed').forEach((item, index) => {
            const label = item.querySelector('[data-bed-label]');
            const name = label?.textContent.trim();
            if (label) { label.title ||= name; label.setAttribute('aria-label', label.title || name); }
            const status = item.querySelector('.wd-tile-status');
            if (status) status.title = `Tình trạng: ${status.getAttribute('aria-label')} · Bấm để đổi`;
            const chip = item.querySelector('.wd-tile-chip');
            if (chip) { const label = chip.getAttribute('aria-label') || chip.getAttribute('title') || chip.textContent.trim(); chip.textContent = label; chip.title = label; }
        });
        if (selectedBed) host.querySelectorAll('.wd-ed-ruler-number').forEach(number => {
            const axis = number.dataset.axis, start = Number(axis === 'col' ? selectedBed.col : selectedBed.row);
            const span = size(axis === 'col' ? selectedBed.w : selectedBed.h), index = Number(number.dataset.lineMenu);
            number.classList.toggle('is-ruler-selected', index >= start && index < start + span);
        });
        clearTimeout(landedTimer);
        landedTimer = setTimeout(() => host.querySelectorAll('.is-landed').forEach(el => el.classList.remove('is-landed')), 220);
        positionHud();
    }

    function positionHud() {
        const hud = host.querySelector('.wd-ed-hud'), stage = host.querySelector('.wd-ed-stage');
        if (!hud || !stage) return;
        const anchor = hud.parentElement.getBoundingClientRect(), bounds = stage.getBoundingClientRect();
        const gridTop = host.querySelector('.wd-ed-grid').getBoundingClientRect().top;
        const above = anchor.top - hud.offsetHeight - 8 >= gridTop;
        const w = hud.offsetWidth, h = hud.offsetHeight, center = (anchor.left + anchor.right) / 2;
        const x = Math.max(bounds.left, Math.min(center - w / 2, bounds.right - w));
        const y = above ? anchor.top - h - 8 : anchor.bottom + 8;
        hud.classList.toggle('is-below', !above);
        Object.assign(hud.style, { left: `${x - anchor.left}px`, top: `${y - anchor.top}px`, bottom: 'auto', transform: 'none' });
        hud.style.setProperty('--connector-x', `${center - x}px`);
        hud.style.setProperty('--connector-length', `${Math.max(0, above ? anchor.top - y - h : y - anchor.bottom)}px`);
    }

    function gridPoint(x, y, clamp = false) {
        const grid = host.querySelector('.wd-ed-grid');
        if (!grid) return null;
        const rect = grid.getBoundingClientRect(), room = getRoom();
        if (!rect.width || !rect.height) return null;
        const style = getComputedStyle(grid), cell = parseFloat(style.gridTemplateColumns), gap = parseFloat(style.columnGap) || 0;
        let col = Math.floor((x - rect.left - grid.clientLeft - parseFloat(style.paddingLeft)) / (cell + gap));
        let localY = y - rect.top - grid.clientTop - parseFloat(style.paddingTop);
        const aisle = aisleIndex(room), aisleHeight = parseFloat(style.getPropertyValue('--aisle')) || cell * 22 / 88, start = (aisle + 1) * (cell + gap);
        if (aisle >= 0 && localY >= start) localY -= Math.min(aisleHeight + gap, localY - start);
        let row = Math.floor(localY / (cell + gap));
        if (clamp) {
            col = Math.max(0, Math.min(room.bedCols - 1, col));
            row = Math.max(0, Math.min(room.bedRows - 1, row));
        } else if (col < 0 || row < 0 || col >= room.bedCols || row >= room.bedRows) return null;
        return { col, row };
    }

    function clearPreview() {
        host.querySelectorAll('.wd-ed-ghost, .wd-ed-marquee, .wd-ed-drag-tip').forEach(el => el.remove());
        host.querySelectorAll('.is-drop-ok, .is-drop-bad, .is-dragging, .is-crosshair, .is-ruler-target').forEach(el => el.classList.remove('is-drop-ok', 'is-drop-bad', 'is-dragging', 'is-crosshair', 'is-ruler-target'));
    }

    function hoverPreview(e) {
        clearPreview();
        const tool = getTool(), point = gridPoint(e.clientX, e.clientY), grid = host.querySelector('.wd-ed-grid');
        if (!grid || !point || !grid.contains(e.target) || (tool !== 'bed' && !tool.startsWith('decor:'))) return;
        const room = getRoom(), blocked = [...(room.beds || []), ...(room.decorTiles || [])].some(item => intersects(item, point));
        const ghost = document.createElement('div');
        ghost.className = `wd-ed-ghost is-hover${blocked ? ' is-bad' : ''}`;
        ghost.style.gridColumn = `${point.col + 1}`;
        ghost.style.gridRow = `${rowTrack(point.row, room)}`;
        ghost.innerHTML = tool === 'bed' ? bedHtml({ id: '', name: '', col: point.col, row: point.row, w: 1, h: 1, occupied: false }, false) : decorHtml(tool.slice(6));
        grid.appendChild(ghost);
    }

    function movePreview(dc, dr) {
        clearPreview();
        const room = getRoom(), grid = host.querySelector('.wd-ed-grid');
        if (!grid) return;
        const ids = new Set(gesture.ids), moving = (room.beds || []).filter(b => ids.has(b.id));
        const targets = moving.map(b => ({ ...b, col: b.col + dc, row: b.row + dr }));
        const targetPoint = gesture.dropPoint;
        gesture.swapId = null;
        const valid = targets.every(b => b.col >= 0 && b.row >= 0 && b.col + size(b.w) <= room.bedCols && b.row + size(b.h) <= room.bedRows && !(room.beds || []).some(other => !ids.has(other.id) && intersects(b, other)) && !(room.decorTiles || []).some(tile => intersects(b, tile)));
        gesture.valid = valid;
        for (const bed of targets) {
            const ghost = document.createElement('div');
            ghost.className = `wd-ed-ghost is-drop-preview${gesture.valid ? '' : ' is-bad'}`;
            ghost.style.gridColumn = `${bed.col + 1} / span ${size(bed.w)}`;
            ghost.style.gridRow = rowPlacement(bed.row, size(bed.h), room);
            ghost.innerHTML = bedHtml(bed, false);
            grid.appendChild(ghost);
        }
        host.querySelectorAll('.wd-ed-item.is-bed').forEach(el => { if (ids.has(el.dataset.bedId)) el.classList.add('is-dragging'); });
        host.querySelectorAll('.wd-ed-cell').forEach(el => {
            const cell = { col: Number(el.dataset.col), row: Number(el.dataset.row) };
            if (targetPoint && (cell.col === targetPoint.col || cell.row === targetPoint.row)) el.classList.add('is-crosshair');
            if (targets.some(bed => intersects(bed, cell))) el.classList.add(gesture.valid ? 'is-drop-ok' : 'is-drop-bad');
        });
        if (targetPoint) host.querySelectorAll('.wd-ed-ruler-number').forEach(el => {
            if (Number(el.dataset.lineMenu) === (el.dataset.axis === 'col' ? targetPoint.col : targetPoint.row)) el.classList.add('is-ruler-target');
        });
    }

    function marqueePreview(end) {
        clearPreview();
        const grid = host.querySelector('.wd-ed-grid');
        if (!grid) return;
        const r = grid.getBoundingClientRect();
        const x0 = Math.max(0, Math.min(grid.clientWidth, gesture.x - r.left - grid.clientLeft));
        const y0 = Math.max(0, Math.min(grid.clientHeight, gesture.y - r.top - grid.clientTop));
        const x1 = Math.max(0, Math.min(grid.clientWidth, end.x - r.left - grid.clientLeft));
        const y1 = Math.max(0, Math.min(grid.clientHeight, end.y - r.top - grid.clientTop));
        const marker = document.createElement('div');
        marker.className = 'wd-ed-marquee';
        Object.assign(marker.style, { position: 'absolute', left: `${Math.min(x0, x1)}px`, top: `${Math.min(y0, y1)}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px`, pointerEvents: 'none' });
        grid.appendChild(marker);
    }

    function paint(point) {
        if (!point || !gesture) return;
        const key = `${point.col},${point.row}`;
        if (!gesture.painted.has(key)) {
            gesture.painted.add(key);
            onPaintCell(point.col, point.row);
        }
    }

    function paintLine(from, to) {
        if (!to) return;
        if (!from) { paint(to); return; }
        const steps = Math.max(Math.abs(to.col - from.col), Math.abs(to.row - from.row));
        for (let i = 1; i <= steps; i++) paint({ col: Math.round(from.col + (to.col - from.col) * i / steps), row: Math.round(from.row + (to.row - from.row) * i / steps) });
    }

    function stopTimer() { clearTimeout(longPress); longPress = null; }
    function stopScroll() { cancelAnimationFrame(scrollFrame); scrollFrame = 0; dragPointer = null; }
    function autoScroll() {
        scrollFrame = 0;
        if (!gesture?.moved || !dragPointer) return;
        const { clientX:x, clientY:y } = dragPointer, canvas = host.querySelector('.wd-ed-canvas');
        if (!canvas || x < 0 || y < 0 || x > innerWidth || y > innerHeight) { stopScroll(); return; }
        const speed = (v, start, end) => v < start || v > end ? 0 : v - start < 48 ? -18 * (48 - (v - start)) / 48 : end - v < 48 ? 18 * (48 - (end - v)) / 48 : 0;
        const r = canvas.getBoundingClientRect(), left = Math.max(0, r.left), right = Math.min(innerWidth, r.right), top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom);
        const dx = speed(x, left, right), dy = speed(y, top, bottom), oldX = canvas.scrollLeft, oldY = canvas.scrollTop;
        canvas.scrollBy(dx, dy);
        const wx = speed(x, 0, innerWidth), wy = speed(y, 0, innerHeight);
        if (canvas.scrollLeft === oldX || canvas.scrollTop === oldY) window.scrollBy(canvas.scrollLeft === oldX ? (dx || wx) : 0, canvas.scrollTop === oldY ? (dy || wy) : 0);
        scrollFrame = -1;
        pointerMove(dragPointer);
        if (gesture?.moved && dragPointer) scrollFrame = requestAnimationFrame(autoScroll);
    }
    function finish() { stopTimer(); stopScroll(); clearPreview(); document.body.classList.remove('wd-ed-dragging', 'wd-ed-touch-dragging'); gesture = null; }
    function pointerDown(e) {
        if (e.target.closest('.wd-ed-line-btn, .wd-ed-hud, .wd-ed-nudge, .wd-ed-edge-add, .wd-ed-cell-add, .wd-ed-rename')) return;
        const opening = e.target.closest('[data-opening]');
        if (opening && e.button === 0 && !gesture) {
            e.preventDefault(); e.stopPropagation(); selectedOpening = opening.dataset.opening;
            host.querySelectorAll('[data-opening]').forEach(el => el.classList.toggle('is-selected', el === opening));
            opening.focus({ preventScroll: true });
            gesture = { opening: selectedOpening, pointerId: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', ready: e.pointerType !== 'touch', moved: false };
            opening.setPointerCapture(e.pointerId);
            if (gesture.touch) { const active = gesture; longPress = setTimeout(() => { if (gesture === active) active.ready = true; }, 200); }
            return;
        }
        if (e.pointerType === 'touch' && (touches.size || e.target.closest('.wd-ed-grid'))) {
            touches.set(e.pointerId, { x:e.clientX, y:e.clientY });
            host.setPointerCapture(e.pointerId);
            if (touches.size === 2) {
                finish();
                const [a, b] = [...touches.values()], canvas = host.querySelector('.wd-ed-canvas');
                pinch = { distance:Math.hypot(a.x-b.x, a.y-b.y), x:(a.x+b.x)/2, y:(a.y+b.y)/2, scrollLeft:canvas?.scrollLeft || 0, scrollTop:canvas?.scrollTop || 0 };
                e.preventDefault();
                return;
            }
            if (touches.size > 1) return;
        }
        if (gesture || e.button !== 0) return;
        suppressContext = false;
        const grid = host.querySelector('.wd-ed-grid');
        if (!grid || !grid.contains(e.target)) return;
        const point = gridPoint(e.clientX, e.clientY);
        if (!point) return;
        if (e.pointerType !== 'touch') e.preventDefault();
        grid.focus({ preventScroll: true });
        const room = getRoom();
        const bed = (room.beds || []).find(b => intersects(b, point));
        const tool = getTool(), modified = e.shiftKey || e.ctrlKey || e.metaKey;
        const tileTarget = e.target.closest('[data-tile-avatar], [data-tile-status], [data-bed-label]');
        gesture = { pointerId: e.pointerId, touch: e.pointerType === 'touch', x: e.clientX, y: e.clientY, point, last: point, bedId: bed?.id ?? null, tileAction: tileTarget?.hasAttribute('data-tile-avatar') ? 'cycle-gender' : tileTarget?.hasAttribute('data-tile-status') ? 'cycle-status' : tileTarget ? 'rename' : null, tool, modified, moved: false, painted: new Set(), ids: [], valid: false };
        host.setPointerCapture(e.pointerId);
        if (tool === 'select' && bed && e.pointerType !== 'touch') {
            const selected = new Set(getSelection());
            if (modified) {
                selected.has(bed.id) ? selected.delete(bed.id) : selected.add(bed.id);
                gesture.ids = [...selected]; setSelection([...selected]);
            } else if (!selected.has(bed.id)) {
                selected.clear(); selected.add(bed.id); gesture.ids = [...selected]; setSelection([...selected]);
            }
            gesture.ids = [...selected];
        } else if (tool === 'erase' || tool.startsWith('decor:')) paint(point);
        if (e.pointerType === 'touch') {
            const active = gesture;
            longPress = setTimeout(() => {
                if (gesture !== active || active.moved) return;
                if (active.tool === 'select' && active.bedId != null) {
                    active.ready = true;
                    document.body.classList.add('wd-ed-touch-dragging');
                    navigator.vibrate?.(10);
                    const selected = new Set(getSelection());
                    if (!selected.has(active.bedId)) { selected.clear(); selected.add(active.bedId); }
                    active.ids = [...selected];
                }
                if (active.ready) return;
                longPress = setTimeout(() => {
                    if (gesture !== active || active.moved) return;
                    active.context = true;
                    suppressContext = true;
                    onContextMenu({ bedId: active.bedId, col: point.col, row: point.row, clientX: active.x, clientY: active.y });
                }, 150);
            }, 300);
        }
    }

    function pointerMove(e) {
        if (gesture?.opening && gesture.pointerId === e.pointerId) {
            if (!gesture.ready) { if (Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 8) finish(); return; }
            if (Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) < 4 && !gesture.moved) return;
            gesture.moved = true;
            const grid = host.querySelector('.wd-ed-grid'), r = grid.getBoundingClientRect(), room = getRoom();
            const distances = { top: Math.abs(e.clientY-r.top), right: Math.abs(e.clientX-r.right), bottom: Math.abs(e.clientY-r.bottom), left: Math.abs(e.clientX-r.left) };
            const side = Object.keys(distances).sort((a,b) => distances[a]-distances[b])[0], horizontal = side === 'top' || side === 'bottom';
            const count = horizontal ? room.bedCols : room.bedRows, raw = horizontal ? (e.clientX-r.left)/r.width : (e.clientY-r.top)/r.height;
            const pos = Math.max(0, Math.min(1, Math.round(raw * count * 2) / (count * 2)));
            gesture.side = side; gesture.pos = pos;
            grid.dataset[gesture.opening] = side;
            const el = grid.querySelector(`[data-opening="${gesture.opening}"]`); el.style.setProperty('--opening-pos', `${pos*100}%`); el.classList.add('is-preview');
            grid.querySelector(`.wd-ed-${gesture.opening}-label`)?.style.setProperty('--opening-pos', `${pos*100}%`);
            host.querySelector('.wd-ed-drag-tip')?.remove();
            const tip = document.createElement('div'); tip.className = 'wd-ed-drag-tip'; tip.textContent = `${gesture.opening === 'door' ? 'Cửa' : 'Cửa sổ'} · Tường ${{top:'trên',bottom:'dưới',left:'trái',right:'phải'}[side]} · ô ${Math.min(count, Math.floor(pos*count)+1)}`;
            Object.assign(tip.style, { left:`${e.clientX+14}px`, top:`${e.clientY+14}px` }); host.appendChild(tip); return;
        }
        if (touches.has(e.pointerId)) {
            touches.set(e.pointerId, { x:e.clientX, y:e.clientY });
            if (pinch && touches.size >= 2) {
                const [a, b] = [...touches.values()], distance = Math.hypot(a.x-b.x, a.y-b.y), x = (a.x+b.x)/2, y = (a.y+b.y)/2;
                const canvas = host.querySelector('.wd-ed-canvas');
                if (canvas) { canvas.scrollLeft = pinch.scrollLeft - (x-pinch.x); canvas.scrollTop = pinch.scrollTop - (y-pinch.y); }
                if (pinch.distance > 0 && distance > 0) {
                    const delta = getZoom() * (distance / pinch.distance - 1);
                    if (Math.abs(delta) >= .01) {
                        const left = canvas?.scrollLeft || 0, top = canvas?.scrollTop || 0;
                        onZoom(delta);
                        const current = host.querySelector('.wd-ed-canvas');
                        if (current) { current.scrollLeft = left; current.scrollTop = top; }
                        pinch.distance = distance;
                    }
                }
                pinch.x = x; pinch.y = y;
                const current = host.querySelector('.wd-ed-canvas');
                pinch.scrollLeft = current?.scrollLeft || 0; pinch.scrollTop = current?.scrollTop || 0;
                e.preventDefault(); return;
            }
            if (touches.size > 1 || pinch) return;
        }
        if (!gesture) { if (e.pointerType !== 'touch') hoverPreview(e); return; }
        if (gesture.pointerId !== e.pointerId || gesture.context) return;
        if (gesture.touch && !gesture.ready && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 8) { finish(); return; }
        if (gesture.touch && !gesture.ready) return;
        if (!gesture.moved && Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) >= 4) { gesture.moved = true; lastTap = null; stopTimer(); host.querySelector('.wd-ed-controls')?.classList.add('is-hidden'); }
        if (!gesture.moved) return;
        const point = gridPoint(e.clientX, e.clientY, true);
        if (!point) return;
        if (gesture.tool === 'select') {
            if (gesture.bedId != null && gesture.ids.includes(gesture.bedId)) {
                document.body.classList.add('wd-ed-dragging');
                dragPointer = { clientX:e.clientX, clientY:e.clientY, pointerId:e.pointerId, pointerType:e.pointerType };
                if (!scrollFrame) scrollFrame = requestAnimationFrame(autoScroll);
                gesture.dc = point.col - gesture.point.col; gesture.dr = point.row - gesture.point.row;
                gesture.dropPoint = point;
                movePreview(gesture.dc, gesture.dr);
                const tip = document.createElement('div');
                tip.className = `wd-ed-drag-tip${gesture.valid ? '' : ' is-bad'}`;
                const swapBed = (getRoom().beds || []).find(b => b.id === gesture.swapId);
                tip.textContent = `${gesture.ids.length > 1 ? `${gesture.ids.length} giường · ` : ''}${swapBed ? `Đổi chỗ với ${swapBed.name}` : `Hàng ${point.row + 1} · Cột ${point.col + 1}${gesture.valid ? '' : ' · Vướng'}`}`;
                Object.assign(tip.style, { left:`${e.clientX + 14}px`, top:`${e.clientY + 14}px` });
                host.appendChild(tip);
            } else if (gesture.bedId == null) marqueePreview({ x: e.clientX, y: e.clientY });
        } else if (gesture.tool === 'erase' || gesture.tool.startsWith('decor:')) {
            paintLine(gesture.last, gridPoint(e.clientX, e.clientY));
            gesture.last = gridPoint(e.clientX, e.clientY);
        }
    }

    function pointerUp(e) {
        if (gesture?.opening && gesture.pointerId === e.pointerId) {
            const g = gesture; finish();
            if (e.type !== 'pointercancel' && g.moved) onOpening?.(g.opening, g.side, g.pos); else render();
            if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
            return;
        }
        if (touches.has(e.pointerId)) {
            touches.delete(e.pointerId);
            if (pinch) {
                if (!touches.size) pinch = null;
                if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
                return;
            }
        }
        if (!gesture || gesture.pointerId !== e.pointerId) return;
        const g = gesture;
        if (!g.context && e.type !== 'pointercancel') {
            if (g.tool === 'select') {
                if (g.moved && g.bedId != null && g.swapId != null) onSwapBeds?.(g.bedId, g.swapId);
                else if (g.moved && g.bedId != null && g.valid && (g.dc || g.dr)) onMoveBeds(g.ids, g.dc, g.dr);
                else if (g.moved && g.bedId == null) {
                    const rect = { left: Math.min(g.x, e.clientX), right: Math.max(g.x, e.clientX), top: Math.min(g.y, e.clientY), bottom: Math.max(g.y, e.clientY) };
                    const ids = [...host.querySelectorAll('.wd-ed-item.is-bed')].filter(el => { const b = el.getBoundingClientRect(); return b.left < rect.right && b.right > rect.left && b.top < rect.bottom && b.bottom > rect.top; }).map(el => (getRoom().beds || []).find(b => String(b.id) === el.dataset.bedId)?.id).filter(id => id != null);
                    setSelection(g.modified ? [...new Set([...getSelection(), ...ids])] : ids);
                } else if (!g.moved && !g.modified) {
                    if (g.bedId != null) {
                        const now = Date.now(), isDouble = lastTap && lastTap.id === g.bedId && now - lastTap.time <= 350;
                        lastTap = isDouble ? null : { id: g.bedId, time: now };
                        setSelection([g.bedId]);
                        const bed = (getRoom().beds || []).find(b => b.id === g.bedId);
                        const el = [...host.querySelectorAll('.wd-ed-item.is-bed')].find(item => item.dataset.bedId === String(g.bedId));
                        if (isDouble && el) onQuickEdit?.(g.bedId, el.getBoundingClientRect());
                        else if (g.tileAction && bed && el) {
                            if (onTileAction) onTileAction(g.bedId, g.tileAction);
                            else if (g.tileAction === 'rename') rename(el, bed);
                        }
                    } else {
                        lastTap = null;
                        if (e.pointerType === 'touch') host.querySelector(`.wd-ed-cell[data-col="${g.point.col}"][data-row="${g.point.row}"]`)?.classList.add('is-add-visible');
                        else host.querySelector(`.wd-ed-cell[data-col="${g.point.col}"][data-row="${g.point.row}"]`)?.classList.add('is-add-visible');
                    }
                }
            } else if (g.tool === 'bed' && !g.moved) onPlaceBed(g.point.col, g.point.row);
        }
        finish();
        host.querySelector('.wd-ed-controls')?.classList.remove('is-hidden');
        if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
    }

    function click(e) {
        const action = e.target.closest('[data-bed-action]');
        if (action && host.contains(action)) {
            const bed = (getRoom().beds || []).find(b => String(b.id) === action.dataset.id);
            const el = [...host.querySelectorAll('.wd-ed-item.is-bed')].find(item => item.dataset.bedId === action.dataset.id);
            if (bed && action.dataset.bedAction === 'more' && el) { const rect = el.getBoundingClientRect(); onContextMenu({ bedId: bed.id, clientX: rect.right, clientY: rect.top }); }
            else if (bed && action.dataset.bedAction === 'edit' && onQuickEdit && el) onQuickEdit(bed.id, el.getBoundingClientRect());
            else if (bed) onBedAction?.(bed.id, action.dataset.bedAction);
            return;
        }
        const place = e.target.closest('[data-place-col]');
        if (place && host.contains(place)) { onPlaceBed(Number(place.dataset.placeCol), Number(place.dataset.placeRow)); return; }
        const move = e.target.closest('[data-move-col]');
        if (move && host.contains(move)) { const ids = [...getSelection()]; if (ids.length === 1) onMoveTo?.(ids[0], Number(move.dataset.moveCol), Number(move.dataset.moveRow)); return; }
        const edge = e.target.closest('[data-add-line]');
        if (edge && host.contains(edge)) { onAddLine?.(edge.dataset.addLine); return; }
        const number = e.target.closest('.wd-ed-ruler-number');
        if (number && host.contains(number)) {
            const rect = number.getBoundingClientRect();
            onContextMenu({ axis: number.dataset.axis, index: Number(number.dataset.lineMenu), clientX: rect.left, clientY: rect.bottom });
            return;
        }
        const btn = e.target.closest('.wd-ed-line-btn');
        if (!btn || !host.contains(btn)) return;
        const axis = btn.dataset.axis;
        if (btn.hasAttribute('data-line-add')) onInsertLine(axis, Number(btn.dataset.lineAdd));
        else onRemoveLine(axis, Number(btn.dataset.lineDel));
    }
    function rename(el, bed) {
        if (!onRename || el.querySelector('.wd-ed-rename')) return;
        const input = document.createElement('input');
        input.className = 'wd-ed-rename'; input.value = bed.name || ''; input.setAttribute('aria-label', 'Tên giường');
        el.appendChild(input); input.focus(); input.select();
        let cancelled = false;
        input.addEventListener('keydown', e => {
            e.stopPropagation();
            if (e.key === 'Escape') { cancelled = true; input.blur(); }
            else if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        });
        input.addEventListener('blur', () => { const name = input.value.trim(); input.remove(); if (!cancelled && name !== bed.name) onRename(bed.id, name); }, { once: true });
    }
    function keyDown(e) {
        if (selectedOpening && host.contains(document.activeElement)) {
            if (e.key === 'Escape') { selectedOpening = null; host.querySelectorAll('[data-opening]').forEach(el => el.classList.remove('is-selected')); e.preventDefault(); e.stopPropagation(); return; }
            const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            if (delta) {
                e.preventDefault(); e.stopPropagation();
                const room = getRoom(), sides = ['top','right','bottom','left']; let side = room[`${selectedOpening}Side`] || 'bottom', pos = Number(room[`${selectedOpening}Pos`] ?? .5);
                let count = side === 'top' || side === 'bottom' ? room.bedCols : room.bedRows; pos += delta / (2 * count);
                if (pos > 1 || pos < 0) { const forward = pos > 1; side = sides[(sides.indexOf(side) + (forward ? 1 : 3)) % 4]; pos = forward ? 0 : 1; }
                onOpening?.(selectedOpening, side, pos); host.querySelector(`[data-opening="${selectedOpening}"]`)?.focus({ preventScroll:true }); return;
            }
        }
        if (e.key !== 'F2' || !host.contains(document.activeElement) || getTool() !== 'select') return;
        const selection = getSelection();
        if (selection.size !== 1) return;
        const bed = (getRoom().beds || []).find(b => selection.has(b.id));
        const el = bed && [...host.querySelectorAll('.wd-ed-item.is-bed')].find(item => item.dataset.bedId === String(bed.id));
        if (el && onRename) { e.preventDefault(); rename(el, bed); }
    }
    function contextMenu(e) {
        const point = gridPoint(e.clientX, e.clientY);
        if (!point || !e.target.closest('.wd-ed-grid')) return;
        e.preventDefault();
        if (suppressContext) { suppressContext = false; return; }
        const el = e.target.closest('.wd-ed-item.is-bed');
        const bed = el && (getRoom().beds || []).find(b => String(b.id) === el.dataset.bedId);
        onContextMenu({ bedId: bed?.id ?? null, ...point, clientX: e.clientX, clientY: e.clientY });
    }
    function wheel(e) {
        if (!e.ctrlKey || !e.target.closest('.wd-ed-canvas')) return;
        e.preventDefault();
        if (e.deltaY) onZoom(e.deltaY < 0 ? .1 : -.1);
    }
    function dismissCellAdd(e) {
        host.querySelectorAll('.wd-ed-cell.is-add-visible').forEach(cell => {
            if (!cell.contains(e.target)) cell.classList.remove('is-add-visible');
        });
    }
    function touchMove(e) { if ((pinch || gesture?.touch && gesture.ready && !gesture.context) && e.cancelable) e.preventDefault(); }
    function pointerLeave(e) { if (gesture && (e.clientX < 0 || e.clientY < 0 || e.clientX >= innerWidth || e.clientY >= innerHeight)) stopScroll(); if (!gesture && e.pointerType !== 'touch') clearPreview(); }
    const listeners = [['pointerdown', pointerDown], ['pointermove', pointerMove], ['pointerleave', pointerLeave], ['pointerup', pointerUp], ['pointercancel', pointerUp], ['touchmove', touchMove, { passive: false }], ['click', click], ['keydown', keyDown], ['contextmenu', contextMenu], ['wheel', wheel, { passive: false }]];
    listeners.forEach(([name, listener, opts]) => host.addEventListener(name, listener, opts));
    document.addEventListener('pointerdown', dismissCellAdd);
    return { render, destroy() { if (destroyed) return; finish(); clearTimeout(landedTimer); destroyed = true; document.removeEventListener('pointerdown', dismissCellAdd); listeners.forEach(([name, listener, opts]) => host.removeEventListener(name, listener, opts)); } };
}
