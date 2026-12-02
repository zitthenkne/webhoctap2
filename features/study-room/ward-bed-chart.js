import { calcHospitalDays, progressEntries, groupProgressByDay, newProgressEntry, vitalFlags, STATUS_LABELS } from '../medical-record/ward-logic.js';
import * as store from '../medical-record/ward-store.js';

    let transferOpen = false;
let currentChart;
const vitalLabels = { m: 'M', ha: 'HA', t: 'T', nt: 'NT', spo2: 'SpO2' };
const flagDefs = store.FLAG_DEFS || [
    { key: 'isolation', label: 'Cách ly', icon: 'fa-shield-virus', color: '#7a6fb0', bg: '#efeaff' },
    { key: 'fall', label: 'Nguy cơ té', icon: 'fa-person-falling', color: '#c98a1b', bg: '#fff3d6' },
    { key: 'allergy', label: 'Dị ứng', icon: 'fa-hand-dots', color: '#d9506a', bg: '#ffe4ea' },
    { key: 'npo', label: 'Nhịn ăn', icon: 'fa-utensils', color: '#3b82c4', bg: '#e6f1fb' },
    { key: 'dnr', label: 'DNR', icon: 'fa-heart-crack', color: '#54414b', bg: '#f3e9ee' }
];
const node = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
};
const localNow = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const displayDate = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';
const parseDate = text => {
    if (!text) return '';
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
    if (!m) return null;
    const iso = `${m[3]}-${m[2]}-${m[1]}`, d = new Date(`${iso}T12:00:00`);
    return Number.isNaN(d.getTime()) || d.getFullYear() !== +m[3] || d.getMonth() + 1 !== +m[2] || d.getDate() !== +m[1] ? null : iso;
};

