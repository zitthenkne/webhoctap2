import { createRoomCanvas } from './ward-editor-canvas.js';
import { openBedPopover } from './ward-bed-popover.js';
import { EDITOR_ACTIONS, renderToolbar, renderZoomCluster } from './ward-editor-actions.js';
import { openCommandPalette } from './ward-command-palette.js';
import { renderBedTable } from './ward-bed-table.js';
import { STATUS_LABELS, STATUS_SHORT, BED_TEMPLATES, applyBedTemplate, cloneRoomLayout, mirrorRoom, rotateRoom, resizeRoomGrid, insertGridLine, removeGridLine, compactRoom, renumberBeds, rotateBed, cycleBedSize, createBedObj, setRoomDecorTile, duplicateBed, nextBedNumber } from '../medical-record/ward-logic.js';
import { moveBeds, deleteBeds, alignBeds, setBedsProp, findFreeCell, layoutIssues, createHistory, autoNameBeds } from '../medical-record/ward-layout-ops.js';
import { listBoards, getSyncState } from '../medical-record/ward-store.js';
import { setDoor, setWindow } from '../medical-record/ward-store.js';
import * as layoutOps from '../medical-record/ward-layout-ops.js';

const states = new Map();
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clone = value => JSON.parse(JSON.stringify(value));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sides = [['top', 'Trên'], ['right', 'Phải'], ['bottom', 'Dưới'], ['left', 'Trái']];
const dirs = [['up', 'Trên'], ['right', 'Phải'], ['down', 'Dưới'], ['left', 'Trái']];

