import { calcHospitalDays, groupProgressByDay, vitalFlags, maskName, STATUS_LABELS } from '../medical-record/ward-logic.js';

const STYLE_URL = new URL('./ward-bed-peek.css', import.meta.url).href;
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
let nextId = 0;

function progressHtml(bed) {
    const groups = groupProgressByDay(bed);
    if (!groups.length) return '';
    const group = groups[0], entry = group.entries[0];
    const count = groups.reduce((sum, day) => sum + day.entries.length, 0);
    const v = entry.vitals;
    const flags = vitalFlags(v);
    const vitals = v && typeof v === 'object' ? [['m', 'M'], ['ha', 'HA'], ['t', 'T'], ['nt', 'NT'], ['spo2', 'SpO₂']].filter(([key]) => v[key] != null && String(v[key]).trim()).map(([key, label]) => `<span${flags[key] ? ' class="is-abnormal"' : ''}>${escapeHtml(label)} ${escapeHtml(v[key])}${flags[key] === 'high' ? ' ↑' : flags[key] === 'low' ? ' ↓' : ''}</span>`).join(' · ') : '';
    return `<section class="wd-bed-peek-section wd-bed-peek-timeline"><b>Theo dõi diễn tiến</b><div class="wd-bed-peek-day"><div class="wd-bed-peek-date">${group.hospitalDay != null ? `Ngày ${escapeHtml(group.hospitalDay)} · ` : ''}${escapeHtml(group.label)}</div><div class="wd-bed-peek-entry"><time>${escapeHtml(String(entry.dt || '').slice(11, 16))}</time><div class="wd-bed-peek-entry-body">${entry.note ? `<div>${escapeHtml(entry.note)}</div>` : ''}${entry.plan ? `<div class="wd-bed-peek-plan">Xử trí: ${escapeHtml(entry.plan)}</div>` : ''}${vitals ? `<span class="wd-bed-peek-vitals">${vitals}</span>` : ''}</div></div></div><div class="wd-bed-peek-more">Bấm giường để xem ${count} lần theo dõi</div></section>`;
}

