import { STATUS_LABELS, FLAG_DEFS, dueTasks, calcHospitalDays, maskName, progressEntries, progressDue, vitalFlags } from '../medical-record/ward-logic.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const day = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const clean = values => values.filter(value => value != null && String(value).trim()).join(' · ') || '—';
const rank = { critical: 0, watch: 1, discharge: 2, stable: 3 };
const vitalLabels = { m: 'Mạch', ha: 'HA', t: 'Nhiệt độ', nt: 'Nhịp thở', spo2: 'SpO₂' };

export function openHandover({ board, roomId = null, hideNames = false, onClose } = {}) {
    const now = new Date(), today = day(now), date = today.split('-').reverse().join('/');
    const rooms = (board?.rooms || []).filter(room => room.kind !== 'sim_room' && (roomId == null || String(room.id) === String(roomId)));
    const groups = rooms.map(room => ({ room, beds: (room.beds || []).filter(bed => bed.occupied).slice().sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3)) }));
    const selected = new Set(groups.flatMap(group => group.beds.map(bed => bed)));
    const key = `wd-handover-note:${board?.id || ''}:${roomId ?? 'all'}:${today}`;
    const previous = document.activeElement, overlay = document.createElement('div');
    overlay.className = 'wd-ho-overlay';
    overlay.innerHTML = `<section class="wd-ho-dialog" role="dialog" aria-modal="true" aria-label="Giao ban"><header class="wd-ho-header"><h2>Giao ban</h2><button type="button" data-close aria-label="Đóng">×</button></header><div class="wd-ho-options"><label><input type="checkbox" data-hide ${hideNames ? 'checked' : ''}> Ẩn tên</label><label><input type="checkbox" data-changed> Chỉ BN có thay đổi hôm nay</label><label><input type="checkbox" data-vitals checked> Kèm sinh hiệu</label></div><div class="wd-ho-body"><aside class="wd-ho-list" aria-label="Chọn bệnh nhân"></aside><main class="wd-ho-preview" aria-label="Xem trước giao ban"></main></div><div class="wd-ho-note"><label for="wd-ho-note">Ghi chú giao ban</label><textarea id="wd-ho-note" rows="3"></textarea></div><footer class="wd-ho-footer"><span data-message role="status"></span><button type="button" data-print>In</button><button type="button" data-copy>Sao chép</button></footer></section>`;
    overlay.querySelector('.wd-ho-body').replaceWith(...overlay.querySelector('.wd-ho-body').children);
    const list = overlay.querySelector('.wd-ho-list'), preview = overlay.querySelector('.wd-ho-preview'), note = overlay.querySelector('textarea');
    try { note.value = localStorage.getItem(key) || ''; } catch (_) {}
    const name = bed => (overlay.querySelector('[data-hide]').checked ? maskName(bed.patientName) : bed.patientName) || '—';
    const changed = bed => progressEntries(bed).some(entry => String(entry.dt || '').slice(0, 10) === today) || calcHospitalDays(bed.admitDate, now).days === 0;
    const visible = bed => !overlay.querySelector('[data-changed]').checked || changed(bed);
    const title = bed => { const stay = calcHospitalDays(bed.admitDate, now); return clean([bed.name, name(bed), clean([bed.age !== '' && bed.age != null ? `${bed.age}t` : '', bed.gender === 'male' ? '♂' : bed.gender === 'female' ? '♀' : '']), stay.valid ? `Ngày ${stay.dayOrdinal}` : '', STATUS_LABELS[bed.status]]); };
    function sections(bed) {
        const entries = progressEntries(bed), latest = entries.at(-1), vitals = [...entries].reverse().find(entry => entry.vitals && Object.values(entry.vitals).some(v => v != null && v !== ''))?.vitals || bed.vitals;
        const flags = vitalFlags(vitals || {});
        const vitalText = overlay.querySelector('[data-vitals]').checked && vitals ? Object.entries(vitalLabels).filter(([k]) => vitals[k] != null && vitals[k] !== '').map(([k, label]) => `${label} ${vitals[k]}${flags[k] ? ` ${flags[k] === 'high' ? '↑' : '↓'}` : ''}`).join(', ') : '';
        const flagNames = (bed.flags || []).map(flag => FLAG_DEFS.find(def => def.key === flag)?.label).filter(Boolean);
        const futureTasks = (bed.tasks || []).filter(task => !task.done && task.due && task.due > today);
        return [clean([STATUS_LABELS[bed.status], flagNames.length && `Cờ: ${flagNames.join(', ')}`]), clean([bed.admitReason && `Lý do: ${bed.admitReason}`, bed.diagnosis && `Chẩn đoán: ${bed.diagnosis}`]), clean([vitalText, latest?.note && `Diễn tiến: ${latest.note}`]), clean([...dueTasks(bed, now).map(task => task.text), ...futureTasks.map(task => `${task.text} (${String(task.due).slice(0, 10).split('-').slice(1).reverse().join('/')})`), progressDue(bed, now) ? 'Chưa khám hôm nay' : ''])];
    }
    const heading = room => `GIAO BAN — ${board?.departmentName || board?.title || 'Khoa'} — ${room?.name || 'Cả khoa'} — ${date}`;
    function render() {
        list.innerHTML = groups.map(({ room, beds }, gi) => `<div class="wd-ho-list-group">${roomId == null ? `<label class="wd-ho-group-label"><input type="checkbox" data-group="${gi}"> <strong>${esc(room.name || 'Phòng')}</strong></label>` : ''}${beds.filter(visible).map(bed => `<label><input type="checkbox" data-bed="${gi}:${beds.indexOf(bed)}" ${selected.has(bed) ? 'checked' : ''}> <span>${esc(bed.name || 'Giường')} · ${esc(name(bed))}</span></label>`).join('')}</div>`).join('') || '—';
        list.querySelectorAll('[data-group]').forEach(input => { const beds = groups[Number(input.dataset.group)].beds, count = beds.filter(bed => selected.has(bed)).length; input.checked = beds.length > 0 && count === beds.length; input.indeterminate = count > 0 && count < beds.length; input.disabled = !beds.length; });
        const shown = groups.map(group => ({ ...group, beds: group.beds.filter(bed => selected.has(bed) && visible(bed)) })).filter(group => group.beds.length);
        preview.innerHTML = shown.map(({ room, beds }) => `<section class="wd-ho-room"><h3>${esc(roomId == null ? room.name || 'Phòng' : heading(room))}</h3>${roomId == null ? `<p class="wd-ho-summary">${beds.length}/${(room.beds || []).length} giường · ${beds.filter(bed => bed.status === 'critical').length} nặng</p>` : ''}${beds.map(bed => `<article class="wd-ho-patient"><h4>${esc(title(bed))}</h4>${sections(bed).map((value, i) => `<div class="wd-ho-line"><span class="wd-ho-badge">${'SBAR'[i]}</span><span>${esc(i === 0 ? STATUS_LABELS[bed.status] || '—' : value)}${i === 0 ? (bed.flags || []).map(flag => FLAG_DEFS.find(def => def.key === flag)).filter(Boolean).map(def => ` <span class="wd-ho-flag" title="${esc(def.label)}" aria-label="${esc(def.label)}" style="--flag-color:${def.color};--flag-bg:${def.bg}"><i class="fa-solid ${esc(def.icon)}" aria-hidden="true"></i></span>`).join('') : ''}</span></div>`).join('')}</article>`).join('')}</section>`).join('') || '<p>Không có bệnh nhân được chọn.</p>';
    }
    function text() {
        const lines = [];
        for (const { room, beds } of groups) {
            const chosen = beds.filter(bed => selected.has(bed) && visible(bed));
            if (!chosen.length) continue;
            if (lines.length) lines.push('');
            lines.push(heading(room));
            for (const bed of chosen) { lines.push(title(bed)); sections(bed).forEach((value, i) => lines.push(`  ${'SBAR'[i]}: ${String(value).replace(/\s*\n\s*/g, ' ')}`)); }
        }
        if (!lines.length) lines.push(heading(rooms[0]));
        if (note.value.trim()) lines.push('', `Ghi chú giao ban: ${note.value.trim()}`);
        return lines.join('\n');
    }
    async function copy() {
        const value = text(), message = overlay.querySelector('[data-message]');
        try { await navigator.clipboard.writeText(value); message.textContent = 'Đã sao chép giao ban'; }
        catch (_) { const field = document.createElement('textarea'); field.value = value; field.style.position = 'fixed'; field.style.left = '-9999px'; overlay.append(field); field.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (_) {} field.remove(); overlay.querySelector('[data-copy]').focus(); message.textContent = ok ? 'Đã sao chép giao ban' : 'Không thể sao chép'; }
    }
    function close() { document.removeEventListener('keydown', onKey, true); overlay.remove(); previous?.focus?.(); onClose?.(); }
    function onKey(event) {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
        else if (event.key === 'Enter' && event.ctrlKey) { event.preventDefault(); event.stopPropagation(); copy(); }
        else if (event.key === 'Tab') { const items = [...overlay.querySelectorAll('button, input, textarea')].filter(el => !el.disabled); const first = items[0], last = items.at(-1); if (event.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && (document.activeElement === last || !overlay.contains(document.activeElement))) { event.preventDefault(); first.focus(); } }
    }
    overlay.addEventListener('change', event => { if (event.target.dataset.bed) { const [gi, bi] = event.target.dataset.bed.split(':').map(Number), bed = groups[gi].beds[bi]; event.target.checked ? selected.add(bed) : selected.delete(bed); } else if (event.target.dataset.group != null) { groups[Number(event.target.dataset.group)].beds.forEach(bed => event.target.checked ? selected.add(bed) : selected.delete(bed)); } render(); });
    note.addEventListener('input', () => { try { localStorage.setItem(key, note.value); } catch (_) {} });
    overlay.addEventListener('click', event => { if (event.target === overlay || event.target.closest('[data-close]')) close(); else if (event.target.closest('[data-copy]')) copy(); else if (event.target.closest('[data-print]')) window.print(); });
    document.body.append(overlay); render(); document.addEventListener('keydown', onKey, true); overlay.querySelector('[data-close]').focus();
}
