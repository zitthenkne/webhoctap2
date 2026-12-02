import * as W from '../medical-record/ward-store.js';

let currentPalette = null;

function ensureStyles() {
    if (document.querySelector('link[data-wd-cmd-style]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('./ward-command-palette.css', import.meta.url).href;
    link.dataset.wdCmdStyle = '';
    document.head.append(link);
}

function normalize(value) {
    return W.normalizeVi?.(value) ?? String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

function matchLabel(label, query) {
    const chars = Array.from(label);
    let text = '';
    const positions = [];
    chars.forEach((char, index) => {
        const folded = normalize(char);
        text += folded;
        for (let i = 0; i < folded.length; i++) positions.push(index);
    });
    const marked = new Set();
    let penalty = 0;
    for (const word of query.split(/\s+/).filter(Boolean)) {
        let start = -1;
        for (let i = 0; i < text.length; i++) {
            if ((i === 0 || /[^\p{L}\p{N}]/u.test(text[i - 1])) && text.startsWith(word, i)) { start = i; break; }
        }
        if (start >= 0) {
            for (let i = start; i < start + word.length; i++) marked.add(positions[i]);
            penalty += start;
        } else {
            let at = 0;
            let first = -1;
            for (const char of word) {
                const found = text.indexOf(char, at);
                if (found < 0) return null;
                if (first < 0) first = found;
                marked.add(positions[found]);
                at = found + 1;
            }
            penalty += 100 + first;
        }
    }
    return { chars, marked, score: (text.startsWith(query) ? -1000 : 0) + penalty };
}

function recentCommands() {
    try {
        const value = JSON.parse(localStorage.getItem('wd-ed-recent') || '[]');
        return Array.isArray(value) ? value.filter(id => typeof id === 'string').slice(0, 5) : [];
    } catch { return []; }
}

export function openCommandPalette({ actions = [], commands = [], beds = [], onRun, onJumpBed, onClose } = {}) {
    currentPalette?.close();
    ensureStyles();
    const previousFocus = document.activeElement;
    let closed = false;
    let selected = -1;
    let results = [];
    const make = (tag, className, text) => {
        const node = document.createElement(tag);
        node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const overlay = make('div', 'wd-cmd-overlay');
    const dialog = make('section', 'wd-cmd-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Bảng lệnh');
    const input = make('input', 'wd-cmd-search');
    input.type = 'search';
    input.placeholder = 'Tìm lệnh hoặc bệnh nhân…';
    input.setAttribute('aria-label', 'Tìm lệnh hoặc bệnh nhân');
    input.setAttribute('aria-controls', 'wd-cmd-list');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('aria-describedby', 'wd-cmd-help');
    const help = make('p', 'wd-cmd-help', '↑↓ chọn · Enter chạy · Esc đóng');
    help.id = 'wd-cmd-help';
    const list = make('div', 'wd-cmd-list');
    list.id = 'wd-cmd-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Danh sách lệnh');
    const count = make('span', 'wd-cmd-live');
    count.setAttribute('role', 'status');
    count.setAttribute('aria-live', 'polite');
    dialog.append(input, help, count, list);
    overlay.append(dialog);
    document.body.append(overlay);

    function close() {
        if (closed) return;
        closed = true;
        overlay.remove();
        if (currentPalette?.close === close) currentPalette = null;
        if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus();
        onClose?.();
    }
    function run(index) {
        const item = results[index];
        const action = item?.action;
        if (!action || action.disabled) return;
        if (item.bed) { try { onJumpBed?.(item.bed); } finally { close(); } return; }
        try { localStorage.setItem('wd-ed-recent', JSON.stringify([action.id, ...recentCommands().filter(id => id !== action.id)].slice(0, 5))); } catch { /* Storage may be unavailable. */ }
        try { onRun?.(action.id); } finally { close(); }
    }
    function setSelected(index, scroll = false) {
        selected = index;
        const options = list.querySelectorAll('[role="option"]');
        options.forEach((option, i) => option.setAttribute('aria-selected', String(i === selected)));
        if (selected >= 0) {
            input.setAttribute('aria-activedescendant', options[selected].id);
            if (scroll) options[selected].scrollIntoView({ block: 'nearest' });
        } else input.removeAttribute('aria-activedescendant');
    }
    function render() {
        const query = normalize(input.value.trim()).replace(/\s+/g, ' ');
        const recent = recentCommands();
        const available = [...actions, ...commands].map(action => ({ action }));
        if (query && onJumpBed) beds.filter(bed => bed.patientName && bed.occupied !== false).forEach(bed => available.push({ bed, action: { label: String(bed.patientName), icon: 'fa-solid fa-bed', keys: [bed.roomName, bed.name].filter(Boolean).join(' · ') } }));
        results = available.map((item, index) => ({ ...item, index, match: matchLabel(String(item.action.label ?? ''), query) }))
            .filter(item => item.match)
            .sort((a, b) => {
                if (query) return a.match.score - b.match.score || a.index - b.index;
                const ai = recent.indexOf(a.action.id), bi = recent.indexOf(b.action.id);
                return (ai < 0 ? 5 : ai) - (bi < 0 ? 5 : bi) || a.index - b.index;
            });
        list.replaceChildren();
        count.textContent = `${results.length} kết quả`;
        results.forEach(({ action, match }, index) => {
            const option = make('div', 'wd-cmd-option');
            option.id = `wd-cmd-option-${index}`;
            option.setAttribute('role', 'option');
            option.setAttribute('aria-disabled', String(Boolean(action.disabled)));
            const icon = make('i', 'wd-cmd-icon');
            // Icon names are class tokens, never HTML.
            String(action.icon || '').split(/\s+/).filter(token => /^[\w-]+$/.test(token)).forEach(token => icon.classList.add(token));
            icon.setAttribute('aria-hidden', 'true');
            const label = make('span', 'wd-cmd-label');
            match.chars.forEach((char, i) => {
                if (match.marked.has(i)) label.append(make('strong', 'wd-cmd-match', char));
                else label.append(document.createTextNode(char));
            });
            const keys = make('span', 'wd-cmd-keys', Array.isArray(action.keys) ? action.keys.join(' ') : String(action.keys || ''));
            if (!query && recent.includes(action.id)) keys.textContent = [keys.textContent, 'Gần đây'].filter(Boolean).join(' · ');
            option.append(icon, label, keys);
            option.addEventListener('click', () => run(index));
            list.append(option);
        });
        if (!results.length) list.append(make('p', 'wd-cmd-empty', 'Không tìm thấy kết quả.'));
        setSelected(results.findIndex(item => !item.action.disabled));
    }
    input.addEventListener('input', render);
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    dialog.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); close(); return; }
        if (event.key === 'Tab') { event.preventDefault(); input.focus(); return; }
        if (event.key === 'Enter') { event.preventDefault(); run(selected); return; }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        if (!results.some(item => !item.action.disabled)) return;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        let next = selected;
        do { next = (next + step + results.length) % results.length; } while (results[next].action.disabled);
        setSelected(next, true);
    });
    currentPalette = { close };
    render();
    input.focus();
    return currentPalette;
}

