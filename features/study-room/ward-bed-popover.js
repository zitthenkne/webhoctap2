import { calcHospitalDays, newProgressEntry, progressEntries, groupProgressByDay, withProgressLog, STATUS_SHORT } from '../medical-record/ward-logic.js';
import * as W from '../medical-record/ward-store.js';

let currentPopover = null;

function ensureStyles() {
    const href = new URL('./ward-bed-popover.css', import.meta.url).href;
    if (!document.querySelector('link[data-wd-pop-style]')) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        link.dataset.wdPopStyle = '';
        document.head.append(link);
    }
}

export function openBedPopover({ anchor, bed, roomName, beds = [], dims = {}, onChange, onOpenFull, onClose, onPrev, onNext, onSaveNext, focusSection }) {
    currentPopover?.close();
    if (currentPopover) return currentPopover;
    ensureStyles();
    const previousFocus = document.activeElement;
    let value = { ...bed };
    let closed = false;
    const pending = new Map();
    const inputs = new Map();
    const groups = new Map();
    const make = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const overlay = make('div', 'wd-pop-overlay');
    const panel = make('section', 'wd-pop');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Sửa nhanh thông tin giường');
    const header = make('header', 'wd-pop-header');
    const avatar = make('div', 'wd-pop-avatar');
    const heading = make('div', 'wd-pop-heading');
    const title = make('h2', 'wd-pop-title');
    const subtitle = make('p', 'wd-pop-subtitle');
    const nav = make('div', 'wd-pop-nav');
    for (const [caption, label, callback] of [['◀', 'Giường trước', onPrev], ['▶', 'Giường sau', onNext]]) {
        if (!callback) continue;
        const button = make('button', 'wd-pop-nav-button', caption);
        button.type = 'button';
        button.setAttribute('aria-label', label);
        button.addEventListener('click', () => { for (const key of [...pending.keys()]) flush(key); callback(); });
        nav.append(button);
    }
    const closeButton = make('button', 'wd-pop-close', '×');
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Đóng');
    heading.append(title, subtitle);
    header.append(avatar, heading, nav, closeButton);
    const tabs = make('div', 'wd-pop-tabs');
    tabs.setAttribute('role', 'tablist');
    const body = make('div', 'wd-pop-body');
    const patientTab = make('div', 'wd-pop-tab-panel');
    const patientFields = make('div', 'wd-pop-patient');
    const linkedNote = make('p', 'wd-pop-linked', 'Theo bệnh án đã gắn');
    let activeTab = 'patient';
    try { if (localStorage.getItem('wd-pop-tab') === 'position') activeTab = 'position'; } catch (_) { /* Storage may be unavailable. */ }

    function send(field, next) {
        value[field] = next;
        onChange?.({ [field]: next });
    }
    function flush(field) {
        const entry = pending.get(field);
        if (!entry) return;
        clearTimeout(entry.timer);
        pending.delete(field);
        send(field, entry.value);
        if (field === 'name') render();
    }
    function resizeTextarea(input) {
        input.style.height = 'auto';
        const style = getComputedStyle(input);
        const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
        const extra = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
        input.style.height = `${Math.max(line * input.rows + extra, Math.min(input.scrollHeight + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth), line * 6 + extra))}px`;
    }
    function localNow() {
        const date = new Date();
        const pad = n => String(n).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }
    function field(parent, label, key, type = 'text', rows = 2) {
        const wrapper = make('label', 'wd-pop-field');
        const labelRow = make('span', 'wd-pop-field-heading');
        labelRow.append(make('span', '', label));
        if (key === 'admitDate') labelRow.append(daysLabel);
        wrapper.append(labelRow);
        const input = make(type === 'textarea' ? 'textarea' : 'input', 'wd-pop-input');
        if (type === 'textarea') input.rows = rows;
        else input.type = type;
        if (key === 'age') { input.min = '0'; input.step = '1'; input.inputMode = 'numeric'; }
        input.addEventListener(type === 'date' ? 'change' : 'input', () => {
            if (type === 'textarea') resizeTextarea(input);
            if (key === 'age') return;
            const next = input.value;
            if (type === 'date') { send(key, next); render(); return; }
            const old = pending.get(key);
            if (old) clearTimeout(old.timer);
            pending.set(key, { value: next, timer: setTimeout(() => flush(key), 300) });
        });
        if (key === 'age') {
            input.placeholder = 'Tuổi hoặc năm sinh';
            input.addEventListener('blur', () => {
                const raw = input.value.trim();
                const parsed = W.parseAge?.(raw) ?? (raw && Number.isInteger(Number(raw)) ? (Number(raw) > 150 ? new Date().getFullYear() - Number(raw) : Number(raw)) : null);
                if (raw && (parsed == null || parsed < 0 || parsed > 150)) { input.setCustomValidity('Tuổi hoặc năm sinh không hợp lệ'); input.reportValidity(); input.setCustomValidity(''); return; }
                input.value = parsed ?? ''; send(key, parsed ?? '');
            });
        }
        wrapper.append(input);
        parent.append(wrapper);
        inputs.set(key, input);
    }
    const toggleLabel = make('label', 'wd-pop-toggle');
    const toggle = make('input');
    toggle.type = 'checkbox';
    toggle.setAttribute('role', 'switch');
    toggle.addEventListener('change', () => {
        if (!toggle.checked && !window.confirm('Xác nhận bỏ bệnh nhân khỏi giường này?')) {
            toggle.checked = true;
            return;
        }
        if (!toggle.checked) {
            for (const key of [...pending.keys()]) if (key !== 'name') flush(key);
        }
        send('occupied', toggle.checked);
        render();
        position();
        if (toggle.checked) inputs.get('patientName').focus();
    });
    toggleLabel.append(toggle, make('span', 'wd-pop-switch'), make('span', '', 'Có bệnh nhân'));
    patientTab.append(toggleLabel, linkedNote);
    field(patientFields, 'Họ tên', 'patientName');
    const demographics = make('div', 'wd-pop-demographics');
    field(demographics, 'Tuổi', 'age', 'number');
    function chips(label, key, options, parent = patientFields) {
        const group = make('fieldset', 'wd-pop-group');
        group.append(make('legend', '', label));
        const row = make('div', 'wd-pop-chips');
        const buttons = [];
        for (const [id, caption] of options) {
            const button = make('button', `wd-pop-chip${key === 'status' ? ` is-${id}` : ''}`);
            const icon = make(key === 'gender' ? 'i' : 'span', key === 'gender' ? `fa-solid ${id === 'male' ? 'fa-mars' : id === 'female' ? 'fa-venus' : 'fa-genderless'}` : 'wd-pop-dot');
            icon.setAttribute('aria-hidden', 'true');
            button.append(icon, document.createTextNode(caption));
            button.type = 'button';
            button.addEventListener('click', () => { send(key, id); render(); });
            row.append(button);
            buttons.push([id, button]);
        }
        group.append(row);
        parent.append(group);
        groups.set(key, buttons);
    }
    chips('Giới', 'gender', [['male', 'Nam'], ['female', 'Nữ'], ['', 'Khác']], demographics);
    patientFields.append(demographics);
    const daysLabel = make('span', 'wd-pop-days');
    field(patientFields, 'Ngày vào', 'admitDate', 'date');
    field(patientFields, 'Lý do vào viện', 'admitReason', 'textarea');
    field(patientFields, 'Bệnh sử', 'history', 'textarea', 3);
    field(patientFields, 'Chẩn đoán', 'diagnosis');
    const diagnosis = inputs.get('diagnosis');
    const suggestions = make('datalist');
    const suggestionSelect = make('select', 'wd-pop-input wd-pop-suggestions');
    suggestionSelect.setAttribute('aria-label', 'Chẩn đoán gần đây');
    suggestionSelect.addEventListener('change', () => {
        if (!suggestionSelect.value || diagnosis.readOnly) return;
        diagnosis.value = suggestionSelect.value;
        diagnosis.dispatchEvent(new Event('input', { bubbles: true }));
        suggestionSelect.value = '';
    });
    suggestions.id = `wd-recent-dx-${Date.now()}`;
    diagnosis.setAttribute('list', suggestions.id);
    function recentDiagnoses() {
        try { const list = JSON.parse(localStorage.getItem('wd-recent-dx') || '[]'); return Array.isArray(list) ? list.filter(item => typeof item === 'string').slice(0, 20) : []; } catch (_) { return []; }
    }
    function renderDiagnoses() {
        const boards = W.listBoards?.() || [];
        const board = boards.find(item => (item.rooms || []).some(room => (room.beds || []).some(item => String(item.id) === String(value.id)))) || { rooms: [{ beds }] };
        const recent = [...new Set([...(W.diagnosisSuggestions?.(board, 8) || []), ...recentDiagnoses()])];
        suggestions.replaceChildren(...recent.map(item => { const option = make('option'); option.value = item; return option; }));
        const placeholder = make('option', '', 'Chẩn đoán gần đây…');
        placeholder.value = '';
        suggestionSelect.replaceChildren(placeholder, ...recent.map(item => { const option = make('option', '', item); option.value = item; return option; }));
        suggestionSelect.hidden = !recent.length;
    }
    diagnosis.addEventListener('blur', () => {
        const text = diagnosis.value.trim();
        if (!text || diagnosis.readOnly) return;
        try { localStorage.setItem('wd-recent-dx', JSON.stringify([text, ...recentDiagnoses().filter(item => item.toLocaleLowerCase() !== text.toLocaleLowerCase())].slice(0, 20))); } catch (_) { /* Storage may be unavailable. */ }
        renderDiagnoses();
    });
    renderDiagnoses();
    patientFields.append(suggestions, suggestionSelect);
    chips('Tình trạng', 'status', Object.entries(STATUS_SHORT));
    const progressSection = make('section', 'wd-pop-progress');
    const progressHeading = make('h3', 'wd-pop-progress-heading', 'Theo dõi diễn tiến');
    const addProgress = make('button', 'wd-pop-progress-add', '+ Thêm lần theo dõi');
    addProgress.type = 'button';
    const formHost = make('div', 'wd-pop-progress-form-host');
    const timeline = make('div', 'wd-pop-timeline');
    const dayStates = new Map();
    let editingId = null;
    let form = null;
    let formDirty = false;
    const discardForm = () => !formDirty || window.confirm('Còn thay đổi chưa lưu. Bỏ thay đổi?');
    const readings = [['m', 'M'], ['ha', 'HA'], ['t', 'T'], ['nt', 'NT'], ['spo2', 'SpO₂']];
    function patchProgress(log) {
        const next = withProgressLog(value, log);
        const patch = Object.fromEntries(['progressLog', 'progressNote', 'monitorPlan', 'progressAt', 'vitals'].map(key => [key, next[key]]));
        Object.assign(value, patch);
        onChange?.(patch);
        renderProgress();
    }
    function closeProgressForm() {
        form = null;
        editingId = null;
        formDirty = false;
        formHost.replaceChildren();
    }
    function openProgressForm(entry) {
        if (value.linkedRecordId) return;
        if (!discardForm()) return;
        formDirty = false;
        editingId = entry?.id ?? null;
        form = make('form', 'wd-pop-progress-form');
        form.addEventListener('input', () => { formDirty = true; });
        form.addEventListener('change', () => { formDirty = true; });
        const fields = {};
        function addField(parent, label, key, type) {
            const wrapper = make('label', 'wd-pop-field');
            wrapper.append(make('span', '', label));
            const input = make(type === 'textarea' ? 'textarea' : 'input', 'wd-pop-input');
            if (type === 'textarea') input.rows = 2;
            else input.type = type;
            input.value = key in (entry || {}) ? (entry[key] ?? '') : (entry?.vitals?.[key] ?? '');
            wrapper.append(input);
            parent.append(wrapper);
            fields[key] = input;
        }
        addField(form, 'Giờ', 'dt', 'datetime-local');
        fields.dt.value = entry?.dt || localNow();
        fields.dt.required = true;
        addField(form, 'Diễn tiến', 'note', 'textarea');
        addField(form, 'Xử trí / theo dõi', 'plan', 'textarea');
        const vitalsDetails = make('details', 'wd-pop-progress-vitals');
        vitalsDetails.append(make('summary', '', 'Sinh hiệu (tuỳ chọn)'));
        const vitalsFields = make('div', 'wd-pop-progress-vitals-fields');
        for (const [key, label] of readings) { addField(vitalsFields, label, key, 'text'); if (key === 'm' || key === 'ha' || key === 't') fields[key].inputMode = key === 'ha' ? 'text' : 'decimal'; }
        vitalsDetails.append(vitalsFields);
        const actions = make('div', 'wd-pop-progress-form-actions');
        const save = make('button', 'wd-pop-progress-save', 'Lưu');
        save.type = 'submit';
        const cancel = make('button', '', 'Huỷ');
        cancel.type = 'button';
        cancel.addEventListener('click', () => { if (discardForm()) closeProgressForm(); });
        actions.append(save, cancel);
        form.append(vitalsDetails, actions);
        form.addEventListener('keydown', event => {
            if (event.key === 'Enter' && event.ctrlKey && !event.isComposing) { event.preventDefault(); form.requestSubmit(); }
        });
        form.addEventListener('submit', event => {
            event.preventDefault();
            if (value.linkedRecordId || !form.reportValidity()) return;
            const vitals = Object.fromEntries(readings.map(([key]) => [key, fields[key].value.trim()]));
            const partial = { dt: fields.dt.value, note: fields.note.value.trim(), plan: fields.plan.value.trim(), vitals: Object.values(vitals).some(Boolean) ? vitals : null };
            const nextEntry = editingId && editingId !== 'legacy' ? { ...entry, ...partial } : newProgressEntry(partial);
            const log = progressEntries(value).filter(item => item.id !== editingId);
            log.push(nextEntry);
            closeProgressForm();
            patchProgress(log);
        });
        formHost.replaceChildren(form);
        fields.dt.focus();
    }
    addProgress.addEventListener('click', () => openProgressForm());
    function renderProgress() {
        addProgress.hidden = !!value.linkedRecordId;
        if (value.linkedRecordId && form) closeProgressForm();
        const groups = groupProgressByDay(value);
        const today = localNow().slice(0, 10);
        const nodes = groups.map((group, index) => {
            const details = make('details', 'wd-pop-progress-day');
            details.open = dayStates.has(group.date) ? dayStates.get(group.date) : index === 0;
            details.addEventListener('toggle', () => dayStates.set(group.date, details.open));
            const summary = make('summary', 'wd-pop-progress-day-heading');
            summary.append(make('span', '', group.hospitalDay != null ? `Ngày ${group.hospitalDay} · ${group.label}` : group.label));
            if (group.date === today) summary.append(make('span', 'wd-pop-progress-today', 'Hôm nay'));
            details.append(summary);
            const list = make('div', 'wd-pop-progress-list');
            for (const entry of group.entries) {
                const row = make('div', 'wd-pop-progress-entry');
                const time = make('time', 'wd-pop-progress-time', (entry.dt || '').slice(11, 16));
                time.dateTime = entry.dt || '';
                const content = make('div', 'wd-pop-progress-content');
                if (entry.note) content.append(make('div', 'wd-pop-progress-note', entry.note));
                if (entry.plan) content.append(make('div', 'wd-pop-progress-plan', `Xử trí: ${entry.plan}`));
                const vitalText = readings.filter(([key]) => entry.vitals?.[key] != null && String(entry.vitals[key]).trim()).map(([key, label]) => `${label} ${entry.vitals[key]}`).join(' · ');
                if (vitalText) content.append(make('div', 'wd-pop-progress-vital-chip', vitalText));
                if (!value.linkedRecordId) {
                    const actions = make('div', 'wd-pop-progress-entry-actions');
                    const edit = make('button', '', '✎');
                    edit.type = 'button'; edit.setAttribute('aria-label', 'Sửa lần theo dõi');
                    edit.addEventListener('click', () => openProgressForm(entry));
                    const remove = make('button', '', '🗑');
                    remove.type = 'button'; remove.setAttribute('aria-label', 'Xoá lần theo dõi');
                    remove.addEventListener('click', () => {
                        if (value.linkedRecordId || !window.confirm('Xoá lần theo dõi này?')) return;
                        if (editingId === entry.id) closeProgressForm();
                        patchProgress(progressEntries(value).filter(item => item.id !== entry.id));
                    });
                    actions.append(edit, remove);
                    content.append(actions);
                }
                row.append(time, content);
                list.append(row);
            }
            details.append(list);
            return details;
        });
        timeline.replaceChildren(...nodes);
        if (!nodes.length) timeline.append(make('p', 'wd-pop-progress-empty', 'Chưa có lần theo dõi.'));
    }
    progressSection.append(progressHeading, addProgress, formHost, timeline);
    patientFields.append(progressSection);
    patientTab.append(patientFields);
    const positionSection = make('div', 'wd-pop-position');
    const positionBody = make('div', 'wd-pop-position-body');
    field(positionBody, 'Tên giường', 'name');
    const coordinates = new Map();
    for (const [key, label, dimension, span] of [['row', 'Hàng', 'bedRows', 'h'], ['col', 'Cột', 'bedCols', 'w']]) {
        const row = make('div', 'wd-pop-coordinate');
        row.append(make('span', '', label));
        const minus = make('button', '', '−');
        const number = make('output', 'wd-pop-coordinate-value');
        const plus = make('button', '', '+');
        for (const [button, delta, verb] of [[minus, -1, 'Giảm'], [plus, 1, 'Tăng']]) {
            button.type = 'button';
            button.setAttribute('aria-label', `${verb} ${label.toLowerCase()}`);
            button.addEventListener('click', () => {
                const limit = Math.max(0, (Number(dims[dimension]) || 1) - (Number(value[span]) || 1));
                const next = Math.max(0, Math.min(limit, (Number(value[key]) || 0) + delta));
                if (next !== value[key]) { send(key, next); render(); }
            });
        }
        row.append(minus, number, plus);
        positionBody.append(row);
        coordinates.set(key, { number, minus, plus, dimension, span });
    }
    function positionButtons(label, choices, action) {
        const group = make('fieldset', 'wd-pop-group');
        group.append(make('legend', '', label));
        const row = make('div', 'wd-pop-chips');
        const buttons = choices.map(([id, caption, aria]) => {
            const button = make('button', 'wd-pop-chip', caption);
            button.type = 'button';
            if (aria) button.setAttribute('aria-label', aria);
            button.addEventListener('click', () => action(id));
            row.append(button);
            return [id, button];
        });
        group.append(row);
        positionBody.append(group);
        return buttons;
    }
    const directions = positionButtons('Hướng', [['up', '↑', 'Hướng lên'], ['right', '→', 'Hướng sang phải'], ['down', '↓', 'Hướng xuống'], ['left', '←', 'Hướng sang trái']], dir => { send('dir', dir); render(); });
    const sizes = positionButtons('Cỡ', [['1x1', '1×1'], ['2x1', '2×1 ngang'], ['1x2', '1×2 dọc']], size => {
        const [w, h] = size.split('x').map(Number);
        Object.assign(value, { w, h });
        onChange?.({ w, h });
        render();
    });
    const swapLabel = make('label', 'wd-pop-field');
    swapLabel.append(make('span', '', 'Đổi chỗ với…'));
    const swap = make('select', 'wd-pop-input');
    swap.addEventListener('change', () => {
        if (swap.value) onChange?.({ swapWith: swap.value });
        swap.value = '';
    });
    swapLabel.append(swap);
    positionBody.append(swapLabel);
    positionSection.append(positionBody);
    const tabButtons = new Map();
    for (const [id, label, content] of [['patient', 'Bệnh nhân', patientTab], ['position', 'Vị trí', positionSection]]) {
        const button = make('button', 'wd-pop-tab', label);
        button.type = 'button';
        button.setAttribute('role', 'tab');
        content.setAttribute('role', 'tabpanel');
        button.addEventListener('click', () => selectTab(id));
        tabs.append(button);
        body.append(content);
        tabButtons.set(id, { button, content });
    }
    function selectTab(id, remember = true) {
        activeTab = id;
        for (const [key, item] of tabButtons) {
            item.button.setAttribute('aria-selected', String(key === id));
            item.content.hidden = key !== id;
        }
        if (id === 'patient') for (const input of inputs.values()) if (input.tagName === 'TEXTAREA') resizeTextarea(input);
        if (remember) try { localStorage.setItem('wd-pop-tab', id); } catch (_) { /* Storage may be unavailable. */ }
        position();
    }
    const footer = make('footer', 'wd-pop-footer');
    const full = make('button', 'wd-pop-full', 'Hồ sơ đầy đủ');
    full.type = 'button';
    full.addEventListener('click', () => { close(); onOpenFull?.(); });
    footer.append(full);
    function saveNext() {
        diagnosis.blur();
        for (const key of [...pending.keys()]) flush(key);
        onSaveNext?.();
    }
    if (onSaveNext) {
        const next = make('button', 'wd-pop-save-next', 'Lưu & sang giường kế →');
        next.type = 'button';
        next.addEventListener('click', saveNext);
        footer.append(next);
    }
    panel.append(header, tabs, body, footer);
    overlay.append(panel);
    document.body.append(overlay);

    function render() {
        title.textContent = `Giường ${value.name?.trim() || '—'}`;
        subtitle.textContent = `${roomName || 'Phòng'} · H${(Number(value.row) || 0) + 1}·C${(Number(value.col) || 0) + 1}`;
        avatar.replaceChildren();
        if (value.occupied && value.patientName?.trim()) avatar.textContent = Array.from(value.patientName.trim())[0].toLocaleUpperCase();
        else { const icon = make('i', 'fa-solid fa-bed'); icon.setAttribute('aria-hidden', 'true'); avatar.append(icon); }
        panel.dataset.status = value.occupied ? (value.status || 'stable') : 'empty';
        const days = calcHospitalDays(value.admitDate);
        daysLabel.textContent = days.valid ? `Nằm ${days.days} ngày` : '';
        renderProgress();
        suggestionSelect.disabled = !!value.linkedRecordId;
        toggle.checked = !!value.occupied;
        toggle.disabled = !!value.linkedRecordId;
        linkedNote.hidden = !value.linkedRecordId;
        patientFields.hidden = !value.occupied;
        for (const [key, input] of inputs) {
            if (document.activeElement !== input && !pending.has(key)) input.value = value[key] ?? '';
            input.readOnly = key !== 'name' && !!value.linkedRecordId;
            if (input.tagName === 'TEXTAREA') resizeTextarea(input);
        }
        for (const [key, buttons] of groups) for (const [id, button] of buttons) {
            button.setAttribute('aria-pressed', String((value[key] ?? '') === id));
            button.disabled = !!value.linkedRecordId;
        }
        for (const [key, control] of coordinates) {
            const current = Number(value[key]) || 0;
            const limit = Math.max(0, (Number(dims[control.dimension]) || 1) - (Number(value[control.span]) || 1));
            control.number.textContent = String(current + 1);
            control.minus.disabled = current <= 0;
            control.plus.disabled = current >= limit;
        }
        for (const [id, button] of directions) button.setAttribute('aria-pressed', String((value.dir || 'up') === id));
        for (const [id, button] of sizes) button.setAttribute('aria-pressed', String(`${value.w || 1}x${value.h || 1}` === id));
        swap.replaceChildren();
        const placeholder = make('option', '', 'Chọn giường');
        placeholder.value = '';
        swap.append(placeholder);
        for (const other of beds) if (other.id !== value.id) {
            const option = make('option', '', other.name || 'Giường chưa đặt tên');
            option.value = other.id;
            swap.append(option);
        }
        swap.disabled = swap.options.length === 1;
    }
    const initialRect = typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : anchor;
    let anchorElement = typeof anchor.getBoundingClientRect === 'function' ? anchor : null;
    if (!anchorElement && document.elementsFromPoint) {
        const candidates = document.elementsFromPoint(initialRect.left + initialRect.width / 2, initialRect.top + initialRect.height / 2);
        for (let candidate of candidates) {
            while (candidate && candidate !== document.body) {
                const rect = candidate.getBoundingClientRect();
                if (Math.abs(rect.left - initialRect.left) < 2 && Math.abs(rect.top - initialRect.top) < 2 && Math.abs(rect.width - initialRect.width) < 2 && Math.abs(rect.height - initialRect.height) < 2) { anchorElement = candidate; break; }
                candidate = candidate.parentElement;
            }
            if (anchorElement) break;
        }
    }
    function position() {
        if (window.innerWidth < 720) {
            panel.style.removeProperty('left'); panel.style.removeProperty('top');
            panel.style.visibility = '';
            panel.removeAttribute('data-side');
            return;
        }
        const anchor = anchorElement?.isConnected ? anchorElement.getBoundingClientRect() : initialRect;
        const gap = 12, margin = 10;
        const width = panel.offsetWidth, height = panel.offsetHeight;
        let side = 'right', left = anchor.right + gap, top = anchor.top + anchor.height / 2 - height / 2;
        if (left + width > window.innerWidth - margin) {
            if (anchor.left - gap - width >= margin) { side = 'left'; left = anchor.left - gap - width; }
            else if (anchor.bottom + gap + height <= window.innerHeight - margin) { side = 'below'; left = anchor.left + anchor.width / 2 - width / 2; top = anchor.bottom + gap; }
            else if (anchor.top - gap - height >= margin) { side = 'above'; left = anchor.left + anchor.width / 2 - width / 2; top = anchor.top - gap - height; }
            else { panel.style.visibility = 'hidden'; return; }
        }
        panel.style.visibility = '';
        left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
        top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
        panel.style.left = `${left}px`;
        panel.style.top = `${top}px`;
        panel.style.setProperty('--wd-pop-arrow', `${side === 'below' || side === 'above' ? Math.max(8, Math.min(width - 8, anchor.left + anchor.width / 2 - left)) : Math.max(8, Math.min(height - 8, anchor.top + anchor.height / 2 - top))}px`);
        panel.dataset.side = side;
    }
    function keydown(event) {
        if (event.key === 'Escape') { event.preventDefault(); close(); return; }
        if (onSaveNext && event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && (event.target === inputs.get('patientName') || event.target === diagnosis) && !event.isComposing) { event.preventDefault(); saveNext(); return; }
        const target = event.target;
        const editing = target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '');
        if (!editing && !event.ctrlKey && !event.altKey && !event.metaKey && !value.linkedRecordId && value.occupied) {
            const status = { '1': 'stable', '2': 'watch', '3': 'critical', '4': 'discharge' }[event.key];
            const gender = { m: 'male', f: 'female' }[event.key.toLowerCase()];
            if (status || gender) { event.preventDefault(); send(status ? 'status' : 'gender', status || gender); render(); return; }
        }
        const callback = (event.altKey && event.key === 'ArrowLeft') || event.key === 'PageUp' ? onPrev : (event.altKey && event.key === 'ArrowRight') || event.key === 'PageDown' ? onNext : null;
        if (callback) { event.preventDefault(); for (const key of [...pending.keys()]) flush(key); callback(); }
    }
    function outside(event) { if (!panel.contains(event.target)) close(); }
    function close() {
        if (closed) return;
        if (!discardForm()) return;
        closed = true;
        for (const key of [...pending.keys()]) flush(key);
        document.removeEventListener('pointerdown', outside);
        document.removeEventListener('keydown', keydown);
        window.removeEventListener('resize', position);
        document.removeEventListener('scroll', position, true);
        overlay.remove();
        if (currentPopover === api) currentPopover = null;
        if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus();
        onClose?.();
    }
    const api = { close, update(next) { if (!closed) { const scrollTop = body.scrollTop; const changed = next.id !== value.id; if (changed) { closeProgressForm(); dayStates.clear(); for (const key of [...pending.keys()]) flush(key); for (const [key, input] of inputs) input.value = next[key] ?? ''; } value = { ...next }; render(); body.scrollTop = scrollTop; position(); } }, focusPatientName(text) {
        if (closed) return null;
        selectTab('patient');
        if (!value.occupied) { send('occupied', true); render(); position(); }
        const input = inputs.get('patientName');
        if (text !== undefined && !input.readOnly) {
            const entry = pending.get('patientName');
            if (entry) { clearTimeout(entry.timer); pending.delete('patientName'); }
            input.value = String(text);
            send('patientName', input.value);
        }
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        return input;
    } };
    currentPopover = api;
    closeButton.addEventListener('click', close);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keydown);
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
    render();
    const focusProgress = focusSection === 'progress';
    selectTab(focusProgress ? 'patient' : activeTab, !focusProgress);
    if (focusProgress) {
        for (const details of timeline.querySelectorAll('details')) details.open = true;
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (closed) return;
            position();
            const scroller = progressSection.closest('.wd-pop-body');
            if (scroller) scroller.scrollTop += progressSection.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
        }));
    }
    position();
    if (window.innerWidth >= 720 && !focusProgress) tabButtons.get(activeTab).button.focus();
    return api;
}
