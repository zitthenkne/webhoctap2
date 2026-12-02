import { BED_TEMPLATES, applyBedTemplate, createRoomObj, createBedObj } from '../medical-record/ward-logic.js';
import { setDoor, setWindow } from '../medical-record/ward-store.js';
import { autoNameBeds } from '../medical-record/ward-layout-ops.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clamp = (n, min, max) => Math.max(min, Math.min(max, Number.isFinite(Number(n)) ? Math.floor(Number(n)) : min));
const sides = [['top', 'Trên'], ['right', 'Phải'], ['bottom', 'Dưới'], ['left', 'Trái']];
const position = value => Number.isFinite(Number(value)) && value != null ? Math.max(0, Math.min(1, Number(value))) : .5;
const marker = (side, pos) => `is-${side}" style="--pos:${position(pos) * 100}%`;

function preview(room, mini = false) {
    const cols = Math.max(2, room.bedCols || 2), rows = Math.max(1, room.bedRows || 1);
    const aisleRow = Number.isInteger(room.aisleAfterRow) && room.aisleAfterRow >= 0 && room.aisleAfterRow < rows - 1 ? room.aisleAfterRow : -1;
    const gridRow = row => Number(row) + 1 + (aisleRow >= 0 && Number(row) > aisleRow ? 1 : 0);
    const tracks = Array.from({ length: rows }, (_, row) => `1fr${row === aisleRow ? ' .25fr' : ''}`).join(' ');
    const beds = (room.beds || []).map(bed => `<span class="${mini ? `wd-wiz-bed is-${['up', 'right', 'down', 'left'].includes(bed.dir) ? bed.dir : 'up'}` : 'wd-wiz-tile'}" style="grid-column:${Number(bed.col) + 1}/span ${Number(bed.w) || 1};grid-row:${gridRow(bed.row)}/span ${(Number(bed.h) || 1) + (aisleRow >= Number(bed.row) && aisleRow < Number(bed.row) + (Number(bed.h) || 1) - 1 ? 1 : 0)}">${mini ? '' : `<span class="wd-wiz-bed is-${['up', 'right', 'down', 'left'].includes(bed.dir) ? bed.dir : 'up'}"><span class="wd-wiz-bed-frame"><span class="wd-wiz-bed-pillow"></span></span><span class="wd-wiz-bed-number">${esc((String(bed.name || '').match(/\d+/) || [''])[0])}</span></span>`}</span>`).join('');
    const decor = (room.decorTiles || []).map(tile => `<span class="wd-wiz-decor" style="grid-column:${Number(tile.col) + 1};grid-row:${gridRow(tile.row)}" title="${esc(tile.kind)}"></span>`).join('');
    const aisle = aisleRow >= 0 ? `<span class="wd-wiz-aisle" style="grid-column:1/-1;grid-row:${aisleRow + 2}"></span>` : '';
    const door = sides.some(([key]) => key === room.doorSide) ? room.doorSide : 'bottom';
    const windowSide = sides.some(([key]) => key === room.windowSide) ? room.windowSide : '';
    return `<div class="wd-wiz-plan is-${mini ? 'mini' : 'large'}" style="--ratio:${cols / (rows + (aisleRow >= 0 ? .25 : 0))}"><div class="wd-wiz-grid" style="--cols:${cols};--tracks:${tracks}">${aisle}${decor}${beds}</div><span class="wd-wiz-door ${marker(door, room.doorPos)}" aria-hidden="true"></span>${windowSide ? `<span class="wd-wiz-window ${marker(windowSide, room.windowPos)}" aria-hidden="true"></span>` : ''}${mini ? '' : '<span class="wd-wiz-ghost" hidden></span>'}</div>`;
}