// Người gọi gắn phím ? và chỉ truyền các phím thực sự hỗ trợ nếu khác mặc định.
export function openShortcutHelp({ groups = [
    { title: 'Chung', shortcuts: [['Ctrl/⌘ + K', 'Bảng lệnh'], ['?', 'Trợ giúp'], ['Esc', 'Đóng']] },
    { title: 'Phòng', shortcuts: [['/', 'Tìm kiếm'], ['J / K', 'Giường kế / trước'], ['Enter', 'Mở giường'], ['N', 'Nhận bệnh nhân'], ['G', 'Giao ban']] },
    { title: 'Sắp xếp', shortcuts: [['Mũi tên', 'Di chuyển giường'], ['R', 'Xoay'], ['Delete', 'Xóa'], ['Ctrl/⌘ + D', 'Nhân bản'], ['Ctrl/⌘ + A', 'Chọn tất cả'], ['Ctrl/⌘ + Z', 'Hoàn tác'], ['Ctrl/⌘ + Shift + Z / Y', 'Làm lại']] }
], onClose } = {}) {
    currentPalette?.close();
    ensureStyles();
    const previousFocus = document.activeElement;
    const overlay = document.createElement('div'); overlay.className = 'wd-cmd-overlay';
    const dialog = document.createElement('section'); dialog.className = 'wd-cmd-dialog wd-shortcuts';
    dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'wd-shortcuts-title');
    const header = document.createElement('header'); header.className = 'wd-shortcuts-header';
    const title = document.createElement('h2'); title.id = 'wd-shortcuts-title'; title.textContent = 'Phím tắt';
    const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Đóng';
    header.append(title, button); dialog.append(header);
    const body = document.createElement('div'); body.className = 'wd-shortcuts-body';
    groups.forEach(group => {
        const section = document.createElement('section');
        const heading = document.createElement('h3'); heading.textContent = group.title; section.append(heading);
        (group.shortcuts || []).forEach(([keys, label]) => { const row = document.createElement('div'); row.className = 'wd-shortcuts-row'; const key = document.createElement('kbd'); key.textContent = keys; const text = document.createElement('span'); text.textContent = label; row.append(key, text); section.append(row); });
        body.append(section);
    });
    dialog.append(body); overlay.append(dialog); document.body.append(overlay);
    let closed = false;
    function close() { if (closed) return; closed = true; document.removeEventListener('keydown', keydown, true); overlay.remove(); if (currentPalette?.close === close) currentPalette = null; if (previousFocus?.isConnected) previousFocus.focus(); onClose?.(); }
    function keydown(event) {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
        else if (event.key === 'Tab') { event.preventDefault(); button.focus(); }
    }
    document.addEventListener('keydown', keydown, true);
    button.addEventListener('click', close); overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    currentPalette = { close }; button.focus(); return currentPalette;
}