export function mountRoomEditor(host, { getRoom, commit, onOpenBed, toast, bedHtml, decorHtml, rooms, onSwitchRoom, onAddRoom, onEditRoomInfo, hideNames = false }) {
    const id = getRoom().id;
    const boardId = listBoards().find(board => (board.rooms || []).some(room => String(room.id) === String(id)))?.id;
    let state = states.get(id);
    if (!state) {
        let zoom = null;
        try { const saved = localStorage.getItem('wd-ed-zoom'); if (window.innerWidth >= 720 && saved !== null && Number.isFinite(Number(saved)) && Number(saved) > 0) zoom = Number(saved); } catch (_) { /* storage unavailable */ }
        state = { history: createHistory(60), selection: new Set(), tool: 'select', zoom: zoom == null ? 1 : Math.max(.5, Math.min(2, zoom)), needsFit: zoom == null, rulers: true, fullscreen: false, inspector: false, modal: '', template: BED_TEMPLATES[0]?.key, count: (getRoom().beds || []).length, menu: null };
        states.set(id, state);
    }
    state.mode ||= 'beds'; state.view ||= 'map'; state.savedAt ||= null; state.historyItems ||= []; state.redoItems ||= [];
    if (state.userZoom == null) state.userZoom = !state.needsFit;
    let canvas = null, table = null, palette = null, destroyed = false, fitObserver = null, popover = null, popoverBedId = null, editGroup = null, snackTimer = null, saveTimer = null, saveVersion = 0, tourIndex = -1, tourLayer = null, tourFrame = 0, tourTimer = null;
    let modalOpener = null, modalOpenerSelector = '', renderedModal = '';
    const openModal = name => {
        if (!state.modal) {
            modalOpener = document.activeElement;
            const action = modalOpener?.dataset?.edAction || modalOpener?.dataset?.action;
            modalOpenerSelector = action ? `[data-ed-action="${action}"], [data-action="${action}"]` : '';
        }
        state.modal = name;
    };
    const lineChange = (axis, index, remove = false) => {
        const current = room(), row = axis === 'row', size = Number(row ? current.bedRows : current.bedCols), coord = row ? 'row' : 'col', span = row ? 'h' : 'w', label = row ? 'hàng' : 'cột';
        const next = remove ? removeGridLine(current, axis, index) : insertGridLine(current, axis, index);
        if (apply(next, remove ? 'Xoá dòng hoặc cột' : 'Chèn dòng hoặc cột')) return;
        let reason = 'Vị trí không hợp lệ.';
        if (remove && size <= (row ? 1 : 2)) reason = `Phòng cần ít nhất ${row ? '1 hàng' : '2 cột'}.`;
        else if (!remove && size >= 12) reason = `Tối đa 12 ${label}.`;
        else if ((current.beds || []).some(b => remove ? b[coord] <= index && b[coord] + (b[span] || 1) > index : b[coord] < index && b[coord] + (b[span] || 1) > index)) reason = remove ? `${row ? 'Hàng' : 'Cột'} này có giường.` : 'Vị trí chèn đi qua một giường.';
        toast(reason);
    };
    const tourSteps = [['dock', 'Công cụ: chọn, thêm giường, nội thất'], ['views', 'Chuyển Bản đồ / Bảng để nhập nhanh'], ['roompanel', 'Cài đặt phòng']];
    const removeTour = () => { tourLayer?.remove(); tourLayer = null; cancelAnimationFrame(tourFrame); tourFrame = 0; };
    const finishTour = () => { tourIndex = -1; clearTimeout(tourTimer); removeTour(); try { localStorage.setItem('wd-ed-tour-v1', '1'); } catch (_) {} };
    const blockedTour = () => !!(popover || state.modal || palette || document.querySelector('.wd-pop, .wd-modal-backdrop, .wd-drawer-backdrop, .wds-overlay, dialog[open]'));
    const positionTour = () => {
        tourFrame = 0;
        if (!tourLayer || tourIndex < 0) return;
        const target = host.querySelector(`[data-tour="${tourSteps[tourIndex][0]}"]`);
        if (!target || !target.getClientRects().length) { showTour(); return; }
        const rect = target.getBoundingClientRect(), ring = tourLayer.querySelector('.wd-ed-tour-ring'), bubble = tourLayer.querySelector('.wd-ed-tour-bubble');
        Object.assign(ring.style, { left: `${rect.left - 6}px`, top: `${rect.top - 6}px`, width: `${rect.width + 12}px`, height: `${rect.height + 12}px`, borderRadius: getComputedStyle(target).borderRadius });
        const dockRect = host.querySelector('.wd-tb-dock')?.getBoundingClientRect();
        const bottomLimit = dockRect && dockRect.top > 8 ? Math.min(window.innerHeight - 8, dockRect.top - 8) : window.innerHeight - 8;
        bubble.style.maxHeight = `${Math.max(80, bottomLimit - 8)}px`;
        const gap = 16, above = rect.top - bubble.offsetHeight - gap, below = rect.bottom + gap;
        const preferAbove = tourSteps[tourIndex][0] === 'dock';
        const useAbove = preferAbove ? (above >= 8 || below + bubble.offsetHeight > window.innerHeight - 8) : (below + bubble.offsetHeight > window.innerHeight - 8 && above >= 8);
        const left = Math.max(12, Math.min(window.innerWidth - bubble.offsetWidth - 12, rect.left + rect.width / 2 - bubble.offsetWidth / 2));
        bubble.style.left = `${left}px`;
        bubble.style.top = `${Math.max(8, Math.min(bottomLimit - bubble.offsetHeight, useAbove ? above : below))}px`;
        bubble.style.setProperty('--tour-arrow-x', `${Math.max(16, Math.min(bubble.offsetWidth - 16, rect.left + rect.width / 2 - left))}px`);
        bubble.dataset.side = useAbove ? 'above' : 'below';
    };
    const scheduleTour = () => { if (tourLayer && !tourFrame) tourFrame = requestAnimationFrame(positionTour); };
    const showTour = () => {
        removeTour();
        if (destroyed || tourIndex < 0) return;
        if (blockedTour()) { tourIndex = -1; return; }
        while (tourIndex >= 0 && tourIndex < tourSteps.length) {
            const [key, label] = tourSteps[tourIndex], target = host.querySelector(`[data-tour="${key}"]`);
            if (!target || !target.getClientRects().length) { tourIndex++; continue; }
            target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            const layer = document.createElement('div');
            layer.className = 'wd-ed-tour';
            layer.innerHTML = `<div class="wd-ed-tour-ring"></div><div class="wd-ed-tour-bubble" role="dialog" aria-label="Hướng dẫn"><small>${tourIndex + 1}/${tourSteps.length}</small><strong>${esc(label)}</strong><div><button type="button" data-tour-skip>Bỏ qua</button><button type="button" data-tour-next>Tiếp</button></div></div>`;
            layer.addEventListener('click', event => { if (event.target.closest('[data-tour-skip]')) finishTour(); else if (event.target.closest('[data-tour-next]')) { tourIndex++; showTour(); } });
            document.body.append(layer); tourLayer = layer;
            scheduleTour();
            return;
        }
        if (tourIndex >= 0) finishTour();
    };
    const save = (next, label) => {
        const version = ++saveVersion; state.saveStatus = 'saving'; clearTimeout(saveTimer); update();
        let result;
        try { result = commit(next, label); } catch (error) { state.saveStatus = ''; update(); throw error; }
        Promise.resolve(result).then(() => { if (destroyed || version !== saveVersion) return; state.saveStatus = 'saved'; update(); saveTimer = setTimeout(() => { state.saveStatus = ''; update(); }, 2000); }, () => { if (version === saveVersion) { state.saveStatus = ''; update(); } });
    };
    const room = () => getRoom();
    const selected = () => (room().beds || []).filter(b => state.selection.has(b.id));
    const announce = label => { state.savedAt = new Date(); state.announcement = label; };
    const apply = (next, label, group = null) => {
        const current = room();
        if (!next || same(next, current)) return false;
        if (!group || editGroup !== group) { state.history.push(clone(current)); state.historyItems.push({ label, time: Date.now() }); if (state.historyItems.length > 60) state.historyItems.shift(); state.redoItems = []; }
        editGroup = group;
        announce(label);
        state.snack = ''; clearTimeout(snackTimer);
        if (label.startsWith('Xoá') || ['Áp dụng mẫu bố cục', 'Lật ngang', 'Lật dọc', 'Xoay phòng', 'Đánh số lại', 'Sửa nội thất'].includes(label)) {
            state.snack = label; clearTimeout(snackTimer);
            snackTimer = setTimeout(() => { state.snack = ''; update(); }, 5000);
        }
        save(next, label);
        return true;
    };
    const update = () => { if (!destroyed && host.isConnected) render(); };
    const setSelection = ids => { state.selection = new Set(ids); update(); };
    const zoom = value => {
        state.userZoom = true;
        state.needsFit = false;
        fitObserver?.disconnect(); fitObserver = null;
        state.zoom = Math.max(.1, Math.min(2, Math.round(value * 100) / 100));
        try { localStorage.setItem('wd-ed-zoom', String(state.zoom)); } catch (_) { /* storage unavailable */ }
        update();
    };
    const deleteSelected = () => {
        const beds = selected();
        if (!beds.length) return;
        if (beds.some(b => b.occupied)) { state.confirmIds = beds.map(b => b.id); openModal('confirm-delete'); update(); return; }
        const next = deleteBeds(room(), beds.map(b => b.id));
        state.selection.clear();
        if (!apply(next, 'Xoá giường')) update();
    };
    const setProps = patch => {
        const result = setBedsProp(room(), [...state.selection], patch);
        if (result.skipped.length) toast(`Đã bỏ qua ${result.skipped.length} giường không phù hợp.`);
        if (!apply(result.room, 'Sửa giường')) update();
    };
    const cycle = () => {
        const beds = selected();
        if (!beds.length) return;
        // Different sizes must be validated separately against the updated layout.
        let next = room(), skipped = 0;
        for (const bed of beds) {
            const resized = cycleBedSize(bed, next.bedCols);
            const result = setBedsProp(next, [bed.id], { w: resized.w, h: resized.h, dir: resized.dir });
            next = result.room; skipped += result.skipped.length;
        }
        if (skipped) toast(`Đã bỏ qua ${skipped} giường không phù hợp.`);
        if (!apply(next, 'Đổi cỡ giường')) update();
    };
    const rotate = () => {
        let next = room(), skipped = 0;
        for (const bed of selected()) {
            const result = setBedsProp(next, [bed.id], { dir: rotateBed(bed).dir });
            next = result.room; skipped += result.skipped.length;
        }
        if (skipped) toast(`Đã bỏ qua ${skipped} giường không phù hợp.`);
        if (!apply(next, 'Xoay hướng giường')) update();
    };
    const duplicate = () => {
        if (!selected().length) return;
        let next = room();
        const ids = [];
        for (const bed of selected()) {
            const before = next.beds.length;
            next = duplicateBed(next, bed.id);
            if (next.beds.length > before) ids.push(next.beds[next.beds.length - 1].id);
        }
        if (!ids.length) { toast('Không còn chỗ để nhân bản giường.'); return; }
        state.selection = new Set(ids);
        if (!apply(next, 'Nhân bản giường')) update();
    };
    const place = (col, row) => {
        const current = room();
        if (col < 0 || row < 0 || col >= current.bedCols || row >= current.bedRows || (current.beds || []).some(b => col >= b.col && col < b.col + (b.w || 1) && row >= b.row && row < b.row + (b.h || 1)) || (current.decorTiles || []).some(t => t.col === col && t.row === row)) { toast('Ô này không còn trống.'); return; }
        const bed = createBedObj({ col, row, name: nextBedNumber(current) });
        state.selection = new Set([bed.id]);
        if (!apply({ ...current, beds: [...(current.beds || []), bed] }, 'Thêm giường')) update();
    };
    const closePopover = () => { const previous = popover; popover = null; popoverBedId = null; editGroup = null; previous?.close(); };
    const bedElement = id => [...host.querySelectorAll('.wd-ed-item.is-bed[data-bed-id]')].find(el => el.dataset.bedId === String(id));
    const patchBed = (bedId, patch, label = 'Sửa thông tin giường', group = null) => {
        let next = room();
        let bed = (next.beds || []).find(b => b.id === bedId);
        if (!bed) return false;
        const { col, row, dir, w, h, swapWith, ...info } = patch;
        if (swapWith != null) {
            next = layoutOps.swapBeds?.(next, bedId, swapWith);
            if (!next) { toast('Không thể đổi chỗ hai giường.'); return false; }
        }
        bed = next.beds.find(b => b.id === bedId);
        if (col != null || row != null) {
            next = layoutOps.moveBedTo?.(next, bedId, col ?? bed.col, row ?? bed.row);
            if (!next) { toast('Không thể chuyển giường đến vị trí này.'); return false; }
        }
        const geometry = Object.fromEntries(Object.entries({ dir, w, h }).filter(([, value]) => value !== undefined));
        if (Object.keys(geometry).length) {
            const result = setBedsProp(next, [bedId], geometry);
            if (result.skipped.length) { toast('Hướng hoặc kích thước giường không phù hợp.'); return false; }
            next = result.room;
        }
        if (Object.keys(info).length) next = { ...next, beds: next.beds.map(b => b.id === bedId ? { ...b, ...info } : b) };
        const changed = apply(next, label, group);
        update();
        return changed;
    };
    const renameBed = id => {
        const bed = (room().beds || []).find(b => b.id === id), el = bedElement(id);
        if (!bed || !el || el.querySelector('.wd-ed-rename')) return;
        const input = document.createElement('input');
        input.className = 'wd-ed-rename'; input.value = bed.name || ''; input.setAttribute('aria-label', 'Tên giường');
        el.append(input); input.focus(); input.select();
        let cancelled = false;
        input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') { cancelled = true; input.blur(); } else if (event.key === 'Enter') { event.preventDefault(); input.blur(); } });
        input.addEventListener('blur', () => { const name = input.value.trim(); input.remove(); if (!cancelled && name !== bed.name) patchBed(id, { name }, 'Đổi tên giường'); }, { once: true });
    };
    const quickEdit = (bedId, rect) => {
        const bed = (room().beds || []).find(b => b.id === bedId);
        if (!bed || !rect) return;
        closePopover();
        const latestBed = (room().beds || []).find(b => b.id === bedId);
        if (!latestBed) return;
        popoverBedId = bedId; editGroup = null;
        const navigate = delta => {
            const ordered = [...(room().beds || [])].sort((a, b) => a.row - b.row || a.col - b.col);
            const next = ordered[ordered.findIndex(item => item.id === bedId) + delta];
            if (!next) return;
            state.selection = new Set([next.id]); closePopover(); update();
            const element = [...host.querySelectorAll('[data-bed-id]')].find(el => el.dataset.bedId === String(next.id));
            if (element) quickEdit(next.id, element.getBoundingClientRect());
        };
        const anchor = { get isConnected() { return !!bedElement(bedId); }, getBoundingClientRect: () => bedElement(bedId)?.getBoundingClientRect() || rect };
        popover = openBedPopover({ anchor, bed: latestBed, roomName: room().name, beds: (room().beds || []).map(({ id, name }) => ({ id, name })), dims: { bedCols: room().bedCols, bedRows: room().bedRows },
            onChange: patch => patchBed(bedId, patch, 'Sửa thông tin giường', `popover:${bedId}`),
            onPrev: () => navigate(-1), onNext: () => navigate(1),
            onOpenFull: () => { closePopover(); onOpenBed(bedId); },
            onClose: () => { popover = null; popoverBedId = null; editGroup = null; update(); },
        });
        canvas?.render();
    };
    const quickEditSelected = () => {
        const bed = selected()[0];
        const element = [...host.querySelectorAll('[data-bed-id]')].find(el => el.dataset.bedId === String(bed?.id));
        if (bed && element) quickEdit(bed.id, element.getBoundingClientRect());
    };
    const changeCount = (target, mode = 'fill') => {
        if (layoutOps.resizeBedCount) {
            const before = (room().beds || []).length;
            const result = layoutOps.resizeBedCount(room(), target, { mode, template: room().layoutTemplate });
            const after = (result.room.beds || []).length;
            if (after !== before) toast(`Đã ${after > before ? 'thêm' : 'xoá'} ${Math.abs(after - before)} giường`);
            if (result.blocked) toast(`Giữ ${result.blocked} giường có bệnh nhân`);
            if (!apply(result.room, after < before ? 'Xoá giường' : 'Thêm giường')) update();
            return;
        }
        let next = room(), lastAdded = null;
        target = Math.max(0, Math.min(144, Math.floor(Number(target) || 0)));
        while ((next.beds || []).length < target) {
            let cell = findFreeCell(next);
            if (!cell) { next = insertGridLine(next, 'row', next.bedRows); cell = findFreeCell(next); }
            if (!cell) { toast('Không còn chỗ để thêm giường.'); break; }
            const bed = createBedObj({ ...cell, name: nextBedNumber(next) });
            next = { ...next, beds: [...(next.beds || []), bed] }; lastAdded = bed.id;
        }
        while ((next.beds || []).length > target) {
            const bed = [...next.beds].reverse().find(b => !b.occupied);
            if (!bed) { toast('Không còn giường trống để xoá.'); break; }
            next = deleteBeds(next, [bed.id]);
        }
        if (lastAdded) state.selection = new Set([lastAdded]);
        if (!apply(next, (next.beds || []).length < (room().beds || []).length ? 'Xoá giường' : 'Thêm giường')) update();
    };
    const btn = (action, icon, label, title = label, disabled = false, active = false) => `<button type="button" class="wd-ed-btn${active ? ' is-active' : ''}" data-action="${esc(action)}" title="${esc(title)}" aria-label="${esc(title)}"${disabled ? ' disabled' : ''}><i class="fa-solid ${esc(icon)}"></i><span class="wd-ed-label">${esc(label)}</span></button>`;
    const selectOptions = (items, value) => items.map(([key, label]) => `<option value="${esc(key)}"${String(value ?? '') === String(key) ? ' selected' : ''}>${esc(label)}</option>`).join('');
    const inspector = current => {
        const beds = selected();
        if (!state.inspector && beds.length >= 2) {
            const one = beds.length === 1 ? beds[0] : null;
            return `<h3>${one ? 'Giường' : `${beds.length} giường đã chọn`}</h3>${one ? `<label class="wd-ed-field">Tên<input data-field="bed-name" value="${esc(one.name)}"></label>` : ''}<div class="wd-ed-field">Hướng<div class="wd-ed-directions">${dirs.map(([key, label]) => btn(`dir:${key}`, `fa-arrow-${key}`, label, `Hướng ${label.toLowerCase()}`, false, beds.every(b => (b.dir || 'up') === key))).join('')}</div></div><label class="wd-ed-field">Cỡ<select data-field="size">${selectOptions([['', 'Chọn cỡ'], ['1x1', '1 × 1'], ['2x1', '2 × 1'], ['1x2', '1 × 2'], ['2x2', '2 × 2']], one ? `${one.w || 1}x${one.h || 1}` : '')}</select></label>${one ? btn('open', 'fa-file-medical', 'Mở hồ sơ') : ''}`;
        }
        const issues = layoutIssues(current);
        return `<div class="wd-ed-panel-handle"></div><header class="wd-ed-panel-head"><h3>Phòng</h3><button type="button" data-ed-action="inspector" aria-label="Đóng bảng Phòng">×</button></header><section><h4>Kích thước</h4><label class="wd-ed-field">Cột<input type="number" min="2" max="12" data-field="cols" value="${esc(current.bedCols)}"></label><label class="wd-ed-field">Hàng<input type="number" min="1" max="12" data-field="rows" value="${esc(current.bedRows)}"></label></section><section><h4>Cửa &amp; cửa sổ</h4><label class="wd-ed-field">Cửa<select data-field="doorSide">${selectOptions(sides, current.doorSide)}</select></label><label class="wd-ed-field">Cửa sổ<select data-field="windowSide">${selectOptions(sides, current.windowSide)}</select></label></section><section><h4>Lối đi</h4><label class="wd-ed-field">Sau hàng<select data-field="aisleAfterRow">${selectOptions([['', 'Không có'], ...Array.from({ length: current.bedRows }, (_, i) => [String(i), `Hàng ${i + 1}`])], current.aisleAfterRow)}</select></label></section><section><h4>Biến đổi</h4><div class="wd-ed-transforms">${btn('mirror-h', 'fa-arrows-left-right', 'Lật ngang')}${btn('mirror-v', 'fa-arrows-up-down', 'Lật dọc')}${btn('rotate-room', 'fa-rotate', 'Xoay 90°')}${btn('compact', 'fa-compress', 'Thu gọn')}${btn('renumber', 'fa-list-ol', 'Đánh số lại')}<details><summary><i class="fa-solid fa-align-left"></i> Căn giường ▾</summary><div>${['left', 'right', 'top', 'bottom'].map((side, i) => btn(`align-${side}`, ['fa-align-left', 'fa-align-right', 'fa-arrow-up-wide-short', 'fa-arrow-down-wide-short'][i], ['Căn trái', 'Căn phải', 'Căn trên', 'Căn dưới'][i], undefined, beds.length < 2)).join('')}</div></details></div></section><div class="wd-ed-issues"><h4>Lỗi bố cục (${issues.length})</h4>${issues.map((issue, i) => `<button type="button" data-issue="${i}">${esc(issue.msg)}</button>`).join('') || '<p>Không có lỗi.</p>'}</div>`;
    };
    const modal = current => {
        if (state.modal === 'copy-layout') {
            const targets = (listBoards().find(b => String(b.id) === String(boardId))?.rooms || []).filter(r => String(r.id) !== String(current.id));
            return `<div class="wd-ed-modal"><div class="wd-ed-modal-card" role="dialog" aria-modal="true" aria-label="Chép bố cục sang phòng"><h2>Chép bố cục sang phòng…</h2><label class="wd-ed-field">Phòng đích<select data-field="copy-target"><option value="">Chọn phòng</option>${targets.map(r => `<option value="${esc(r.id)}"${(r.beds || []).some(b => b.occupied) ? ' disabled' : ''}${String(state.copyTarget || '') === String(r.id) ? ' selected' : ''}>${esc(r.name)}${(r.beds || []).some(b => b.occupied) ? ' — Còn bệnh nhân' : ''}</option>`).join('')}</select></label>${btn('confirm-copy-layout', 'fa-check', 'Chép bố cục')}${btn('close-modal', 'fa-xmark', 'Hủy')}</div></div>`;
        }
        if (state.modal === 'confirm-delete' || state.modal === 'confirm-template') {
            const deleting = state.modal === 'confirm-delete';
            const next = deleting ? null : applyBedTemplate(clone(current), state.template, state.count);
            const kept = new Set((next?.beds || []).map(b => b.id));
            const affected = (current.beds || []).filter(b => b.occupied && (deleting ? state.confirmIds.includes(b.id) : !kept.has(b.id))).length;
            return `<div class="wd-ed-modal"><div class="wd-ed-modal-card" role="dialog" aria-modal="true" aria-label="${deleting ? 'Xóa giường' : 'Áp dụng mẫu'}"><h2>${deleting ? 'Xóa giường?' : 'Áp dụng mẫu?'}</h2><p>${affected} giường có bệnh nhân sẽ bị xóa.</p><p>Có thể hoàn tác (Ctrl+Z)</p>${btn('cancel-confirm', 'fa-xmark', 'Hủy')}${btn(deleting ? 'confirm-delete' : 'confirm-template', 'fa-check', deleting ? 'Xóa' : 'Áp dụng')}</div></div>`;
        }
        if (state.modal === 'help') return `<div class="wd-ed-modal"><div class="wd-ed-modal-card wd-ed-help" role="dialog" aria-modal="true" aria-label="Phím tắt"><h2>Phím tắt</h2><div class="wd-ed-help-grid">${[['Công cụ', [['V', 'Chọn'], ['B', 'Thêm giường'], ['E', 'Tẩy']]], ['Chỉnh giường', [['R / S', 'Xoay / đổi cỡ'], ['Ctrl+D', 'Nhân bản'], ['Ctrl+A', 'Chọn tất cả'], ['Delete', 'Xoá'], ['↑ ↓ ← →', 'Di chuyển'], ['Ctrl+Z / Y', 'Hoàn tác / làm lại']]], ['Xem', [['+ / −', 'Thu phóng'], ['0', 'Vừa khung'], ['F', 'Toàn màn hình'], ['Ctrl+K', 'Tìm lệnh'], ['Esc', 'Đóng / bỏ chọn']]]].map(([title, rows]) => `<section><h3>${title}</h3>${rows.map(([key, label]) => `<div><kbd>${esc(key)}</kbd><span>${esc(label)}</span></div>`).join('')}</section>`).join('')}</div>${btn('close-modal', 'fa-xmark', 'Đóng')}</div></div>`;
        if (state.modal === 'history') return `<div class="wd-ed-modal"><div class="wd-ed-modal-card wd-ed-history" role="dialog" aria-modal="true" aria-label="Lịch sử thao tác"><h2>Lịch sử thao tác</h2><p>Chọn thao tác để hoàn tác tới trước thao tác đó.</p>${state.historyItems.slice(-15).map((item, i, list) => `<button type="button" data-history-undo="${list.length - i}"><span>${esc(item.label)}</span><time>${esc(new Date(item.time).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }))}</time></button>`).reverse().join('') || '<p>Chưa có thao tác.</p>'}${btn('close-modal', 'fa-xmark', 'Đóng')}</div></div>`;
        if (state.modal !== 'templates') return '';
        const cards = BED_TEMPLATES.map(t => {
            const preview = applyBedTemplate(clone(current), t.key, state.count);
            const cols = Number(preview.bedCols) || 2, rows = Number(preview.bedRows) || 1;
            return `<button type="button" class="wd-ed-tpl${state.template === t.key ? ' is-active' : ''}" data-template="${esc(t.key)}"><span class="wd-ed-tpl-frame"><span class="wd-ed-tpl-mini" style="--cols:${cols};--rows:${rows};--mini:${Math.min(16, Math.floor(130 / cols), Math.floor(62 / rows))}px">${preview.aisleAfterRow != null && Number.isInteger(Number(preview.aisleAfterRow)) && Number(preview.aisleAfterRow) >= 0 && Number(preview.aisleAfterRow) + 1 < rows ? `<span class="wd-ed-tpl-aisle" style="top:calc(${Number(preview.aisleAfterRow) + 1} * var(--mini) - 1px)"></span>` : ''}${(preview.decorTiles || []).map(tile => `<i class="is-decor" style="grid-column:${Number(tile.col) + 1};grid-row:${Number(tile.row) + 1}"></i>`).join('')}${(preview.beds || []).map(b => `<i data-dir="${esc(b.dir || 'up')}" style="grid-column:${Number(b.col) + 1} / span ${Number(b.w) || 1};grid-row:${Number(b.row) + 1} / span ${Number(b.h) || 1}"></i>`).join('')}</span></span><strong>${esc(t.label)}</strong><small>${esc(t.hint)}</small></button>`;
        }).join('');
        return `<div class="wd-ed-modal"><div class="wd-ed-modal-card" role="dialog" aria-modal="true" aria-label="Mẫu bố cục"><h2>Mẫu bố cục</h2><label class="wd-ed-field">Số giường<input type="number" min="0" max="48" data-field="template-count" value="${esc(state.count)}"></label><div class="wd-ed-templates">${cards}</div>${btn('apply-template', 'fa-check', 'Áp dụng')}${btn('close-modal', 'fa-xmark', 'Đóng')}</div></div>`;
    };
    const menu = () => {
        if (!state.menu) return '';
        const m = state.menu;
        const items = m.axis ? [[`${m.axis}-before`, `Chèn ${m.axis === 'row' ? 'hàng' : 'cột'} trước`], [`${m.axis}-after`, `Chèn ${m.axis === 'row' ? 'hàng' : 'cột'} sau`], [`${m.axis}-delete`, `Xoá ${m.axis === 'row' ? 'hàng' : 'cột'} này`]] : m.bedId != null ? [['rotate', 'Xoay'], ['duplicate', 'Nhân bản'], ['menu-rename', 'Đổi số'], ['delete', 'Xóa']] : [['menu-add', 'Thêm giường tại đây'], ['row-before', 'Chèn hàng trên'], ['row-after', 'Chèn hàng dưới'], ['col-before', 'Chèn cột trái'], ['col-after', 'Chèn cột phải'], ['row-delete', 'Xoá hàng này'], ['col-delete', 'Xoá cột này']];
        return `<div class="wd-ed-menu" style="left:${Number(m.clientX) || 0}px;top:${Number(m.clientY) || 0}px">${items.map(([action, label]) => `<button type="button" data-action="${action}">${esc(label)}</button>`).join('')}</div>`;
    };
    function render() {
        if (destroyed) return;
        const oldDialog = host.querySelector('.wd-ed-modal-card');
        const oldFocusables = oldDialog ? [...oldDialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')] : [];
        const focusIndex = oldFocusables.indexOf(document.activeElement);
        const current = room(), beds = current.beds || [];
        const valid = new Set(beds.map(b => b.id));
        state.selection = new Set([...state.selection].filter(id => valid.has(id)));
        const n = state.selection.size, issues = layoutIssues(current);
        const shell = document.createElement('div');
        const groups = [['male', 'Nam', b => b.occupied && b.gender === 'male'], ['female', 'Nữ', b => b.occupied && b.gender === 'female'], ['empty', 'Trống', b => !b.occupied], ['critical', STATUS_SHORT.critical, b => b.occupied && b.status === 'critical']];
        const legend = groups.map(([key, label, matches]) => `<button type="button" class="wd-ed-legend-chip is-${key}" data-legend="${key}">${label} ${beds.filter(matches).length}</button>`).join('');
        const toolbar = renderToolbar({ tool: state.tool, canUndo: state.history.canUndo(), canRedo: state.history.canRedo(), bedCount: beds.length, view: state.view, roomPanel: state.inspector, zoom: state.zoom });
        const showInspector = state.inspector || n >= 2;
        const statusKey = Object.entries(STATUS_LABELS).map(([key, label]) => `<span class="wd-key is-${esc(key)}"><i></i>${esc(label)}</span>`).join('');
        shell.innerHTML = `<div class="wd-editor${state.fullscreen ? ' is-fullscreen' : ''}"><div class="wd-ed-toolbar-slot">${toolbar.top}</div><div class="wd-ed-body${showInspector ? ' has-inspector' : ''}"><div class="wd-ed-workspace"><div class="wd-ed-heading" ${state.view === 'table' ? 'hidden' : ''}><div class="wd-ed-mode-label"><i class="fa-solid fa-pen-ruler" aria-hidden="true"></i> Đang sắp xếp</div><div class="wd-ed-status-key" aria-label="Chú giải tình trạng"><span>Tình trạng:</span>${statusKey}</div></div><div data-canvas${state.rulers ? '' : ' class="wd-ed-no-rulers"'} ${state.view === 'table' ? 'hidden' : ''}></div><div data-table ${state.view === 'map' ? 'hidden' : ''}></div><div class="wd-ed-dock-slot" ${state.view === 'table' ? 'hidden' : ''}>${toolbar.dock}</div></div><aside class="wd-ed-inspector${state.inspector ? ' wd-ed-roompanel' : ''} is-open"${showInspector ? '' : ' hidden'}>${inspector(current)}</aside></div><div class="wd-ed-status" ${state.view === 'table' ? 'hidden' : ''}><div class="wd-ed-legend">${legend}</div><span>Đang chọn ${n} · ${issues.length} lỗi bố cục</span><div data-zoom ${state.view === 'table' ? 'hidden' : ''}>${renderZoomCluster(state.zoom)}</div></div><div class="wd-ed-live" aria-live="polite">${esc(state.announcement || '')}</div>${state.snack ? `<div class="wd-ed-snack"><span>${esc(state.snack)}</span><button type="button" data-ed-action="undo">Hoàn tác</button></div>` : ''}${menu()}${modal(current)}</div>`;
        const fresh = shell.firstElementChild, existing = host.querySelector(':scope > .wd-editor');
        fresh.querySelectorAll('.wd-tb-top button, .wd-tb-top summary').forEach(control => { const label = control.getAttribute('aria-label') || control.textContent.trim(); if (label) { control.setAttribute('aria-label', label); control.title ||= label; } });
        const zoomCluster = fresh.querySelector('.wd-ed-status [data-zoom]');
        zoomCluster.remove();
        fresh.querySelector('.wd-tb-dock')?.setAttribute('data-scroll', 'intentional');
        fresh.querySelector('.wd-ed-workspace').insertBefore(fresh.querySelector('.wd-ed-status'), fresh.querySelector('.wd-ed-dock-slot'));
        if (!existing) host.replaceChildren(fresh);
        else {
            existing.className = fresh.className;
            existing.querySelector('.wd-ed-body').className = fresh.querySelector('.wd-ed-body').className;
            for (const selector of ['.wd-ed-toolbar-slot', '.wd-ed-dock-slot', '.wd-ed-inspector', '.wd-ed-status']) existing.querySelector(selector).replaceWith(fresh.querySelector(selector));
            existing.querySelector('.wd-ed-workspace > [data-zoom]')?.replaceWith(fresh.querySelector('.wd-ed-workspace > [data-zoom]'));
            existing.querySelector('[data-canvas]').className = state.rulers ? '' : 'wd-ed-no-rulers';
            existing.querySelector('[data-canvas]').hidden = state.view === 'table';
            existing.querySelector('.wd-ed-heading').hidden = state.view === 'table';
            existing.querySelector('[data-table]').hidden = state.view !== 'table';
            existing.querySelector('.wd-ed-live').textContent = state.announcement || '';
            existing.querySelectorAll(':scope > .wd-ed-menu, :scope > .wd-ed-modal, :scope > .wd-ed-snack').forEach(el => el.remove());
            fresh.querySelectorAll(':scope > .wd-ed-menu, :scope > .wd-ed-modal, :scope > .wd-ed-snack').forEach(el => existing.appendChild(el));
        }
        if (!canvas) canvas = createRoomCanvas(host.querySelector('[data-canvas]'), {
            hideNames,
            getRoom, getSelection: () => state.selection, setSelection, getTool: () => state.tool, getZoom: () => state.zoom, getHudHidden: () => !!popover, onZoom: delta => zoom(state.zoom + delta), bedHtml: (bed, selected) => bedHtml((typeof hideNames === 'function' ? hideNames() : hideNames) ? { ...bed, patientName: maskName(bed.patientName) } : bed, selected), decorHtml,
            onMoveBeds: (ids, dc, dr) => apply(moveBeds(room(), ids, dc, dr), 'Di chuyển giường'),
            onOpening: (kind, side, pos) => apply((kind === 'door' ? setDoor : setWindow)(room(), side, pos), kind === 'door' ? 'Di chuyển cửa' : 'Di chuyển cửa sổ'),
            onSwapBeds: (a, b) => patchBed(a, { swapWith: b }, 'Đổi chỗ giường'),
            onMoveTo: (id, col, row) => patchBed(id, { col, row }, 'Di chuyển giường'),
            onTileAction: (id, action) => {
                const bed = (room().beds || []).find(b => b.id === id);
                if (!bed) return;
                if (action === 'rename') { renameBed(id); return; }
                if (action === 'cycle-gender') patchBed(id, { occupied: true, gender: ({ male: 'female', female: '', '': 'male' })[bed.gender || ''] }, 'Sửa thông tin giường');
                if (action === 'cycle-status') patchBed(id, { status: ({ stable: 'watch', watch: 'critical', critical: 'discharge', discharge: 'stable' })[bed.status] || 'stable' }, 'Sửa thông tin giường');
            },
            onPaintCell: (col, row) => { const kind = state.tool === 'erase' ? 'erase' : state.tool.startsWith('decor:') ? state.tool.slice(6) : null; if (kind) apply(setRoomDecorTile(room(), col, row, kind), 'Sửa nội thất'); },
            onPlaceBed: place, onBedActivate: onOpenBed,
            onBedAction: (bedId, name) => {
                if (!(room().beds || []).some(b => b.id === bedId)) return;
                state.selection = new Set([bedId]);
                const moves = { 'nudge-up': [0, -1], 'nudge-right': [1, 0], 'nudge-down': [0, 1], 'nudge-left': [-1, 0] };
                if (moves[name]) {
                    const [dc, dr] = moves[name];
                    if (!apply(moveBeds(room(), [bedId], dc, dr), 'Di chuyển giường')) { toast('Không còn chỗ trống phía đó'); update(); }
                } else if (name === 'edit') quickEditSelected();
                else if (['rotate', 'size', 'duplicate', 'delete'].includes(name)) runAction(name);
            },
            onQuickEdit: quickEdit,
            onRename: (bedId, name) => patchBed(bedId, { name }, 'Đổi tên giường'),
            onAddLine: axis => { const current = room(); lineChange(axis, axis === 'row' ? current.bedRows : current.bedCols); },
            onContextMenu: data => { if (data.bedId != null) state.selection = new Set([data.bedId]); state.menu = data; update(); },
            onInsertLine: (axis, index) => lineChange(axis, index),
            onRemoveLine: (axis, index) => lineChange(axis, index, true),
        });
        if (state.view === 'table' && !table) table = renderBedTable(host.querySelector('[data-table]'), {
            hideNames,
            room: current, hideNames,
            onPatch: (bedId, patch) => patchBed(bedId, patch, 'Sửa thông tin giường', `table:${bedId}`),
            onSelect: bedId => { state.view = 'map'; state.selection = new Set([bedId]); editGroup = null; update(); },
            onAddBed: () => runAction('bed-add'),
        });
        table?.update(current);
        if (state.view === 'map') canvas.render();
        const workspace = host.querySelector('.wd-ed-workspace');
        workspace.querySelector('.wd-ed-empty')?.remove();
        if (!beds.length && state.view === 'map' && state.tool !== 'bed') {
            const empty = document.createElement('div'); empty.className = 'wd-ed-empty';
            empty.innerHTML = `<i class="fa-solid fa-bed" aria-hidden="true"></i><strong>Phòng chưa có giường</strong><div>${BED_TEMPLATES.slice(0, 3).map(t => `<button type="button" data-quick-template="${esc(t.key)}" data-count="6"><span class="wd-ed-empty-mini" aria-hidden="true"><i></i><i></i><i></i><i></i></span>${esc(t.label)}</button>`).join('')}<button type="button" data-ed-action="tool-bed">Tự vẽ</button></div>`;
            workspace.append(empty);
        }
        const saveEl = host.querySelector('.wd-ed-save');
        const sync = boardId == null ? null : getSyncState(boardId);
        if (saveEl) { const labels = { saving: 'Đang đồng bộ…', synced: '✓ Đã đồng bộ', local: '✓ Đã lưu trên máy', error: 'Lỗi đồng bộ' }; saveEl.textContent = labels[sync?.state] || (state.saveStatus === 'saving' ? 'Đang lưu…' : '✓ Đã lưu trên máy'); saveEl.title = saveEl.textContent.replace(/^✓\s*/, ''); }
        const dock = host.querySelector('.wd-tb-dock');
        host.querySelector('.wd-editor').style.setProperty('--wd-dock-height', `${dock && !dock.closest('[hidden]') ? dock.getBoundingClientRect().height : 0}px`);
        measureFloating();
        if (tourIndex >= 0) requestAnimationFrame(showTour);
        if (popover) { const bed = beds.find(b => b.id === popoverBedId); if (bed) popover.update(bed); else closePopover(); }
        const popup = host.querySelector('.wd-ed-menu');
        if (popup) { const rect = popup.getBoundingClientRect(); popup.style.left = `${Math.max(0, Math.min(rect.left, window.innerWidth - rect.width))}px`; popup.style.top = `${Math.max(0, Math.min(rect.top, window.innerHeight - rect.height))}px`; }
        if (state.modal) {
            const dialog = host.querySelector('.wd-ed-modal-card');
            const controls = dialog?.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])');
            if (controls?.length) controls[renderedModal === state.modal && focusIndex >= 0 ? Math.min(focusIndex, controls.length - 1) : 0].focus({ preventScroll: true });
        } else if (renderedModal) {
            const target = modalOpener?.isConnected ? modalOpener : modalOpenerSelector && host.querySelector(modalOpenerSelector);
            target?.focus({ preventScroll: true }); modalOpener = null; modalOpenerSelector = '';
        }
        renderedModal = state.modal;
    }
    const fit = (automatic = false) => requestAnimationFrame(() => requestAnimationFrame(() => {
        if (destroyed) return;
        if (automatic && !state.needsFit) return;
        const area = host.querySelector('[data-canvas]');
        const canvasArea = area?.querySelector('.wd-ed-canvas');
        if (!canvasArea || !canvasArea.clientWidth) return;
        const stage = canvasArea.querySelector('.wd-ed-stage'), grid = canvasArea.querySelector('.wd-ed-grid');
        const stageStyle = getComputedStyle(stage), gridStyle = getComputedStyle(grid), canvasStyle = getComputedStyle(canvasArea);
        const px = value => parseFloat(value) || 0;
        const colBar = canvasArea.querySelector('.wd-ed-edge-add.is-col');
        const horizontal = px(stageStyle.paddingLeft) + px(stageStyle.paddingRight) + px(canvasStyle.paddingLeft) + px(canvasStyle.paddingRight) + px(gridStyle.borderLeftWidth) + px(gridStyle.borderRightWidth) + px(gridStyle.paddingLeft) + px(gridStyle.paddingRight) + (Math.max(1, room().bedCols) - 1) * 8 + (state.rulers ? px(stageStyle.gridTemplateColumns.split(' ')[0]) : 0) + 2;
        const width = canvasArea.clientWidth - horizontal;
        const target = Math.max(8.8, Math.min(176, width / room().bedCols));
        const scale = target / 88;
        const minZoom = .1;
        const value = Math.max(minZoom, Math.min(2, Math.floor(scale * 100) / 100));
        if (automatic) { state.needsFit = false; fitObserver?.disconnect(); fitObserver = null; state.zoom = value; update(); }
        else zoom(value);
    }));
    const disabledAction = name => {
        const n = state.selection.size;
        if (name === 'undo') return !state.history.canUndo();
        if (name === 'redo') return !state.history.canRedo();
        if (['duplicate', 'delete', 'rotate', 'size'].includes(name)) return !n;
        if (name.startsWith('align-')) return n < 2;
        if (name === 'bed-remove') return !(room().beds || []).some(b => !b.occupied);
        if (name === 'bed-add') return (room().beds || []).length >= 144;
        if (name === 'tool-bed') return !findFreeCell(room());
        if (name === 'zoom-in') return state.zoom >= 2;
        if (name === 'zoom-out') return state.zoom <= .5;
        return false;
    };
    const runAction = name => {
        const m = state.menu;
        state.menu = null;
        if (name.startsWith('mode:')) { state.mode = name.slice(5); if (state.mode === 'decor') state.tool = 'decor:aisle'; else if (state.mode === 'beds') state.tool = 'select'; update(); return; }
        if (EDITOR_ACTIONS.some(item => item.id === name) && disabledAction(name)) return;
        if (name.startsWith('tool-')) { state.tool = name.slice(5); state.mode = state.tool === 'erase' || state.tool.startsWith('decor:') ? 'decor' : 'beds'; update(); return; }
        if (name.startsWith('dir:')) { setProps({ dir: name.slice(4) }); return; }
        if (name.startsWith('align-')) { if (!apply(alignBeds(room(), [...state.selection], name.slice(6)), 'Căn giường')) update(); return; }
        switch (name) {
        case 'count-plus': case 'bed-add': changeCount((room().beds || []).length + 1); return;
        case 'count-minus': case 'bed-remove': changeCount((room().beds || []).length - 1); return;
        case 'bed-count-apply': { const range = host.querySelector('[data-ed-count-range]'); if (range) changeCount(range.value, host.querySelector('[data-ed-count-mode]:checked')?.value || 'fill'); return; }
        case 'quick-edit': quickEditSelected(); return;
        case 'add-room': onAddRoom?.(); return;
        case 'edit-room-info': onEditRoomInfo?.(); return;
        case 'undo': case 'redo': {
            if (name === 'undo' && state.copyUndo) { const previous = state.copyUndo; state.copyUndo = null; state.snack = ''; clearTimeout(snackTimer); save(previous, 'Hoàn tác chép bố cục'); break; }
            closePopover();
            const snap = state.history[name](clone(room()));
            editGroup = null; state.snack = ''; clearTimeout(snackTimer);
            if (snap) { const label = name === 'undo' ? 'Hoàn tác' : 'Làm lại'; const item = name === 'undo' ? state.historyItems.pop() : state.redoItems.pop(); if (item) (name === 'undo' ? state.redoItems : state.historyItems).push(item); announce(label); save(snap, label); }
            break;
        }
        case 'duplicate': duplicate(); break;
        case 'delete': deleteSelected(); break;
        case 'rotate': rotate(); break;
        case 'size': cycle(); break;
        case 'open': if (selected()[0]) onOpenBed(selected()[0].id); break;
        case 'menu-open': if (m?.bedId != null) onOpenBed(m.bedId); break;
        case 'menu-rename': if (m?.bedId != null) { update(); renameBed(m.bedId); } return;
        case 'menu-rename': update(); if (m?.bedId != null) renameBed(m.bedId); return;
        case 'menu-add': if (m) place(m.col, m.row); break;
        case 'row-before': case 'row-after': case 'col-before': case 'col-after': {
            if (!m) break;
            const axis = name.startsWith('row') ? 'row' : 'col';
            const index = (m.axis ? m.index : axis === 'row' ? m.row : m.col) + (name.endsWith('after') ? 1 : 0);
            lineChange(axis, index);
            break;
        }
        case 'row-delete': case 'col-delete': {
            if (!m) break;
            const axis = name.startsWith('row') ? 'row' : 'col';
            const index = m.axis ? m.index : axis === 'row' ? m.row : m.col;
            lineChange(axis, index, true);
            break;
        }
        case 'mirror-h': apply(mirrorRoom(room(), 'h'), 'Lật ngang'); break;
        case 'mirror-v': apply(mirrorRoom(room(), 'v'), 'Lật dọc'); break;
        case 'rotate-room': apply(rotateRoom(room()), 'Xoay phòng'); break;
        case 'compact': apply(compactRoom(room()), 'Thu gọn'); break;
        case 'renumber': apply(renumberBeds(room(), { prefix: 'G', start: 1, order: 'row' }), 'Đánh số lại'); break;
        case 'auto-name': apply(autoNameBeds(room()), 'Đặt tên tự động'); break;
        case 'view-table': closePopover(); editGroup = null; state.view = 'table'; break;
        case 'view-map': editGroup = null; state.view = 'map'; break;
        case 'palette':
            if (palette) { palette.close(); palette = null; return; }
            palette = openCommandPalette({ actions: EDITOR_ACTIONS.map(item => ({ ...item, disabled: item.id === 'palette' || disabledAction(item.id) })), onRun: runAction, onClose: () => { palette = null; } });
            return;
        case 'templates': state.count = (room().beds || []).length; openModal('templates'); break;
        case 'copy-layout': state.copyTarget = ''; openModal('copy-layout'); break;
        case 'confirm-copy-layout': {
            const board = listBoards().find(b => String(b.id) === String(boardId));
            const target = board?.rooms?.find(r => String(r.id) === String(state.copyTarget) && String(r.id) !== String(room().id));
            if (!target || (target.beds || []).some(b => b.occupied)) { toast('Hãy chọn phòng không có bệnh nhân.'); break; }
            state.copyUndo = clone(target); state.modal = ''; save(cloneRoomLayout(room(), target), 'Chép bố cục');
            state.snack = 'Đã chép bố cục'; clearTimeout(snackTimer); snackTimer = setTimeout(() => { state.snack = ''; state.copyUndo = null; update(); }, 5000); break;
        }
        case 'apply-template': {
            const current = room();
            const next = { ...applyBedTemplate(clone(current), state.template, state.count), layoutTemplate: state.template };
            const kept = new Set((next.beds || []).map(b => b.id));
            if ((current.beds || []).some(b => b.occupied && !kept.has(b.id))) { openModal('confirm-template'); break; }
            state.modal = ''; state.selection.clear();
            apply(next, 'Áp dụng mẫu bố cục'); break;
        }
        case 'cancel-confirm': state.modal = state.modal === 'confirm-template' ? 'templates' : ''; break;
        case 'confirm-delete': { const next = deleteBeds(room(), state.confirmIds); state.modal = ''; state.selection.clear(); apply(next, 'Xoá giường'); break; }
        case 'confirm-template': { const next = { ...applyBedTemplate(clone(room()), state.template, state.count), layoutTemplate: state.template }; state.modal = ''; state.selection.clear(); apply(next, 'Áp dụng mẫu bố cục'); break; }
        case 'close-modal': state.modal = ''; break;
        case 'help': openModal('help'); break;
        case 'history': openModal('history'); break;
        case 'tour': if (!blockedTour()) { state.view = 'map'; tourIndex = 0; } break;
        case 'zoom-out': zoom(state.zoom - .1); return;
        case 'zoom-in': zoom(state.zoom + .1); return;
        case 'fit': fit(); return;
        case 'rulers': state.rulers = !state.rulers; break;
        case 'fullscreen': state.fullscreen = !state.fullscreen; break;
        case 'inspector': state.inspector = !state.inspector; break;
        default: break;
        }
        update();
    };
    const canvasPointer = event => { if (tourIndex >= 0 && event.target.closest('[data-canvas]')) finishTour(); };
    const click = event => {
        if (event.target.closest('[data-tour-skip]')) { finishTour(); return; }
        if (event.target.closest('[data-tour-next]')) { tourIndex++; showTour(); return; }
        const historyEntry = event.target.closest('[data-history-undo]');
        if (historyEntry) {
            closePopover(); let snapshot = clone(room()), count = Number(historyEntry.dataset.historyUndo), changed = false;
            while (count-- > 0) { const previous = state.history.undo(snapshot); if (!previous) break; snapshot = previous; const item = state.historyItems.pop(); if (item) state.redoItems.push(item); changed = true; }
            state.modal = ''; editGroup = null;
            if (changed) { announce('Hoàn tác'); save(snapshot, 'Hoàn tác'); } update(); return;
        }
        const quick = event.target.closest('[data-quick-template]');
        if (quick && !(room().beds || []).length) { const key = quick.dataset.quickTemplate; const next = { ...applyBedTemplate(clone(room()), key, Number(quick.dataset.count)), layoutTemplate: key }; apply(next, 'Áp dụng mẫu bố cục'); update(); return; }
        const step = event.target.closest('[data-count-step]');
        if (step && host.contains(step)) { const range = host.querySelector('[data-ed-count-range]'); range.value = Math.max(0, Math.min(144, Number(range.value) + Number(step.dataset.countStep))); range.dispatchEvent(new Event('input', { bubbles: true })); return; }
        const tab = event.target.closest('[data-room-id]');
        if (tab && host.contains(tab)) { const target = (rooms?.() || []).find(r => String(r.id) === tab.dataset.roomId); if (target) onSwitchRoom?.(target.id); return; }
        const template = event.target.closest('[data-template]');
        if (template && host.contains(template)) { state.template = template.dataset.template; update(); return; }
        const issue = event.target.closest('[data-issue]');
        if (issue && host.contains(issue)) { setSelection(layoutIssues(room())[Number(issue.dataset.issue)]?.ids || []); return; }
        const legend = event.target.closest('[data-legend]');
        if (legend && host.contains(legend)) {
            const key = legend.dataset.legend;
            const beds = (room().beds || []).filter(b => key === 'empty' ? !b.occupied : key === 'critical' ? b.occupied && b.status === 'critical' : b.occupied && b.gender === key);
            state.view = 'map'; setSelection(beds.map(b => b.id)); return;
        }
        const mode = event.target.closest('[data-ed-mode]');
        if (mode && host.contains(mode)) { runAction(`mode:${mode.dataset.edMode}`); return; }
        const command = event.target.closest('[data-ed-action]');
        if (command && host.contains(command) && !command.disabled) { runAction(command.dataset.edAction); return; }
        const button = event.target.closest('[data-action]');
        if (button && host.contains(button) && !button.disabled) runAction(button.dataset.action);
    };
    const change = event => {
        const field = event.target.dataset.field;
        if (!field) return;
        const value = event.target.value, current = room();
        if (field === 'copy-target') { state.copyTarget = value; return; }
        if (field === 'bed-count') { changeCount(value); return; }
        if (field === 'template-count') { state.count = Math.max(0, Math.min(48, Math.floor(Number(value) || 0))); update(); return; }
        if (field === 'bed-name') {
            const bed = selected()[0];
            if (bed) apply({ ...current, beds: current.beds.map(b => b.id === bed.id ? { ...b, name: value } : b) }, 'Đổi tên giường');
        } else if (field === 'size' && value) {
            const [w, h] = value.split('x').map(Number); setProps({ w, h }); return;
        } else if (field === 'cols' || field === 'rows') {
            const cols = field === 'cols' ? Math.max(2, Math.min(12, Math.floor(Number(value) || 2))) : current.bedCols;
            const rows = field === 'rows' ? Math.max(1, Math.min(12, Math.floor(Number(value) || 1))) : current.bedRows;
            const result = resizeRoomGrid(current, cols, rows);
            if (result.dropped.length) toast(`Không thể đổi kích thước: ${result.dropped.join(', ')} sẽ nằm ngoài lưới.`);
            else apply(result.room, 'Đổi kích thước lưới');
        } else if (field === 'doorSide' || field === 'windowSide' || field === 'aisleAfterRow') {
            apply({ ...current, [field]: field === 'aisleAfterRow' ? (value === '' ? null : Number(value)) : value }, 'Sửa phòng');
        }
        update();
    };
    const outside = event => { if ((event.pointerType !== 'mouse' || event.button === 0) && state.menu && !event.target.closest('.wd-ed-menu')) { state.menu = null; host.querySelector('.wd-ed-menu')?.remove(); } };
    const input = event => {
        if (event.target.matches('[data-ed-count-range]')) {
            const output = event.target.closest('.wd-tb-count')?.querySelector('[data-ed-count-out]');
            if (output) output.value = event.target.value;
            const value = event.target.closest('.wd-tb-count')?.querySelector('[data-ed-count-value]');
            if (value) value.textContent = event.target.value;
        }
    };
    const keydown = event => {
        if (destroyed || !host.isConnected || !host.getClientRects().length) return;
        const key = event.key.toLowerCase(), ctrl = event.ctrlKey || event.metaKey;
        if (state.modal) {
            if (key === 'escape') { state.modal = state.modal === 'confirm-template' ? 'templates' : ''; update(); event.preventDefault(); event.stopPropagation(); return; }
            if (key === 'tab') {
                const dialog = host.querySelector('.wd-ed-modal-card');
                const controls = [...(dialog?.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])') || [])];
                const index = controls.indexOf(document.activeElement);
                if (controls.length && (index < 0 || (event.shiftKey ? index === 0 : index === controls.length - 1))) { event.preventDefault(); controls[event.shiftKey ? controls.length - 1 : 0].focus(); }
            }
            return;
        }
        if (ctrl && (key === 'k' || event.code === 'KeyK')) { event.preventDefault(); event.stopPropagation(); runAction('palette'); return; }
        if (key === 'escape') {
            if (palette) { palette.close(); palette = null; event.preventDefault(); event.stopPropagation(); return; }
            if (popover) { closePopover(); update(); event.preventDefault(); event.stopPropagation(); return; }
            if (state.modal) { state.modal = ''; update(); event.preventDefault(); event.stopPropagation(); return; }
            if (state.menu) { state.menu = null; update(); event.preventDefault(); event.stopPropagation(); return; }
            const openDetails = host.querySelectorAll('details[open]');
            if (openDetails.length) { openDetails[openDetails.length - 1].open = false; event.preventDefault(); event.stopPropagation(); return; }
            if (state.inspector) { state.inspector = false; update(); event.preventDefault(); event.stopPropagation(); return; }
        }
        if (event.target.closest?.('input,select,textarea,[contenteditable="true"]')) return;
        if (key === 'escape') { if (state.modal) state.modal = ''; else if (state.menu) state.menu = null; else state.selection.clear(); update(); event.preventDefault(); return; }
        if (state.modal) return;
        if (ctrl && key === 'a') { setSelection((room().beds || []).map(b => b.id)); event.preventDefault(); return; }
        if (ctrl && key === 'z') { runAction(event.shiftKey ? 'redo' : 'undo'); event.preventDefault(); return; }
        if (ctrl && key === 'y') { runAction('redo'); event.preventDefault(); return; }
        if (ctrl && key === 'd') { runAction('duplicate'); event.preventDefault(); return; }
        if (ctrl || event.altKey || event.metaKey) return;
        if (key === 'enter' && state.selection.size === 1) { quickEditSelected(); event.preventDefault(); return; }
        const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
        if (arrows[key] && state.selection.size) { const [dc, dr] = arrows[key]; apply(moveBeds(room(), [...state.selection], dc, dr), 'Di chuyển giường'); event.preventDefault(); return; }
        const commands = { v: 'tool-select', b: 'tool-bed', e: 'tool-erase', r: 'rotate', s: 'size', delete: 'delete', backspace: 'delete', '+': 'zoom-in', '=': 'zoom-in', '-': 'zoom-out', '0': 'fit', f: 'fullscreen', '?': 'help' };
        if (commands[key]) { runAction(commands[key]); event.preventDefault(); return; }
        if (!event.isComposing && /^\p{L}$/u.test(event.key) && state.selection.size === 1 && state.view === 'map') {
            const bed = selected()[0];
            if (!bed || bed.linkedRecordId) return;
            patchBed(bed.id, { occupied: true, patientName: event.key }, 'Sửa thông tin giường');
            quickEditSelected();
            const input = [...document.querySelectorAll('.wd-pop label')].find(label => label.textContent.includes('Họ tên'))?.querySelector('input');
            if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
            event.preventDefault();
        }
    };
    host.addEventListener('click', click);
    host.addEventListener('pointerdown', canvasPointer, true);
    host.addEventListener('change', change);
    host.addEventListener('input', input);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', keydown, true);
    const measureFloating = () => { const editor = host.querySelector('.wd-editor'), dock = host.querySelector('.wd-tb-dock'), zoom = host.querySelector('.wd-ed-workspace > [data-zoom]'); if (!editor) return; const height = `${dock && !dock.closest('[hidden]') ? dock.getBoundingClientRect().height : 0}px`; editor.style.setProperty('--wd-dock-height', height); editor.style.setProperty('--wd-dock-h', height); editor.style.setProperty('--wd-zoom-height', `${zoom && !zoom.hidden ? zoom.getBoundingClientRect().height : 0}px`); floatingObserver?.disconnect(); if (dock) floatingObserver?.observe(dock); if (zoom) floatingObserver?.observe(zoom); };
    const floatingObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { const editor = host.querySelector('.wd-editor'), dock = host.querySelector('.wd-tb-dock'), zoom = host.querySelector('.wd-ed-workspace > [data-zoom]'); if (editor) { const height = `${dock && !dock.closest('[hidden]') ? dock.getBoundingClientRect().height : 0}px`; editor.style.setProperty('--wd-dock-height', height); editor.style.setProperty('--wd-dock-h', height); editor.style.setProperty('--wd-zoom-height', `${zoom && !zoom.hidden ? zoom.getBoundingClientRect().height : 0}px`); } }) : null;
    const resize = () => { measureFloating(); scheduleTour(); if (!state.userZoom) { state.needsFit = true; fit(true); } };
    window.addEventListener('resize', resize);
    const syncChanged = event => { if (boardId != null && String(event.detail?.id) === String(boardId)) update(); };
    window.addEventListener('ward-sync', syncChanged);
    window.addEventListener('scroll', scheduleTour, true);
    let autoTour = false;
    try { autoTour = !localStorage.getItem('wd-ed-tour-v1'); } catch (_) { autoTour = true; }
    document.body.classList.add('wd-has-dock');
    const alignToolbarPanel = event => {
        const details = event.target;
        if (!details.open || !details.matches('.wd-tb-count, .wd-tb-decor')) return;
        const panel = details.querySelector('.wd-tb-count-panel, .wd-tb-decor-panel');
        if (!panel) return;
        const rect = details.getBoundingClientRect(), width = panel.getBoundingClientRect().width;
        const left = Math.max(16, Math.min(window.innerWidth - 16 - width, rect.left + (rect.width - width) / 2));
        panel.style.left = `${left - rect.left}px`;
        panel.style.right = 'auto';
        panel.style.transform = 'none';
    };
    host.addEventListener('toggle', alignToolbarPanel, true);
    render();
    if (window.innerWidth >= 720) host.querySelector('.wd-ed-grid')?.scrollIntoView({ block: 'center', inline: 'nearest' });
    if (autoTour) tourTimer = setTimeout(() => { try { if (localStorage.getItem('wd-ed-tour-v1')) return; } catch (_) {} if (!destroyed && tourIndex < 0 && !blockedTour()) { state.view = 'map'; tourIndex = 0; render(); } }, 600);
    if (state.needsFit) {
        if (typeof ResizeObserver !== 'undefined') { fitObserver = new ResizeObserver(() => fit(true)); fitObserver.observe(host.querySelector('[data-canvas]')); }
        fit(true);
    }
    return { render, destroy() { if (destroyed) return; document.body.classList.remove('wd-has-dock'); host.removeEventListener('toggle', alignToolbarPanel, true); table?.destroy(); destroyed = true; closePopover(); palette?.close(); clearTimeout(snackTimer); clearTimeout(saveTimer); clearTimeout(tourTimer); removeTour(); state.snack = ''; fitObserver?.disconnect(); floatingObserver?.disconnect(); canvas?.destroy(); host.removeEventListener('click', click); host.removeEventListener('pointerdown', canvasPointer, true); host.removeEventListener('change', change); host.removeEventListener('input', input); document.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', keydown, true); window.removeEventListener('resize', resize); window.removeEventListener('ward-sync', syncChanged); window.removeEventListener('scroll', scheduleTour, true); } };
}