export function openRoomWizard({ mode = 'room', initial = {}, existingRooms = [], simRoles = [], onSubmit = () => {}, onClose = () => {} }) {
    const href = new URL('./ward-room-wizard.css', import.meta.url).href;
    if (![...document.querySelectorAll('link[rel="stylesheet"]')].some(link => link.href === href)) {
        const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = href; document.head.append(link);
    }
    const original = mode === 'edit' ? (existingRooms.find(room => String(room.id) === String(initial.id)) || initial) : null;
    let last = {};
    if (mode !== 'edit') { try { last = JSON.parse(localStorage.getItem('wd-wiz-last')) || {}; } catch (_) { /* Storage may be unavailable. */ } }
    const numbered = existingRooms.map(room => /^(.*?)(\d+)\s*$/.exec(String(room.name || ''))).filter(Boolean).sort ( (a, b) => Number(b[2]) - Number(a[2]) )[0];
    const suggestedName = numbered ? `${numbered[1]}${String(Number(numbered[2]) + 1).padStart(numbered[2].length, '0')}` : 'Phòng 1';
    const defaults = { ...last, ...initial };
    const state = { departmentName: initial.departmentName || '', hospitalName: initial.hospitalName || '', name: initial.name ?? (mode === 'edit' ? '' : suggestedName), kind: ['patient_room', 'sim_room'].includes(defaults.kind) ? defaults.kind : 'patient_room', simRole: initial.simRole || 'other', count: clamp(defaults.count ?? 4, 0, 48), template: BED_TEMPLATES.some(t => t.key === defaults.template) || defaults.template === 'blank' ? defaults.template : '2rows', doorSide: sides.some(([key]) => key === defaults.doorSide) ? defaults.doorSide : 'bottom', doorPos: position(defaults.doorPos), windowSide: initial.windowSide ?? 'top', windowPos: position(defaults.windowPos), copies: 1, source: '' };
    const root = document.createElement('div'); root.className = 'wd-wiz';
    root.innerHTML = `<div class="wd-wiz-overlay"></div><section class="wd-wiz-dialog" role="dialog" aria-modal="true" aria-labelledby="wd-wiz-title"><header class="wd-wiz-header"><div><h2 id="wd-wiz-title">${mode === 'edit' ? 'Sửa phòng' : mode === 'board' ? 'Tạo khoa' : 'Tạo phòng'}</h2><p>Thiết lập phòng và xem trước trực tiếp</p></div><button type="button" data-action="close" aria-label="Đóng">×</button></header><div class="wd-wiz-body"><div class="wd-wiz-form"></div><aside class="wd-wiz-preview"></aside></div><footer class="wd-wiz-footer"><span class="wd-wiz-hint">↵ Enter để tạo</span>${mode === 'edit' ? '<button type="button" class="wd-wiz-primary" data-action="submit">Lưu</button>' : '<button type="button" data-action="create">Tạo</button><button type="button" class="wd-wiz-primary" data-action="submit">Tạo &amp; xếp giường</button>'}</footer></section>`;
    document.body.append(root);
    const form = root.querySelector('.wd-wiz-form'), previewPanel = root.querySelector('.wd-wiz-preview');
    const previousFocus = document.activeElement;
    let closed = false, showError = false, observer, resizeObserver, animatePreview = false, activeStep = 1, showAllTemplates = false, opening = 'door';
    function remember() { if (mode !== 'edit') { try { const { template, count, doorSide, kind } = state; localStorage.setItem('wd-wiz-last', JSON.stringify({ template, count, doorSide, kind })); } catch (_) { /* Storage may be unavailable. */ } } }
    function close() { if (closed) return; closed = true; observer?.disconnect(); resizeObserver?.disconnect(); document.removeEventListener('keydown', keydown); root.remove(); if (previousFocus?.isConnected) previousFocus.focus(); onClose(); }
    function names() {
        const name = state.name.trim(), match = /^(.*?)(\d+)$/.exec(name);
        return Array.from({ length: state.copies }, (_, i) => i === 0 ? name : match ? `${match[1]}${String(Number(match[2]) + i).padStart(match[2].length, '0')}` : `${name} ${i + 1}`);
    }
    function build(name = state.name) {
        if (mode === 'edit') return { ...original, name, kind: state.kind, simRole: state.simRole, doorSide: state.doorSide, doorPos: state.doorPos, windowSide: state.windowSide || null, windowPos: state.windowPos };
        const source = existingRooms.find(room => String(room.id) === state.source);
        const base = createRoomObj({ name, kind: state.kind, simRole: state.simRole, doorSide: state.doorSide, doorPos: state.doorPos, windowSide: state.windowSide || null, windowPos: state.windowPos });
        if (state.kind !== 'patient_room') return base;
        if (source) {
            const beds = (source.beds || []).map(bed => createBedObj({ name: bed.name, col: bed.col, row: bed.row, w: bed.w, h: bed.h, dir: bed.dir }));
            return autoNameBeds({ ...base, bedCols: source.bedCols, bedRows: source.bedRows, aisleAfterRow: source.aisleAfterRow, beds, decorTiles: (source.decorTiles || []).map(tile => ({ ...tile })) });
        }
        if (state.template === 'blank') { const cols = Math.max(2, Math.min(12, Math.ceil(Math.sqrt(state.count)))); return { ...base, bedCols: cols, bedRows: Math.max(1, Math.ceil(state.count / cols)) }; }
        return autoNameBeds(applyBedTemplate(base, state.template, state.count));
    }
    function renderDynamic() {
        const room = build();
        previewPanel.innerHTML = `<div class="wd-wiz-preview-inner"><button type="button" class="wd-wiz-preview-toggle" data-action="expand" aria-expanded="${previewPanel.classList.contains('is-expanded')}"><span>Xem trước phòng</span><span aria-hidden="true">⌄</span></button><div class="wd-wiz-door-controls" aria-label="Chọn đối tượng đặt">${[['door', 'Đặt cửa'], ['window', 'Đặt cửa sổ']].map(([key, label]) => `<button type="button" data-opening="${key}" class="${opening === key ? 'is-active' : ''}" aria-pressed="${opening === key}">${label}</button>`).join('')}</div><div class="wd-wiz-preview-plan" tabindex="0" role="group">${preview(room)}</div><p class="wd-wiz-summary"></p></div>`;
        const area = previewPanel.querySelector('.wd-wiz-preview-plan'), plan = area.querySelector('.wd-wiz-plan');
        updateOpeningView();
        const toggle = previewPanel.querySelector('.wd-wiz-preview-toggle');
        if (!matchMedia('(max-width: 899px)').matches) toggle.setAttribute('aria-expanded', 'true');
        resizeObserver?.disconnect();
        const fit = () => { const pad = matchMedia('(max-width: 899px)').matches ? 20 : 36; const ratio = Number.parseFloat(plan.style.getPropertyValue('--ratio')); const width = Math.max(0, Math.min(area.clientWidth - pad, (area.clientHeight - pad) * ratio)); plan.style.width = `${width}px`; plan.style.height = `${width / ratio}px`; };
        if ('ResizeObserver' in window) { resizeObserver = new ResizeObserver(fit); resizeObserver.observe(area); } fit();
        if (animatePreview) { previewPanel.querySelector('.wd-wiz-plan').classList.add('is-changing'); animatePreview = false; }
        const list = form.querySelector('.wd-wiz-names'); if (list) list.textContent = names().filter(Boolean).join(' · ');
        const duplicate = form.querySelector('.wd-wiz-duplicate');
        if (duplicate) duplicate.textContent = state.name.trim() && existingRooms.some(room => !(mode === 'edit' && String(room.id) === String(original?.id)) && String(room.name || '').trim().toLocaleLowerCase('vi') === state.name.trim().toLocaleLowerCase('vi')) ? 'Trùng tên phòng' : '';
    }
    function updateOpeningView() {
        const area = previewPanel.querySelector('.wd-wiz-preview-plan'), plan = area.querySelector('.wd-wiz-plan');
        const describe = key => { const side = state[`${key}Side`], pos = position(state[`${key}Pos`]); return side ? `tường ${sides.find(([s]) => s === side)?.[1].toLowerCase() || 'dưới'} · ${pos === .5 ? 'giữa' : `${Math.round(pos * 100)}%`}` : 'không có'; };
        const label = `Cửa: ${describe('door')} · Cửa sổ: ${describe('window')}`;
        area.setAttribute('aria-label', `${label}. Dùng phím mũi tên để dịch ${opening === 'door' ? 'cửa' : 'cửa sổ'} nửa ô.`);
        previewPanel.querySelector('.wd-wiz-summary').textContent = label;
        for (const key of ['door', 'window']) {
            let el = plan.querySelector(`.wd-wiz-${key}`);
            if (!state[`${key}Side`]) { el?.remove(); continue; }
            if (!el) { el = document.createElement('span'); plan.append(el); }
            el.className = `wd-wiz-${key} is-${state[`${key}Side`]}`; el.style.setProperty('--pos', `${position(state[`${key}Pos`]) * 100}%`); el.setAttribute('aria-hidden', 'true');
        }
    }
    function place(side, pos) {
        Object.assign(state, (opening === 'door' ? setDoor : setWindow)(build(), side, pos));
        const select = form.querySelector('[data-field="windowSide"]'); if (select) select.value = state.windowSide || '';
        updateOpeningView();
    }
    function project(event, plan, requireEdge) {
        const r = plan.getBoundingClientRect(), x = event.clientX - r.left, y = event.clientY - r.top;
        const distances = [Math.abs(y), Math.abs(r.width - x), Math.abs(r.height - y), Math.abs(x)];
        const index = distances.indexOf(Math.min(...distances));
        if (requireEdge && (x < -20 || x > r.width + 20 || y < -20 || y > r.height + 20 || distances[index] > 20)) return null;
        const room = build(), horizontal = index % 2 === 0, cells = horizontal ? room.bedCols : room.bedRows;
        const raw = horizontal ? x / r.width : y / r.height;
        return { side: sides[index][0], pos: Math.max(0, Math.min(1, Math.round(raw * cells * 2) / (cells * 2))) };
    }
    previewPanel.addEventListener('pointerdown', event => {
        const area = event.target.closest('.wd-wiz-preview-plan'); if (!area || event.button !== 0) return;
        const plan = area.querySelector('.wd-wiz-plan'), point = project(event, plan, true); if (!point) return;
        event.preventDefault(); area.focus(); area.setPointerCapture(event.pointerId); place(point.side, point.pos);
    });
    previewPanel.addEventListener('pointermove', event => {
        const area = event.target.closest('.wd-wiz-preview-plan'); if (!area) return;
        const plan = area.querySelector('.wd-wiz-plan'), dragging = area.hasPointerCapture(event.pointerId), point = project(event, plan, !dragging), ghost = plan.querySelector('.wd-wiz-ghost');
        if (!point) { ghost.hidden = true; return; }
        ghost.hidden = false; ghost.className = `wd-wiz-ghost is-${point.side} is-${opening}`; ghost.style.setProperty('--pos', `${point.pos * 100}%`);
        if (dragging) place(point.side, point.pos);
    });
    previewPanel.addEventListener('pointerleave', event => { const ghost = event.target.querySelector?.('.wd-wiz-ghost'); if (ghost && !event.target.hasPointerCapture(event.pointerId)) ghost.hidden = true; }, true);
    previewPanel.addEventListener('keydown', event => {
        if (!event.target.matches('.wd-wiz-preview-plan') || !['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault(); const room = build(), lengths = [room.bedCols, room.bedRows, room.bedCols, room.bedRows].map(n => Math.max(1, n) * 2);
        let index = sides.findIndex(([side]) => side === state[`${opening}Side`]); if (index < 0) index = 0;
        let pos = position(state[`${opening}Pos`]), clockwise = index < 2 ? pos : 1 - pos;
        clockwise = Math.round(clockwise * lengths[index]) + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1);
        if (clockwise > lengths[index]) { index = (index + 1) % 4; clockwise = 1; }
        else if (clockwise < 0) { index = (index + 3) % 4; clockwise = lengths[index] - 1; }
        pos = clockwise / lengths[index]; place(sides[index][0], index < 2 ? pos : 1 - pos);
    });
    function renderForm() {
        const patient = state.kind === 'patient_room';
        const icons = { nurse_station: 'fa-user-nurse', corridor: 'fa-person-walking', procedure: 'fa-stethoscope', on_call: 'fa-user-doctor', stairs: 'fa-stairs' };
        const roleButtons = simRoles.map(([key, label]) => `<button type="button" role="radio" data-role="${esc(key)}" class="${!patient && state.simRole === key ? 'is-active' : ''}" aria-checked="${!patient && state.simRole === key}"><i class="fa-solid ${icons[key] || 'fa-hospital'}" aria-hidden="true"></i><span>${esc(label)}</span></button>`).join('');
        const templates = [...BED_TEMPLATES, { key: 'blank', label: 'Lưới trống tự vẽ', hint: 'Tự sắp xếp giường sau.' }];
        const templateCards = templates.filter((t, i) => showAllTemplates || i < 6 || t.key === state.template).map(t => {
            const base = createRoomObj({ doorSide: state.doorSide });
            const cols = Math.max(2, Math.min(12, Math.ceil(Math.sqrt(state.count))));
            const room = t.key === 'blank' ? { ...base, bedCols: cols, bedRows: Math.max(1, Math.ceil(state.count / cols)) } : applyBedTemplate(base, t.key, state.count);
            return `<button type="button" class="wd-wiz-template ${state.template === t.key && !state.source ? 'is-active' : ''}" data-template="${esc(t.key)}" title="${esc(t.hint)}" aria-pressed="${state.template === t.key && !state.source}"><span class="wd-wiz-template-art">${preview(room, true)}</span><strong>${esc(t.label)}</strong><span class="wd-wiz-check" aria-hidden="true">✓</span></button>`;
        }).join('');
        const advancedOpen = form.querySelector('details')?.open || false;
        form.innerHTML = `<section class="wd-wiz-group"><h3>Thông tin</h3>${mode === 'board' ? `<div class="wd-wiz-pair"><label>Tên khoa<input data-field="departmentName" value="${esc(state.departmentName)}"></label><label>Bệnh viện<input data-field="hospitalName" value="${esc(state.hospitalName)}"></label></div>` : ''}<label>Tên phòng<input data-field="name" value="${esc(state.name)}" aria-invalid="${showError}" aria-describedby="wd-wiz-name-error" autocomplete="off"><span class="wd-wiz-duplicate" aria-live="polite"></span><span id="wd-wiz-name-error" class="wd-wiz-error">${showError ? 'Vui lòng nhập tên phòng.' : ''}</span></label><fieldset><legend>Loại phòng</legend><div class="wd-wiz-roles" role="radiogroup" aria-label="Loại phòng"><button type="button" role="radio" data-role="patient_room" class="${patient ? 'is-active' : ''}" aria-checked="${patient}"><i class="fa-solid fa-bed" aria-hidden="true"></i><span>Bệnh phòng</span></button>${roleButtons}</div></fieldset></section>${mode !== 'edit' && patient ? `<section class="wd-wiz-group"><h3>Giường</h3><fieldset><legend>Số giường</legend><div class="wd-wiz-stepper"><button type="button" data-count="-1" aria-label="Giảm số giường">−</button><input type="number" data-field="count" min="0" max="48" value="${state.count}" aria-label="Số giường"><button type="button" data-count="1" aria-label="Tăng số giường">+</button><div class="wd-wiz-presets">${[2, 4, 6, 8, 10, 12].map(n => `<button type="button" data-quick="${n}" class="${state.count === n ? 'is-active' : ''}">${n}</button>`).join('')}</div></div></fieldset></section><section class="wd-wiz-group"><h3>Bố cục</h3><div class="wd-wiz-templates">${templateCards}</div><button type="button" class="wd-wiz-more" data-action="templates">${showAllTemplates ? 'Thu gọn' : `Thêm mẫu (${templates.length - 6})`}</button></section>` : ''}<details class="wd-wiz-advanced" ${advancedOpen ? 'open' : ''}><summary>Nâng cao</summary><div class="wd-wiz-group">${mode !== 'edit' && patient ? `<label>Sao chép bố cục từ phòng có sẵn<select data-field="source"><option value="">Không sao chép</option>${existingRooms.map(room => `<option value="${esc(room.id)}" ${state.source === String(room.id) ? 'selected' : ''}>${esc(room.name)}</option>`).join('')}</select></label>` : ''}${mode !== 'edit' ? `<label>Tạo nhiều phòng<input type="number" data-field="copies" min="1" max="20" value="${state.copies}"></label><p class="wd-wiz-names" aria-live="polite"></p>` : ''}<label>Cửa sổ<select data-field="windowSide"><option value="">Không có</option>${sides.map(([key, label]) => `<option value="${key}" ${state.windowSide === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div></details>`;
        const groups = [...form.querySelectorAll(':scope > .wd-wiz-group')];
        groups[0].dataset.stepTarget = '1';
        if (mode !== 'edit' && patient) { groups[1].dataset.stepTarget = '2'; groups[2].dataset.stepTarget = '3'; }
        form.querySelector('.wd-wiz-advanced').dataset.stepTarget = '4';
        const available = new Set([...form.querySelectorAll('[data-step-target]')].map(el => Number(el.dataset.stepTarget)));
        if (!available.has(activeStep)) activeStep = 1;
        const nav = document.createElement('nav'); nav.className = 'wd-wiz-steps'; nav.setAttribute('aria-label', 'Các bước tạo phòng');
        nav.innerHTML = ['Thông tin', 'Giường', 'Bố cục', 'Nâng cao'].map((label, index) => `<button type="button" data-step="${index + 1}" ${available.has(index + 1) ? '' : 'disabled'} class="${activeStep === index + 1 ? 'is-active' : ''}" ${activeStep === index + 1 ? 'aria-current="step"' : ''}>${label}</button>`).join('');
        form.prepend(nav);
        observer?.disconnect();
        if ('IntersectionObserver' in window) {
            observer = new IntersectionObserver(entries => {
                const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
                if (!visible.length) return;
                activeStep = Number(visible[0].target.dataset.stepTarget);
                nav.querySelectorAll('[data-step]').forEach(button => { const active = Number(button.dataset.step) === activeStep; button.classList.toggle('is-active', active); if (active) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current'); });
            }, { root: matchMedia('(max-width: 899px)').matches ? root.querySelector('.wd-wiz-body') : form, rootMargin: '-15% 0px -60% 0px', threshold: 0 });
            form.querySelectorAll('[data-step-target]').forEach(el => observer.observe(el));
        }
        renderDynamic();
    }
    function submit(openEditor) {
        if (!state.name.trim()) { showError = true; renderForm(); form.querySelector('[data-field="name"]').focus(); return; }
        const result = { rooms: names().map(name => build(name)), openEditor };
        if (mode === 'board') { result.departmentName = state.departmentName.trim(); result.hospitalName = state.hospitalName.trim(); }
        onSubmit(result); close();
    }
    function keydown(event) {
        if (event.key === 'Escape') { event.preventDefault(); close(); }
        else if (event.key === 'Enter' && root.contains(event.target) && event.target.matches('input')) { event.preventDefault(); submit(mode !== 'edit'); }
        else if (event.key === 'Tab') {
            const items = [...root.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])')].filter(el => el.getClientRects().length);
            if (!items.length) return;
            const first = items[0], last = items[items.length - 1];
            if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
        }
    }
    document.addEventListener('keydown', keydown);
    root.addEventListener('click', event => {
        if (event.target === root.querySelector('.wd-wiz-overlay')) { close(); return; }
        const button = event.target.closest('button'); if (!button || !root.contains(button)) return;
        const d = button.dataset;
        if (d.opening) { opening = d.opening; renderDynamic(); previewPanel.querySelector(`[data-opening="${opening}"]`).focus(); return; }
        if (d.step) { const target = form.querySelector(`[data-step-target="${d.step}"]`); if (target) { if (target.tagName === 'DETAILS') target.open = true; target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); } return; }
        if (d.action === 'close') return close();
        if (d.action === 'expand') { if (matchMedia('(max-width: 899px)').matches) { previewPanel.classList.toggle('is-expanded'); button.setAttribute('aria-expanded', String(previewPanel.classList.contains('is-expanded'))); } return; }
        if (d.action === 'templates') { showAllTemplates = !showAllTemplates; renderForm(); form.querySelector('[data-action="templates"]').focus(); return; }
        if (d.action === 'submit' || d.action === 'create') return submit(d.action === 'submit' && mode !== 'edit');
        if (d.role) { state.kind = d.role === 'patient_room' ? 'patient_room' : 'sim_room'; if (state.kind === 'sim_room') state.simRole = d.role; }
        else if (d.count) { state.count = clamp(state.count + Number(d.count), 0, 48); state.source = ''; }
        else if (d.quick) { state.count = Number(d.quick); state.source = ''; }
        else if (d.template) { state.template = d.template; state.source = ''; }
        else if (d.side) state.doorSide = d.side;
        else return;
        animatePreview = Boolean(d.count || d.quick || d.template); remember(); renderForm();
        if (d.side) previewPanel.querySelector(`[data-side="${d.side}"]`)?.focus();
    });
    root.addEventListener('input', event => {
        const field = event.target.dataset.field; if (!field) return;
        if (field === 'count') { state.count = clamp(event.target.value, 0, 48); state.source = ''; remember(); }
        else if (field === 'copies') state.copies = clamp(event.target.value, 1, 20);
        else state[field] = event.target.value;
        if (field === 'name' && showError && state.name.trim()) { showError = false; event.target.setAttribute('aria-invalid', 'false'); form.querySelector('.wd-wiz-error').textContent = ''; }
        renderDynamic();
    });
    root.addEventListener('change', event => { if (event.target.dataset.field === 'source') { state.source = event.target.value; renderForm(); } else if (event.target.dataset.field === 'copies') event.target.value = state.copies; else if (event.target.dataset.field === 'count') { renderForm(); form.querySelector('[data-field="count"]').focus(); } });
    renderForm(); form.querySelector('[data-field="name"]').focus(); form.querySelector('[data-field="name"]').select();
    return { close };
}