export function openBedChart({ bed, boardId, roomId, roomName, beds = [], rooms = [], onChange, onDischarge, onTransfer, onOpenFull, onPrev, onNext, onClose, focus = null }) {
    currentChart?.close();
    if (currentChart) return currentChart;
    if (!document.querySelector('link[data-wd-chart-style]')) {
        const link = node('link');
        link.rel = 'stylesheet'; link.href = new URL('./ward-bed-chart.css', import.meta.url).href;
        link.dataset.wdChartStyle = ''; document.head.append(link);
    }
    const previousFocus = document.activeElement;
    let value = { ...bed }, bedList = beds, closed = false, confirming = false, targetRoom = String(roomId || ''), syncState = '';
    let editing = null, formOpen = focus === 'add-progress', activeTab = focus === 'progress' || focus === 'add-progress' ? 'progress' : 'overview', dirty = false, taskDue = 'today';
    const overlay = node('div', 'wd-chart-overlay');
    const panel = node('section', 'wd-chart');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', `Hồ sơ giường ${bed.name || ''}`); panel.tabIndex = -1;
    const handle = node('div', 'wd-chart-handle'); handle.setAttribute('aria-hidden', 'true');
    const header = node('header', 'wd-chart-header');
    const body = node('div', 'wd-chart-body');
    const footer = node('footer', 'wd-chart-footer');
    const sync = node('div', 'wd-chart-sync'); sync.setAttribute('aria-live', 'polite');
    panel.append(handle, header, body, footer); overlay.append(panel); document.body.append(overlay);
    const button = (label, action, cls = '') => {
        const el = node('button', cls, label); el.type = 'button'; el.addEventListener('click', action); return el;
    };
    const field = (label, input) => {
        const wrap = node('label', 'wd-chart-field'); wrap.append(node('span', '', label), input); return wrap;
    };
    const input = (type, val = '') => {
        const el = node('input', 'wd-chart-input'); el.type = type; el.value = val ?? ''; return el;
    };
    const dateInput = iso => {
        const el = input('text', displayDate(iso)); el.inputMode = 'numeric'; el.placeholder = 'dd/mm/yyyy'; el.maxLength = 10;
        el.addEventListener('input', () => { const digits = el.value.replace(/\D/g, '').slice(0, 8); el.value = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/'); el.setCustomValidity(el.value && parseDate(el.value) === null ? 'Ngày không hợp lệ' : ''); });
        return el;
    };
    const textarea = (val = '') => {
        const el = node('textarea', 'wd-chart-input'); el.value = val || ''; el.rows = 2;
        const resize = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; };
        el.addEventListener('input', resize); requestAnimationFrame(resize); return el;
    };
    const change = patch => { value = { ...value, ...patch }; onChange?.(patch); };
    const discard = () => !dirty || window.confirm('Còn thay đổi chưa lưu. Bỏ thay đổi?');
    const draftKey = () => `ward-progress-draft:${boardId}:${roomId}:${value.id}`;
    const readDraft = () => { try { return JSON.parse(localStorage.getItem(draftKey()) || 'null'); } catch (_) { return null; } };
    const clearDraft = () => { try { localStorage.removeItem(draftKey()); } catch (_) {} };
    const navigate = callback => { if (callback && discard()) { dirty = false; callback(); } };
    const syncHandler = event => {
        if (String(event.detail?.id) !== String(boardId)) return;
        syncState = event.detail.state; sync.replaceChildren();
        sync.append(node('span', '', ({ saving: 'Đang lưu…', local: '✓ Đã lưu', synced: '✓ Đã lưu', error: 'Lỗi đồng bộ' })[syncState] || ''));
        if (syncState === 'error') sync.append(button('Thử lại', () => { store.retrySync(boardId).catch(() => {}); }, 'wd-chart-small'));
    };
    window.addEventListener('ward-sync', syncHandler);
    const initialSync = store.getSyncState?.(boardId);
    if (initialSync) syncHandler({ detail: { id: boardId, ...initialSync } });
    const close = () => {
        if (closed) return;
        if (!discard()) return;
        closed = true; window.removeEventListener('ward-sync', syncHandler);
        document.removeEventListener('keydown', keydown); overlay.remove();
        if (currentChart?.close === close) currentChart = null;
        if (previousFocus?.isConnected) previousFocus.focus();
        onClose?.();
    };
    const keydown = event => {
        if (event.key === 'Escape') { event.preventDefault(); close(); return; }
        if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !event.target.closest('input, textarea, select, [contenteditable], [role="tablist"]')) {
            const callback = event.key === 'ArrowLeft' ? onPrev : onNext;
            if (callback) { event.preventDefault(); navigate(callback); } return;
        }
        if (event.key !== 'Tab') return;
        const items = [...panel.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')].filter(el => el.getClientRects().length);
        if (!items.length) { event.preventDefault(); panel.focus(); return; }
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keydown);
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    let startY = null;
    handle.addEventListener('touchstart', event => { startY = event.touches[0]?.clientY ?? null; }, { passive: true });
    handle.addEventListener('touchend', event => {
        if (startY != null && matchMedia('(max-width: 719px)').matches && event.changedTouches[0]?.clientY - startY > 120) close();
        startY = null;
    }, { passive: true });
    let touchStart = null;
    body.addEventListener('touchstart', event => { if (event.touches.length === 1) touchStart = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }, { passive: true });
    body.addEventListener('touchend', event => {
        const end = event.changedTouches[0];
        if (touchStart && end && !event.target.closest('input, textarea, select, button')) {
            const dx = end.clientX - touchStart.x, dy = end.clientY - touchStart.y;
            if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.5) navigate(dx > 0 ? onPrev : onNext);
        }
        touchStart = null;
    }, { passive: true });

    function render() {
        const scroll = body.scrollTop;
        header.replaceChildren(); body.replaceChildren(); footer.replaceChildren();
        panel.setAttribute('aria-label', `Hồ sơ giường ${value.name || ''}`);
        const top = node('div', 'wd-chart-heading');
        const heading = node('div', 'wd-chart-heading-text');
        heading.append(node('div', 'wd-chart-room', roomName || ''), node('h2', 'wd-chart-title', value.name || 'Giường'), sync);
        const nav = node('div', 'wd-chart-nav');
        const demographics = [value.age !== '' && value.age != null ? `${value.age} tuổi` : '', value.gender === 'male' ? 'Nam' : value.gender === 'female' ? 'Nữ' : ''].filter(Boolean).join(' · ');
        const days = calcHospitalDays(value.admitDate);
        if (value.occupied) {
            const iconButton = (icon, label, action) => { const b = button('', action, 'wd-chart-small wd-chart-icon'); b.title = label; b.setAttribute('aria-label', label); const i = node('i', `fa-solid ${icon}`); i.setAttribute('aria-hidden', 'true'); b.append(i); return b; };
            nav.append(iconButton('fa-copy', 'Sao chép tóm tắt', async () => { const text = [value.patientName || 'Chưa có tên', demographics, value.name, days.valid ? `Ngày ${days.dayOrdinal}` : '', value.diagnosis ? `Chẩn đoán: ${value.diagnosis}` : '', value.status ? `Tình trạng: ${STATUS_LABELS[value.status] || value.status}` : ''].filter(Boolean).join(' · '); try { await navigator.clipboard.writeText(text); } catch (_) { window.prompt('Sao chép tóm tắt', text); } }));
            const examined = progressEntries(value).some(entry => String(entry.dt || '').slice(0, 10) === localNow().slice(0, 10));
            const exam = iconButton('fa-stethoscope', 'Đã khám hôm nay', () => { if (!examined) { change({ progressLog: [...progressEntries(value), newProgressEntry({ note: 'Đã khám hôm nay' })] }); render(); } }); exam.classList.toggle('is-examined', examined); exam.setAttribute('aria-pressed', String(examined)); nav.append(exam);
        }
        for (const [label, aria, callback] of [['◀', 'Giường trước', onPrev], ['▶', 'Giường sau', onNext]]) {
            const b = button(label, () => navigate(callback), 'wd-chart-small wd-chart-icon'); b.setAttribute('aria-label', aria); b.title = aria; b.disabled = !callback; nav.append(b);
        }
        const x = button('✕', close, 'wd-chart-small wd-chart-icon'); x.setAttribute('aria-label', 'Đóng'); x.title = 'Đóng'; nav.append(x);
        top.append(heading, nav); header.append(top);
        if (!value.occupied) { renderAdmission(); return; }
        const details = node('div', 'wd-chart-patient');
        const avatar = node('span', `wd-chart-avatar is-${value.gender || 'other'}`, (value.patientName || '?').trim().split(/\s+/).slice(-2).map(part => part[0]).join('').toLocaleUpperCase()); avatar.setAttribute('aria-hidden', 'true');
        details.append(avatar, node('strong', '', value.patientName || 'Chưa có tên'));
        if (demographics) details.append(node('span', '', demographics));
        if (days.valid) { const badge = node('span', 'wd-chart-day', `Ngày ${days.dayOrdinal}`); badge.title = `Vào viện ${displayDate(value.admitDate)}`; details.append(badge); }
        header.append(details);
        const statuses = node('div', 'wd-chart-status');
        for (const [key, label] of Object.entries(STATUS_LABELS)) {
            const b = button(label, () => { if (!discard()) return; dirty = false; change({ status: key }); render(); }, `wd-chart-small is-${key}`);
            b.setAttribute('aria-pressed', String(value.status === key)); statuses.append(b);
        }
        header.append(statuses);
        const flags = node('div', 'wd-chart-flags');
        for (const def of flagDefs) {
            const enabled = (value.flags || []).includes(def.key);
            const b = button('', () => {
                const next = store.toggleFlag?.(value, def.key) || { ...value, flags: enabled ? (value.flags || []).filter(key => key !== def.key) : [...(value.flags || []), def.key] };
                change({ flags: next.flags }); render();
            }, 'wd-chart-flag');
            b.setAttribute('aria-pressed', String(enabled)); b.style.setProperty('--flag-color', def.color); b.style.setProperty('--flag-bg', def.bg);
            const icon = node('i', `fa-solid ${def.icon}`); icon.setAttribute('aria-hidden', 'true'); b.append(icon, node('span', '', def.label)); flags.append(b);
        }
        header.append(flags);
        const tabs = node('div', 'wd-chart-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Hồ sơ giường');
        const remaining = (value.tasks || []).filter(task => !task.done).length;
        const tabDefs = [['overview', `Tổng quan${remaining ? ` · ${remaining}` : ''}`], ['progress', 'Diễn tiến'], ['vitals', 'Sinh hiệu']];
        for (const [id, label] of tabDefs) {
            const tab = button(label, () => selectTab(id), 'wd-chart-tab');
            tab.id = `wd-chart-tab-${id}`; tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', String(activeTab === id)); tab.setAttribute('aria-controls', 'wd-chart-tabpanel'); tab.tabIndex = activeTab === id ? 0 : -1;
            tab.addEventListener('keydown', event => {
                const index = tabDefs.findIndex(item => item[0] === id);
                const next = event.key === 'ArrowRight' ? (index + 1) % tabDefs.length : event.key === 'ArrowLeft' ? (index + tabDefs.length - 1) % tabDefs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabDefs.length - 1 : -1;
                if (next < 0) return; event.preventDefault(); if (selectTab(tabDefs[next][0])) header.querySelector(`#wd-chart-tab-${tabDefs[next][0]}`)?.focus();
            });
            tabs.append(tab);
        }
        header.append(tabs);
        body.id = 'wd-chart-tabpanel'; body.setAttribute('role', 'tabpanel'); body.setAttribute('aria-labelledby', `wd-chart-tab-${activeTab}`);
        if (activeTab !== 'overview') { renderProgress(activeTab === 'vitals'); renderFooter(); body.scrollTop = scroll; return; }
        const patient = node('section', 'wd-chart-section');
        const admin = node('div', 'wd-chart-group'), clinical = node('div', 'wd-chart-group'), notes = node('div', 'wd-chart-group');
        admin.append(node('h3', '', 'Hành chính')); clinical.append(node('h3', '', 'Lâm sàng')); notes.append(node('h3', '', 'Ghi chú'));
        const date = dateInput(String(value.admitDate || '').slice(0, 10));
        const dateWrap = field('Ngày nhập viện', date), dateActions = node('div', 'wd-chart-date-actions');
        const updateDate = () => { const iso = parseDate(date.value); if (iso === null) { date.reportValidity(); return; } if (!discard()) { date.value = displayDate(String(value.admitDate || '').slice(0, 10)); return; } dirty = false; change({ admitDate: iso }); render(); };
        date.addEventListener('change', updateDate);
        for (const [label, offset] of [['Hôm nay', 0], ['Hôm qua', 1], ['2 ngày trước', 2]]) dateActions.append(button(label, () => { const d = new Date(); d.setDate(d.getDate() - offset); date.value = displayDate(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)); date.setCustomValidity(''); updateDate(); }, 'wd-chart-small'));
        if (days.valid) dateActions.append(node('span', 'wd-chart-day', `Ngày ${days.dayOrdinal}`));
        admin.append(dateWrap, dateActions, node('span', '', demographics || 'Chưa có tuổi / giới'));
        for (const [key, label] of [['admitReason', 'Lý do vào viện'], ['history', 'Bệnh sử'], ['diagnosis', 'Chẩn đoán']]) {
            const el = key === 'diagnosis' ? input('text', value[key]) : textarea(value[key]); const wrap = field(label, el);
            if (key === 'diagnosis') { const list = node('datalist'); list.id = 'wd-chart-diagnoses'; const board = store.getBoard?.(boardId) || { rooms }; for (const text of store.diagnosisSuggestions?.(board, 8) || []) { const option = node('option'); option.value = text; list.append(option); } el.setAttribute('list', list.id); patient.append(list); }
            let timer; const save = () => { clearTimeout(timer); if (el.value !== (value[key] || '')) change({ [key]: el.value }); };
            el.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(save, 600); }); el.addEventListener('blur', save);
            clinical.append(wrap);
        }
        const note = textarea(value.notes || ''); let noteTimer; const saveNote = () => { clearTimeout(noteTimer); if (note.value !== (value.notes || '')) change({ notes: note.value }); }; note.addEventListener('input', () => { clearTimeout(noteTimer); noteTimer = setTimeout(saveNote, 600); }); note.addEventListener('blur', saveNote); notes.append(field('Ghi chú', note)); patient.append(admin, clinical, notes);
        const tasks = node('div', 'wd-chart-group wd-chart-tasks'); tasks.append(node('h3', '', 'Việc cần làm'));
        const taskInput = input('text'); taskInput.placeholder = 'Thêm việc (Enter)…'; taskInput.setAttribute('aria-label', 'Thêm việc'); tasks.append(taskInput);
        const dueChoices = node('div', 'wd-chart-task-choices');
        for (const [key, label] of [['today', 'Hôm nay'], ['tomorrow', 'Ngày mai'], ['none', 'Không hạn']]) {
            const b = button(label, () => { taskDue = key; for (const choice of dueChoices.children) choice.setAttribute('aria-pressed', String(choice === b)); }, 'wd-chart-task-choice');
            b.setAttribute('aria-pressed', String(taskDue === key)); dueChoices.append(b);
        }
        tasks.append(dueChoices);
        taskInput.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault(); const text = taskInput.value.trim(); if (!text) return;
            const date = new Date(); if (taskDue === 'tomorrow') date.setDate(date.getDate() + 1);
            const due = taskDue === 'none' ? null : new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
            const next = store.addTask?.(value, { text, due }) || { ...value, tasks: [...(value.tasks || []), { id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`, text, due, done: false, createdAt: new Date().toISOString() }] };
            change({ tasks: next.tasks }); render(); body.querySelector('.wd-chart-tasks input')?.focus();
        });
        const list = node('div', 'wd-chart-task-list'), today = localNow().slice(0, 10);
        for (const task of value.tasks || []) {
            const row = node('div', `wd-chart-task${task.done ? ' is-done' : ''}`);
            const check = node('input', 'wd-chart-task-check'); check.type = 'checkbox'; check.checked = Boolean(task.done); check.setAttribute('aria-label', `Hoàn thành ${task.text}`);
            check.addEventListener('change', () => { const next = store.toggleTask?.(value, task.id) || { ...value, tasks: (value.tasks || []).map(item => item.id === task.id ? { ...item, done: !item.done } : item) }; change({ tasks: next.tasks }); render(); });
            row.append(check, node('span', 'wd-chart-task-text', task.text));
            if (task.due) row.append(node('span', `wd-chart-task-due${task.due < today && !task.done ? ' is-overdue' : task.due === today ? ' is-today' : ''}`, task.due === today ? 'Hôm nay' : displayDate(task.due)));
            const remove = button('', () => { const next = store.removeTask?.(value, task.id) || { ...value, tasks: (value.tasks || []).filter(item => item.id !== task.id) }; change({ tasks: next.tasks }); render(); }, 'wd-chart-task-remove');
            remove.setAttribute('aria-label', `Xóa ${task.text}`); const icon = node('i', 'fa-solid fa-xmark'); icon.setAttribute('aria-hidden', 'true'); remove.append(icon); row.append(remove); list.append(row);
        }
        tasks.append(list); patient.append(tasks);
        body.append(patient);
        renderFooter(); body.scrollTop = scroll;
    }
    function selectTab(id) { if (id === activeTab) return true; if (!discard()) return false; dirty = false; activeTab = id; render(); return true; }
    function renderAdmission() {
        const form = node('form', 'wd-chart-section wd-chart-admission');
        form.append(node('h3', '', 'Nhận bệnh nhân'));
        const name = input('text'), age = input('number'), date = dateInput(localNow().slice(0, 10));
        name.autocomplete = 'name'; age.min = '0'; age.placeholder = 'Tuổi hoặc năm sinh';
        const gender = node('select', 'wd-chart-input');
        for (const [val, label] of [['', 'Chọn giới'], ['male', 'Nam'], ['female', 'Nữ']]) { const option = node('option', '', label); option.value = val; gender.append(option); }
        const nameWrap = field('Họ tên', name), genderWrap = field('Giới', gender), nameError = node('small', 'wd-chart-error'), genderError = node('small', 'wd-chart-error');
        nameWrap.append(nameError); genderWrap.append(genderError);
        const validate = () => { nameError.textContent = name.value.trim() ? '' : 'Nhập họ tên'; genderError.textContent = gender.value ? '' : 'Chọn giới'; name.setAttribute('aria-invalid', String(!name.value.trim())); gender.setAttribute('aria-invalid', String(!gender.value)); return Boolean(name.value.trim() && gender.value); };
        name.addEventListener('blur', validate); gender.addEventListener('change', validate);
        form.append(nameWrap, field('Tuổi hoặc năm sinh', age), genderWrap, field('Ngày nhập viện', date));
        const quick = node('div', 'wd-chart-date-actions'); for (const [label, offset] of [['Hôm nay', 0], ['Hôm qua', 1], ['2 ngày trước', 2]]) quick.append(button(label, () => { const d = new Date(); d.setDate(d.getDate() - offset); date.value = displayDate(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)); date.setCustomValidity(''); dirty = true; updateDays(); }, 'wd-chart-small'));
        const dayLabel = node('span', 'wd-chart-day'); quick.append(dayLabel); const updateDays = () => { const days = calcHospitalDays(parseDate(date.value)); dayLabel.textContent = days.valid ? `Ngày ${days.dayOrdinal}` : ''; }; date.addEventListener('change', updateDays); updateDays(); form.append(quick);
        form.addEventListener('input', () => { dirty = true; }); form.addEventListener('change', () => { dirty = true; });
        const submit = node('button', 'wd-chart-primary', 'Nhận bệnh nhân'); submit.type = 'submit'; form.append(submit);
        form.addEventListener('submit', event => { event.preventDefault(); if (!validate() || parseDate(date.value) === null) return; const raw = age.value.trim(); const parsed = store.parseAge?.(raw) ?? (raw && Number.isInteger(Number(raw)) ? (Number(raw) > 150 ? new Date().getFullYear() - Number(raw) : Number(raw)) : null); if (raw && (parsed == null || parsed < 0 || parsed > 150)) { age.setCustomValidity('Tuổi hoặc năm sinh không hợp lệ'); age.reportValidity(); age.setCustomValidity(''); return; } dirty = false; change({ occupied: true, patientName: name.value.trim(), age: parsed ?? '', gender: gender.value, admitDate: parseDate(date.value) }); render(); });
        body.append(form);
    }
    function renderProgress(vitalsOnly = false) {
        const section = node('section', 'wd-chart-section wd-chart-progress'); section.tabIndex = -1;
        const title = node('div', 'wd-chart-section-heading'); title.append(node('h3', '', vitalsOnly ? 'Sinh hiệu' : 'Theo dõi diễn tiến'));
        if (!formOpen) title.append(button('Thêm diễn tiến', () => { formOpen = true; editing = null; render(); body.querySelector('[name="note"]')?.focus(); }, 'wd-chart-small'));
        section.append(title);
        if (vitalsOnly) {
            const recent = progressEntries(value).filter(entry => entry.vitals).slice(-5);
            const charts = node('div', 'wd-chart-sparklines');
            for (const [key, label] of Object.entries(vitalLabels)) {
                const points = recent.map(entry => Number.parseFloat(entry.vitals?.[key])).filter(Number.isFinite);
                if (!points.length) continue;
                const item = node('div', 'wd-chart-sparkline'); item.append(node('span', '', `${label} · ${points.at(-1)}`));
                const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 100 30'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `${label}: ${points.join(', ')}`);
                const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); const min = Math.min(...points), range = Math.max(...points) - min || 1;
                line.setAttribute('points', points.map((v, i) => `${points.length === 1 ? 50 : i * 96 / (points.length - 1) + 2},${27 - (v - min) / range * 24}`).join(' ')); svg.append(line); item.append(svg); charts.append(item);
            }
            if (charts.childNodes.length) section.append(charts);
        }
        if (formOpen || vitalsOnly) { const form = progressForm(); form.classList.toggle('is-sticky', !vitalsOnly); section.append(form); }
        const groups = groupProgressByDay(value);
        const undated = progressEntries(value).filter(entry => !/^\d{4}-\d{2}-\d{2}/.test(entry.dt || ''));
        if (undated.length) groups.push({ label: 'Chưa có ngày', entries: undated.reverse() });
        if (!groups.length) section.append(node('p', 'wd-chart-empty', 'Chưa có diễn tiến'));
        for (const group of groups) {
            const day = node('div', 'wd-chart-timeline-day');
            const iso = String(group.entries[0]?.dt || '').slice(0, 10), yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
            const yesterdayISO = new Date(yesterday.getTime() - yesterday.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
            const label = iso === localNow().slice(0, 10) ? 'Hôm nay' : iso === yesterdayISO ? 'Hôm qua' : displayDate(iso).slice(0, 5) || group.label;
            day.append(node('h4', '', label));
            for (const entry of group.entries) {
                const card = node('article', 'wd-chart-entry');
                const head = node('div', 'wd-chart-entry-head'); head.append(node('strong', '', entry.dt?.slice(11, 16) || '—'));
                const actions = node('div', 'wd-chart-actions');
                actions.append(button('Sửa', () => { editing = entry; formOpen = true; render(); body.querySelector('[name="note"]')?.focus(); }, 'wd-chart-small'), button('Xoá', () => { change({ progressLog: progressEntries(value).filter(item => item.id !== entry.id) }); render(); }, 'wd-chart-small'));
                head.append(actions); card.append(head);
                if (!vitalsOnly && entry.note) card.append(node('p', '', `Diễn tiến: ${entry.note}`));
                if (!vitalsOnly && entry.plan) card.append(node('p', '', `Xử trí: ${entry.plan}`));
                const chips = node('div', 'wd-chart-vitals'); const flags = vitalFlags(entry.vitals || {});
                for (const [key, label] of Object.entries(vitalLabels)) {
                    const v = entry.vitals?.[key]; if (v == null || v === '') continue;
                    const flag = flags[key]; chips.append(node('span', `wd-chart-vital${flag ? ' is-abnormal' : ''}`, `${label} ${v}${flag ? ` ${flag === 'high' ? '↑' : '↓'}` : ''}`));
                }
                card.append(chips); day.append(card);
            }
            section.append(day);
        }
        body.append(section);
    }
    function progressForm() {
        const form = node('form', 'wd-chart-progress-form');
        const draft = readDraft(); const initial = draft && (draft.editId || null) === (editing?.id || null) ? draft : editing;
        const dt = input('datetime-local', initial?.dt || localNow()); dt.required = true;
        const note = textarea(initial?.note), plan = textarea(initial?.plan); note.name = 'note';
        form.append(field('Thời gian', dt), field('Diễn tiến', note), field('Xử trí', plan));
        const soap = button('Mẫu S/O/A/P', () => { if (note.value.trim() && !confirm('Thay diễn tiến hiện tại bằng mẫu S/O/A/P?')) return; note.value = 'S: \nO: \nA: \nP: '; note.dispatchEvent(new Event('input', { bubbles: true })); note.focus(); }, 'wd-chart-small'); form.append(soap);
        const grid = node('div', 'wd-chart-vital-grid'), controls = {};
        const flagInputs = () => {
            const flags = vitalFlags(Object.fromEntries(Object.entries(controls).map(([key, el]) => [key, el.value])));
            for (const [key, el] of Object.entries(controls)) { el.classList.toggle('is-abnormal', Boolean(flags[key])); el.setAttribute('aria-invalid', String(Boolean(flags[key]))); }
        };
        const labels = { m: ['Mạch', 'l/ph'], ha: ['HA', 'mmHg'], t: ['Nhiệt', '°C'], nt: ['Nhịp thở', 'l/ph'], spo2: ['SpO₂', '%'] };
        for (const [key, [label, unit]] of Object.entries(labels)) {
            const el = input('text', initial?.vitals?.[key] ?? ''); el.inputMode = key === 'ha' ? 'text' : 'decimal'; controls[key] = el;
            el.addEventListener('input', flagInputs); const box = node('div', 'wd-chart-vital-control');
            if (key === 'ha') {
                el.type = 'hidden'; const [systolic = '', diastolic = ''] = el.value.split('/');
                const upper = input('text', systolic), lower = input('text', diastolic); upper.inputMode = lower.inputMode = 'numeric'; upper.setAttribute('aria-label', 'Huyết áp tâm thu'); lower.setAttribute('aria-label', 'Huyết áp tâm trương');
                const update = () => { el.value = upper.value || lower.value ? `${upper.value}/${lower.value}` : ''; flagInputs(); box.classList.toggle('is-abnormal', el.classList.contains('is-abnormal')); };
                upper.addEventListener('input', update); lower.addEventListener('input', update); box.append(el, upper, node('span', '', '/'), lower);
            } else box.append(el);
            box.append(node('span', '', unit)); grid.append(field(label, box));
        }
        form.append(grid); flagInputs();
        const saveDraft = () => { dirty = true; try { localStorage.setItem(draftKey(), JSON.stringify({ editId: editing?.id || null, dt: dt.value, note: note.value, plan: plan.value, vitals: Object.fromEntries(Object.entries(controls).map(([key, el]) => [key, el.value])) })); } catch (_) {} };
        form.addEventListener('input', saveDraft); form.addEventListener('change', saveDraft);
        const actions = node('div', 'wd-chart-actions');
        actions.append(button('Chép lần trước', () => {
            const latest = progressEntries(value).at(-1); if (!latest) return;
            plan.value = latest.plan || ''; plan.dispatchEvent(new Event('input'));
            for (const [key, el] of Object.entries(controls)) el.value = latest.vitals?.[key] ?? '';
            flagInputs(); saveDraft();
        }, 'wd-chart-small'));
        const save = node('button', 'wd-chart-primary', editing ? 'Lưu thay đổi' : 'Lưu diễn tiến'); save.type = 'submit';
        actions.append(button('Huỷ', () => { if (!discard()) return; dirty = false; formOpen = false; editing = null; render(); }, 'wd-chart-small'), save); form.append(actions);
        form.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); } });
        form.addEventListener('submit', event => {
            event.preventDefault();
            const vitals = Object.fromEntries(Object.entries(controls).map(([key, el]) => [key, el.value.trim()]));
            const data = { dt: dt.value, note: note.value.trim(), plan: plan.value.trim(), vitals: Object.values(vitals).some(Boolean) ? vitals : null };
            const log = progressEntries(value);
            if (editing) { const index = log.findIndex(item => item.id === editing.id); if (index !== -1) log[index] = { ...log[index], ...data }; }
            else log.push(newProgressEntry(data));
            clearDraft(); dirty = false; formOpen = false; editing = null; change({ progressLog: log }); render();
        });
        return form;
    }
    function renderFooter() {
        const transfer = node('div', 'wd-chart-transfer');
        const availableRooms = rooms.length ? rooms : [{ id: roomId, name: roomName, beds: bedList }];
        const roomSelect = node('select', 'wd-chart-input'); roomSelect.setAttribute('aria-label', 'Chọn phòng');
        for (const item of availableRooms) { const option = node('option', '', item.name || 'Phòng'); option.value = item.id; roomSelect.append(option); }
        roomSelect.value = targetRoom;
        roomSelect.addEventListener('change', () => { targetRoom = roomSelect.value; renderFooterOnly(); });
        if (availableRooms.length > 1) transfer.append(roomSelect);
        const targets = (String(targetRoom) === String(roomId) ? bedList : availableRooms.find(item => String(item.id) === targetRoom)?.beds || []).filter(item => !item.occupied && String(item.id) !== String(value.id));
        if (!targets.length) transfer.append(node('span', 'wd-chart-empty', 'Không còn giường trống trong phòng'));
        const select = node('select', 'wd-chart-input'); select.setAttribute('aria-label', 'Chọn giường trống');
        const placeholder = node('option', '', 'Chọn giường trống'); placeholder.value = ''; select.append(placeholder);
        for (const target of targets) { const option = node('option', '', target.name || 'Giường'); option.value = target.id; select.append(option); }
        const move = button('Chuyển giường', () => { if (select.value) onTransfer?.(select.value, targetRoom); }); move.disabled = !onTransfer || select.options.length === 1;
        transfer.append(select, move, button('Hủy', () => { transferOpen = false; renderFooterOnly(); }));
        if (transferOpen && !confirming) footer.append(transfer);
        const actions = node('div', 'wd-chart-footer-actions');
        const discharge = button('Xuất viện', () => { confirming = true; renderFooterOnly(); }); discharge.disabled = !onDischarge;
        const full = button('Hồ sơ đầy đủ', () => { if (discard()) { dirty = false; onOpenFull?.(); } }, 'wd-chart-primary'); full.disabled = !onOpenFull;
        if (confirming) {
            const days = calcHospitalDays(value.admitDate);
            actions.append(node('span', '', `Xuất viện ${value.patientName || 'Chưa có tên'} · ${value.name || 'Giường'} · ${days.valid ? `Ngày ${days.dayOrdinal}` : 'Chưa rõ ngày nhập'} · ${value.diagnosis || 'Chưa có chẩn đoán'}?`), button('Hủy', () => { confirming = false; renderFooterOnly(); }), button('Xuất viện', () => { if (!discard()) return; dirty = false; confirming = false; store.recordDischarge(boardId, roomId, value); onDischarge?.(); }, 'wd-chart-primary'));
        } else actions.append(button('Chuyển', () => { transferOpen = !transferOpen; renderFooterOnly(); }), discharge, full);
        footer.append(actions);
    }
    function renderFooterOnly() { footer.replaceChildren(); renderFooter(); }
    render();
    const api = { close, update(nextBed, nextBeds = bedList) { value = { ...nextBed }; bedList = nextBeds; editing = null; render(); } };
    currentChart = api;
    requestAnimationFrame(() => {
        if (closed) return;
        if (focus === 'add-progress' && value.occupied) { body.querySelector('.wd-chart-progress')?.scrollIntoView({ block: 'start' }); body.querySelector('[name="note"]')?.focus(); }
        else if (focus === 'progress' && value.occupied) { const section = body.querySelector('.wd-chart-progress'); section?.scrollIntoView({ block: 'start' }); section?.focus({ preventScroll: true }); }
        else if (focus === 'patient') body.querySelector('input, textarea')?.focus();
        else panel.focus();
    });
    return api;
}