function ensureStyles() {
    if (document.querySelector('link[data-wd-bed-peek-style]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = STYLE_URL;
    link.dataset.wdBedPeekStyle = '';
    document.head.append(link);
}

export function attachBedPeek(root, { getBed, getRoomName, hideNames = false } = {}) {
    if (!root || typeof getBed !== 'function' || typeof getRoomName !== 'function') return { destroy() {} };
    const canHover = window.matchMedia('(hover: hover)').matches;
    ensureStyles();
    const id = `wd-bed-peek-${++nextId}`;
    const tip = document.createElement('div');
    tip.className = 'wd-bed-peek';
    tip.dataset.scroll = 'intentional';
    tip.id = id;
    tip.setAttribute('role', 'tooltip');
    tip.hidden = true;
    document.body.append(tip);
    let timer = null;
    let active = null;
    const hide = () => {
        clearTimeout(timer);
        timer = null;
        if (active) active.removeAttribute('aria-describedby');
        active = null;
        tip.hidden = true;
    };
    const position = anchor => {
        tip.hidden = false;
        const rect = anchor.getBoundingClientRect();
        const width = tip.offsetWidth, height = tip.offsetHeight, gap = 8, pad = 8;
        let left = rect.right + gap;
        let top = rect.top + (rect.height - height) / 2;
        if (left + width > innerWidth - pad) left = rect.left - width - gap;
        if (left < pad) { left = Math.max(pad, Math.min(innerWidth - width - pad, rect.left + (rect.width - width) / 2)); top = rect.bottom + gap; }
        left = Math.max(pad, Math.min(innerWidth - width - pad, left));
        top = Math.max(pad, Math.min(innerHeight - height - pad, top));
        tip.style.left = `${left}px`;
        tip.style.top = `${top}px`;
    };
    const show = anchor => {
        hide();
        active = anchor;
        timer = setTimeout(() => {
            const bed = getBed(anchor.dataset.bedId);
            if (!bed) { hide(); return; }
            const roomName = String(getRoomName() || '');
            const roomTitle = /^phòng\b/i.test(roomName.trim()) ? roomName : `Phòng ${roomName}`;
            const title = `Giường ${escapeHtml(bed.name || '')} · ${escapeHtml(roomTitle)}`;
            let content;
            if (!bed.occupied) content = '<p class="wd-bed-peek-empty">Giường trống · bấm để nhận BN</p>';
            else {
                const days = calcHospitalDays(bed.admitDate);
                const gender = bed.gender === 'male' ? 'Nam' : bed.gender === 'female' ? 'Nữ' : 'Chưa rõ giới tính';
                const status = STATUS_LABELS[bed.status] || 'Chưa rõ';
                const parsedDate = typeof bed.admitDate === 'string' ? bed.admitDate : '';
                const dateLabel = parsedDate ? (() => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(parsedDate); return m ? `${m[3]}/${m[2]}` : escapeHtml(parsedDate); })() : 'Chưa rõ';
                const section = (label, value, cls = '') => value ? `<section class="wd-bed-peek-section"><b>${label}</b><p${cls ? ` class="${cls}"` : ''}>${escapeHtml(value)}</p></section>` : '';
                const patient = hideNames ? maskName(bed.patientName) : bed.patientName;
                content = `<p class="wd-bed-peek-name">${escapeHtml(patient || 'Chưa ghi tên')}</p><p>${escapeHtml(bed.age ? `${bed.age} tuổi` : 'Chưa rõ tuổi')} · ${gender}</p><p class="wd-bed-peek-status is-${escapeHtml(bed.status || 'unknown')}"><span aria-hidden="true"></span>${escapeHtml(status)}</p><p>Vào ${dateLabel} · ${days.valid ? `Ngày ${days.dayOrdinal}` : 'Chưa rõ số ngày'}</p>${section('Lý do vào viện', bed.admitReason)}${section('Bệnh sử', bed.history, 'wd-bed-peek-history')}${section('Chẩn đoán', bed.diagnosis)}${progressHtml(bed)}${section('BS khám', bed.examiner)}`;
            }
            tip.innerHTML = `<strong class="wd-bed-peek-title">${title}</strong>${content}`;
            anchor.setAttribute('aria-describedby', id);
            position(anchor);
        }, 350);
    };
    const target = event => event.target instanceof Element ? event.target.closest('[data-bed-id]') : null;
    const onEnter = event => { const el = target(event); if (el && root.contains(el)) show(el); };
    const onLeave = event => {
        if (active && !root.isConnected) { hide(); return; }
        const el = target(event);
        if (el && el === active && !el.contains(event.relatedTarget) && !tip.contains(event.relatedTarget)) { clearTimeout(timer); timer = setTimeout(hide, 250); }
    };
    const onFocusOut = event => { if (event.target === active || active?.contains(event.target)) hide(); };
    const onTipLeave = event => { if (!active?.contains(event.relatedTarget)) hide(); };
    const onTipEnter = () => clearTimeout(timer);
    const onScroll = event => { if (!tip.contains(event.target)) hide(); };
    const onKey = event => { if (event.key === 'Escape' && active) hide(); };
    if (canHover) { root.addEventListener('pointerover', onEnter); root.addEventListener('pointerout', onLeave); }
    document.addEventListener('keydown', onKey);
    root.addEventListener('focusin', onEnter);
    root.addEventListener('focusout', onFocusOut);
    tip.addEventListener('pointerleave', onTipLeave);
    tip.addEventListener('pointerenter', onTipEnter);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('pointerdown', hide);
    const destroy = () => {
        hide();
        root.removeEventListener('pointerover', onEnter);
        root.removeEventListener('pointerout', onLeave);
        document.removeEventListener('keydown', onKey);
        root.removeEventListener('focusin', onEnter);
        root.removeEventListener('focusout', onFocusOut);
        tip.removeEventListener('pointerleave', onTipLeave);
        tip.removeEventListener('pointerenter', onTipEnter);
        window.removeEventListener('scroll', onScroll, true);
        window.removeEventListener('pointerdown', hide);
        tip.remove();
    };
    return { destroy };
}
