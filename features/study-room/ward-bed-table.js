import { newProgressEntry, progressEntries, withProgressLog, STATUS_LABELS, maskName } from '../medical-record/ward-logic.js';
import * as W from '../medical-record/ward-store.js';

const STATUS_SHORT = { ...STATUS_LABELS, discharge: 'Chờ XV' };

function ensureStyles() {
    if (document.querySelector('link[data-wd-bt-style]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = new URL('./ward-bed-table.css', import.meta.url).href;
    link.dataset.wdBtStyle = ''; document.head.append(link);
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const progressPatch = (bed, log) => { const next = withProgressLog(bed, log); return Object.fromEntries(['progressLog', 'progressNote', 'monitorPlan', 'progressAt', 'vitals'].map(key => [key, next[key]])); };
const element = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };

export function renderBedTable(host, { room, onPatch, onSelect, onAddBed, hideNames = false }) {
    ensureStyles();
    const root = element('div', 'wd-bt');
    const toolbar = element('div', 'wd-bt-toolbar');
    const searchWrap = element('label', 'wd-bt-search');
    const searchIcon = element('i', 'fa-solid fa-magnifying-glass'); searchIcon.setAttribute('aria-hidden', 'true');
    const search = element('input'); search.type = 'search'; search.placeholder = 'Tìm trong bảng…'; search.setAttribute('aria-label', 'Tìm trong bảng'); searchWrap.append(searchIcon, search);
    const filter = element('select'); filter.setAttribute('aria-label', 'Lọc tình trạng');
    for (const [value, label] of [['', 'Tất cả tình trạng'], ...Object.entries(STATUS_LABELS)]) { const option = element('option', '', label); option.value = value; filter.append(option); }
    const count = element('span', 'wd-bt-live'); count.setAttribute('role', 'status'); count.setAttribute('aria-live', 'polite');
    const button = (label, handler, icon) => { const b = element('button', '', label); b.type = 'button'; if (icon) { const i = element('i', `fa-solid ${icon}`); i.setAttribute('aria-hidden', 'true'); b.prepend(i); } b.addEventListener('click', handler); return b; };
    const copy = button('Sao chép', copyTable, 'fa-copy'), csv = button('CSV', exportCsv, 'fa-file-csv');
    toolbar.append(searchWrap, filter, copy, csv, count);
    const scroll = element('div', 'wd-bt-scroll'); scroll.dataset.scroll = 'intentional';
    const table = element('table', 'wd-bt-table');
    const cols = document.createElement('colgroup'); for (let i = 0; i < 9; i++) cols.append(document.createElement('col'));
    const head = document.createElement('thead'), header = document.createElement('tr');
    const selectAll = document.createElement('input'); selectAll.type = 'checkbox'; selectAll.setAttribute('aria-label', 'Chọn các hàng đang hiện');
    const headings = [['', null], ['Giường', 'name'], ['Bệnh nhân', 'patientName'], ['Tình trạng', 'status'], ['Cờ', null], ['Ngày', 'admitDate'], ['Chẩn đoán', 'diagnosis'], ['Khám', null], ['⋯', null]];
    for (const [label, field] of headings) {
        const th = document.createElement('th'); th.scope = 'col';
        if (!label) th.append(selectAll);
        else if (field) { const b = button(label, () => { if (sortBy === field) sortDirection *= -1; else { sortBy = field; sortDirection = 1; } render(); }); b.className = 'wd-bt-sort'; b.dataset.sort = field; th.append(b); }
        else th.textContent = label;
        header.append(th);
    }
    head.append(header); const body = document.createElement('tbody'); table.append(cols, head, body); scroll.append(table);
    const empty = element('div', 'wd-bt-empty'); const emptyIcon = element('i', 'fa-solid fa-bed-pulse'); emptyIcon.setAttribute('aria-hidden', 'true');
    const admit = button('+ Nhận bệnh nhân', () => {}); admit.dataset.action = 'admit-suggest'; empty.append(emptyIcon, element('strong', '', 'Chưa có bệnh nhân'), admit);
    const add = button('+ Thêm giường', () => onAddBed?.()); add.className = 'wd-bt-add';
    const bulkBar = element('div', 'wd-bt-bulk'); const selectedLabel = element('strong');
    const bulkStatus = element('select'); bulkStatus.setAttribute('aria-label', 'Đổi tình trạng');
    for (const [value, label] of [['', 'Đổi tình trạng ▾'], ...Object.entries(STATUS_LABELS)]) { const option = element('option', '', label); option.value = value; bulkStatus.append(option); }
    bulkStatus.addEventListener('change', () => { if (bulkStatus.value) bulk('status'); });
    bulkBar.append(selectedLabel, bulkStatus, button('Đã khám', () => bulk('examined')), button('Bỏ chọn', () => { selected.clear(); render(); }));
    root.append(toolbar, scroll, empty, add, bulkBar); host.replaceChildren(root);
    let currentRoom = room, sortBy = null, sortDirection = 1, openId = null, destroyed = false;
    let openMenu = null;
    function closeMenu() { if (!openMenu) return; openMenu.menu.remove(); openMenu.trigger.setAttribute('aria-expanded', 'false'); openMenu = null; }
    const outsideMenu = event => { if (openMenu && !openMenu.wrap.contains(event.target)) closeMenu(); };
    const escapeMenu = event => { if (event.key === 'Escape' && openMenu) { const trigger = openMenu.trigger; closeMenu(); trigger.focus(); } };
    document.addEventListener('click', outsideMenu); document.addEventListener('keydown', escapeMenu);
    const selected = new Set();
    const namesHidden = () => typeof hideNames === 'function' ? hideNames() : hideNames;
    const nameFor = bed => namesHidden() ? maskName(bed.patientName) : bed.patientName;
    const visibleBeds = () => [...(currentRoom?.beds || [])].filter(bed => (!filter.value || (bed.occupied && bed.status === filter.value)) && [bed.name, nameFor(bed), bed.diagnosis].some(v => String(v || '').toLocaleLowerCase('vi').includes(search.value.trim().toLocaleLowerCase('vi')))).sort((a, b) => sortBy ? String(a[sortBy] ?? '').localeCompare(String(b[sortBy] ?? ''), 'vi', { numeric: true }) * sortDirection : (a.row || 0) - (b.row || 0) || (a.col || 0) - (b.col || 0));
    const exportRows = () => [['Giường', 'Họ tên', 'Tuổi', 'Giới', 'Tình trạng', 'Ngày vào', 'Chẩn đoán'], ...visibleBeds().map(bed => [bed.name, nameFor(bed), bed.age, bed.gender === 'male' ? 'Nam' : bed.gender === 'female' ? 'Nữ' : '', STATUS_LABELS[bed.status], bed.admitDate, bed.diagnosis].map(value => value ?? ''))];
    async function copyTable() {
        const text = exportRows().map(row => row.map(value => String(value).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
        try { await navigator.clipboard.writeText(text); count.textContent = 'Đã sao chép bảng'; } catch (_) { const input = element('textarea'); input.value = text; root.append(input); input.select(); try { document.execCommand('copy'); count.textContent = 'Đã sao chép bảng'; } catch (_) { count.textContent = 'Không thể sao chép'; } input.remove(); }
    }
    function exportCsv() { const csvText = '\ufeff' + exportRows().map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n'); const url = URL.createObjectURL(new Blob([csvText], { type: 'text/csv;charset=utf-8' })); const link = document.createElement('a'); link.href = url; link.download = 'bang-benh-nhan.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    function bulk(action) {
        const beds = (currentRoom?.beds || []).filter(bed => selected.has(bed.id) && bed.occupied && !bed.linkedRecordId && (action !== 'examined' || !progressEntries(bed).some(entry => String(entry.dt || '').slice(0, 10) === today())));
        if (!beds.length) { count.textContent = 'Chọn bệnh nhân phù hợp'; bulkStatus.value = ''; return; }
        if (window.confirm(`${action === 'status' ? 'Đổi tình trạng' : 'Đánh dấu đã khám'} cho ${beds.length} dòng?`)) { for (const bed of beds) onPatch?.(bed.id, action === 'status' ? { status: bulkStatus.value } : progressPatch(bed, [...progressEntries(bed), newProgressEntry({ note: 'Đã khám hôm nay' })])); selected.clear(); }
        bulkStatus.value = ''; render();
    }
    function render() {
        if (destroyed) return;
        closeMenu();
        const beds = visibleBeds(), ids = new Set((currentRoom?.beds || []).map(b => b.id));
        for (const id of selected) if (!ids.has(id)) selected.delete(id);
        for (const th of header.querySelectorAll('th')) { const b = th.querySelector('[data-sort]'); if (!b) continue; const active = b.dataset.sort === sortBy; th.setAttribute('aria-sort', active ? (sortDirection > 0 ? 'ascending' : 'descending') : 'none'); const label = headings.find(item => item[1] === b.dataset.sort)[0]; b.replaceChildren(document.createTextNode(label)); if (active) b.append(element('span', 'wd-bt-sort-icon', sortDirection > 0 ? '▲' : '▼')); }
        selectAll.checked = beds.length > 0 && beds.every(b => selected.has(b.id)); selectAll.indeterminate = !selectAll.checked && beds.some(b => selected.has(b.id));
        selectedLabel.textContent = `Đã chọn ${selected.size}`; bulkBar.hidden = !selected.size;
        empty.hidden = (currentRoom?.beds || []).some(b => b.occupied); count.textContent = `${beds.length} hàng`;
        body.replaceChildren();
        for (const bed of beds) {
            const tr = element('tr', 'wd-bt-row'); tr.dataset.bedId = String(bed.id);
            const cell = (label, className) => { const td = element('td', className); td.dataset.label = label; tr.append(td); return td; };
            const check = document.createElement('input'); check.type = 'checkbox'; check.checked = selected.has(bed.id); check.setAttribute('aria-label', `Chọn giường ${bed.name || ''}`); check.addEventListener('change', () => { if (check.checked) selected.add(bed.id); else selected.delete(bed.id); render(); }); cell('Chọn', 'wd-bt-select').append(check);
            cell('Giường', 'wd-bt-bed').textContent = bed.name || '—';
            const patient = cell('Bệnh nhân', 'wd-bt-patient');
            if (bed.occupied) { const name = element('strong', 'wd-bt-ellipsis', nameFor(bed) || '—'); name.title = name.textContent; const meta = [bed.age != null && bed.age !== '' ? `${bed.age}t` : '', bed.gender === 'male' ? '♂' : bed.gender === 'female' ? '♀' : ''].filter(Boolean).join(' · '); patient.append(name, element('small', '', meta)); }
            else { patient.append(element('span', 'wd-bt-faint', 'Trống')); const quick = button('+ Nhận', () => {}); quick.dataset.quickAdmit = String(bed.id); patient.append(quick); }
            const statusCell = cell('Tình trạng', 'wd-bt-status');
            if (bed.occupied) {
                const wrap = element('div', 'wd-bt-status-wrap');
                const status = button(STATUS_SHORT[bed.status] || '—', () => {
                    if (openMenu?.trigger === status) { closeMenu(); return; }
                    closeMenu(); const menu = element('div', 'wd-bt-status-menu'); menu.setAttribute('role', 'menu');
                    for (const [value, label] of Object.entries(STATUS_LABELS)) {
                        const option = button('', () => { closeMenu(); onPatch?.(bed.id, { status: value }); }); option.className = 'wd-bt-status-option'; option.dataset.status = value; option.setAttribute('role', 'menuitemradio'); option.setAttribute('aria-checked', String(value === bed.status));
                        option.append(element('span', 'wd-bt-status-dot'), element('span', '', label)); if (value === bed.status) option.append(element('span', 'wd-bt-status-check', '✓')); menu.append(option);
                    }
                    wrap.append(menu); status.setAttribute('aria-expanded', 'true'); openMenu = { wrap, menu, trigger: status };
                });
                status.className = 'wd-bt-chip'; status.dataset.status = bed.status || ''; status.title = STATUS_LABELS[bed.status] || 'Chưa có tình trạng'; status.setAttribute('aria-label', `Tình trạng ${bed.name || ''}: ${status.title}`); status.setAttribute('aria-haspopup', 'menu'); status.setAttribute('aria-expanded', 'false'); status.disabled = !!bed.linkedRecordId;
                const caret = element('i', 'fa-solid fa-caret-down'); caret.setAttribute('aria-hidden', 'true'); status.append(caret); wrap.append(status); statusCell.append(wrap);
            }
            const flags = cell('Cờ', 'wd-bt-flags');
            for (const key of (Array.isArray(bed.flags) ? bed.flags : [])) { const def = (W.FLAG_DEFS || []).find(item => item.key === key); if (!def) continue; const badge = element('span', 'wd-bt-flag'); badge.title = def.label; badge.style.backgroundColor = def.bg; badge.style.color = def.color; const icon = element('i', `fa-solid ${def.icon}`); icon.setAttribute('aria-hidden', 'true'); badge.append(icon); flags.append(badge); if (flags.childElementCount === 3) break; }
            const date = bed.admitDate ? new Date(`${String(bed.admitDate).slice(0, 10)}T00:00:00`) : null; const days = date && !Number.isNaN(date.getTime()) ? Math.max(1, Math.floor((new Date(`${today()}T00:00:00`) - date) / 86400000) + 1) : null;
            cell('Ngày', 'wd-bt-days').textContent = bed.occupied && days ? `N${days}` : '—';
            const diagnosis = element('span', 'wd-bt-ellipsis', bed.occupied ? bed.diagnosis || '—' : '—'); diagnosis.title = diagnosis.textContent; cell('Chẩn đoán', 'wd-bt-diagnosis').append(diagnosis);
            const log = progressEntries(bed), examined = log.some(entry => String(entry.dt || '').slice(0, 10) === today());
            if (bed.occupied) { const exam = button('', () => { const current = currentRoom?.beds?.find(b => b.id === bed.id) || bed; const entries = progressEntries(current); const next = examined ? entries.filter(entry => !(String(entry.dt || '').slice(0, 10) === today() && entry.note === 'Đã khám hôm nay' && !entry.plan)) : [...entries, newProgressEntry({ note: 'Đã khám hôm nay' })]; if (examined && next.length === entries.length) { count.textContent = 'Không thể bỏ khám có diễn tiến'; return; } onPatch?.(bed.id, progressPatch(current, next)); }); exam.className = `wd-bt-exam${examined ? ' is-done' : ''}`; exam.dataset.small = ''; exam.setAttribute('aria-label', examined ? 'Bỏ đánh dấu đã khám' : 'Đánh dấu đã khám'); exam.setAttribute('aria-pressed', String(examined)); exam.title = 'Khám hôm nay'; exam.disabled = !!bed.linkedRecordId; if (examined) exam.append(element('i', 'fa-solid fa-check')); cell('Khám', 'wd-bt-exam-cell').append(exam); } else cell('Khám', 'wd-bt-exam-cell');
            const more = button('⋯', () => { openId = openId === bed.id ? null : bed.id; render(); }); more.className = 'wd-bt-more'; more.setAttribute('aria-label', `Diễn tiến giường ${bed.name || ''}`); more.setAttribute('aria-expanded', String(openId === bed.id)); more.disabled = !bed.occupied; cell('Chi tiết', 'wd-bt-more-cell').append(more);
            body.append(tr);
            if (openId === bed.id && bed.occupied) {
                const detail = element('tr', 'wd-bt-detail'), td = document.createElement('td'); td.colSpan = 9;
                const inputs = element('div', 'wd-bt-detail-inputs'), entry = [...log].reverse().find(item => String(item.dt || '').slice(0, 10) === today());
                for (const [key, label] of [['note', 'Diễn tiến'], ['plan', 'Xử trí']]) { const wrap = element('label', '', label), input = document.createElement('textarea'); input.rows = 2; input.placeholder = label; input.value = entry?.[key] || ''; input.readOnly = !!bed.linkedRecordId; input.addEventListener('input', () => { const current = currentRoom?.beds?.find(b => b.id === bed.id) || bed; const entries = progressEntries(current); let latest = [...entries].reverse().find(item => String(item.dt || '').slice(0, 10) === today()); if (!latest) { latest = newProgressEntry({}); entries.push(latest); } const index = entries.findIndex(item => item.id === latest.id); entries[index] = { ...latest, [key]: input.value }; onPatch?.(bed.id, progressPatch(current, entries)); }); wrap.append(input); inputs.append(wrap); }
                const list = element('ul', 'wd-bt-history'); for (const item of log.slice(-3).reverse()) list.append(element('li', '', [item.dt?.replace('T', ' '), item.note, item.plan].filter(Boolean).join(' · '))); if (!log.length) list.append(element('li', '', 'Chưa có diễn tiến'));
                td.append(inputs, element('strong', '', 'Diễn tiến gần nhất'), list); detail.append(td); body.append(detail);
            }
        }
    }
    selectAll.addEventListener('change', () => { for (const bed of visibleBeds()) selectAll.checked ? selected.add(bed.id) : selected.delete(bed.id); render(); });
    search.addEventListener('input', render); filter.addEventListener('change', render);
    render();
    return { update(nextRoom) { currentRoom = nextRoom; const active = document.activeElement; if (active?.matches?.('.wd-bt-detail textarea') && root.contains(active)) return; render(); }, destroy() { destroyed = true; closeMenu(); document.removeEventListener('click', outsideMenu); document.removeEventListener('keydown', escapeMenu); root.remove(); } };
}
