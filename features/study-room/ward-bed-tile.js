import { calcHospitalDays, progressDue, maskName, STATUS_LABELS, STATUS_SHORT, FLAG_DEFS, dueTasks } from '../medical-record/ward-logic.js';

const cssUrl = new URL('./ward-bed-tile.css', import.meta.url).href;
if (typeof document !== 'undefined' && !document.querySelector('link[data-ward-bed-tile]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = cssUrl; link.dataset.wardBedTile = '';
    document.head.appendChild(link);
}

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));


/** Render a bed inside its parent grid cell. */
export function bedTileHtml(bed, { mode = 'edit', selected = false, highlight = false, density = 'auto', colorBy = 'gender', now = new Date(), readOnly = false, hideNames = false } = {}) {
    const name = String(bed.name || '').trim();
    const patient = hideNames ? maskName(bed.patientName) : String(bed.patientName || '').trim();
    const occupied = Boolean(bed.occupied);
    const gender = ['male', 'female'].includes(bed.gender) ? bed.gender : 'other';
    const status = ['stable', 'watch', 'critical', 'discharge'].includes(bed.status) ? bed.status : 'stable';
    density = (mode === 'map' ? ['full', 'compact'] : ['auto', 'compact', 'detail']).includes(density) ? density : mode === 'map' ? 'full' : 'auto';
    colorBy = ['gender', 'status', 'days'].includes(colorBy) ? colorBy : 'gender';
    let direction = ['up', 'right', 'down', 'left'].includes(bed.dir) ? bed.dir : 'up';
    if (Number(bed.w) === 2 && (direction === 'up' || direction === 'down')) direction = direction === 'up' ? 'left' : 'right';
    const transform = { up: '', right: 'translate(80 0) rotate(90)', down: 'translate(50 80) rotate(180)', left: 'translate(0 50) rotate(-90)' }[direction];
    const horizontal = direction === 'left' || direction === 'right';
    const days = calcHospitalDays(bed.admitDate, now);
    const initials = patient.split(/\s+/u).filter(Boolean).slice(-2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase('vi');
    const genderLabel = { male: 'Nam', female: 'Nữ', other: '' }[gender];
    const statusLabel = STATUS_LABELS[status];
    const age = String(bed.age ?? '').trim();
    const diagnosis = String(bed.diagnosis || '').trim();
    const bedNumber = (name.match(/\d+/u) || [])[0];
    const shortBedName = bedNumber ? `G${bedNumber}` : Array.from(name).slice(0, 3).join('') || '—';
    const compactPatientName = patient === 'Ẩn tên' ? patient : (patient.split(/\s+/u).filter(Boolean).slice(-1)[0] || 'Chưa ghi tên');
    const due = occupied && mode === 'view' && progressDue(bed, now);
    const description = occupied
        ? [`Giường ${name || 'chưa đặt tên'}`, patient || 'Chưa ghi tên', age ? `${age} tuổi` : '', genderLabel, statusLabel, days.valid ? `Ngày ${days.dayOrdinal}` : '', diagnosis ? `Chẩn đoán: ${diagnosis}` : ''].filter(Boolean).join(', ')
        : `Giường ${name || 'chưa đặt tên'}, trống`;
    const edit = mode !== 'view';
    const hint = text => edit ? ` title="${text}"` : '';
    const label = `<span class="wd-tile-name" data-bed-label title="${escapeHtml(name || '—')}"><span>${escapeHtml(name || '—')}</span></span>`;
    const dot = occupied ? `<span class="wd-tile-status" data-tile-status title="${escapeHtml(statusLabel)}" aria-label="${escapeHtml(statusLabel)}"><span aria-hidden="true">${{ stable: '✓', watch: '!', critical: '✚', discharge: '↗' }[status]}</span><span class="wd-tile-status-text">${escapeHtml(STATUS_SHORT[status])}</span></span>` : '';
    const patientHtml = edit || readOnly ? `<span class="wd-tile-patient${patient ? '' : ' is-unnamed'}" title="${escapeHtml(patient || 'Chưa ghi tên')}">${escapeHtml(patient || 'Chưa ghi tên')}</span>` : `<button type="button" class="wd-tile-patient wd-tile-chart${patient ? '' : ' is-unnamed'}" data-open-chart="${escapeHtml(bed.id)}" title="${escapeHtml(patient || 'Chưa ghi tên')}">${escapeHtml(patient || 'Chưa ghi tên')}</button>`;
    const dayChip = days.valid ? `<span class="wd-tile-chip${days.days >= 14 ? ' is-long' : days.days >= 7 ? ' is-watch' : ''}" title="Ngày ${days.dayOrdinal}">Ngày ${days.dayOrdinal}</span>` : '';
    const svg = `<svg class="wd-tile-bed" viewBox="0 0 ${horizontal ? '80 50' : '50 80'}" preserveAspectRatio="none" aria-hidden="true" focusable="false"><g transform="${transform}"><rect class="wd-tile-frame" x="1" y="1" width="48" height="78" rx="5"/>${occupied ? '<rect class="wd-tile-blanket" x="2" y="2" width="46" height="76" rx="4"/>' : ''}<rect class="wd-tile-pillow" x="7" y="3" width="36" height="17" rx="4"/></g></svg>`;
    const art = `<div class="wd-tile-art"><div class="wd-tile-bed-wrap">${svg}${occupied ? `<span class="wd-tile-avatar" data-tile-avatar${hint('Bấm để đổi giới')}>${escapeHtml(initials || '?')}</span>` : ''}</div></div>`;
    const record = bed.linkedRecordId && !readOnly ? `<button type="button" class="wd-tile-rec" data-open-record="${escapeHtml(bed.id)}" aria-label="Mở bệnh án"><i class="fa-solid fa-file-medical" aria-hidden="true"></i></button>` : '';
    const metaText = [age ? `${age} tuổi` : '', genderLabel].filter(Boolean).join(' · ');
    const meta = [age ? `${escapeHtml(age)} tuổi` : '', genderLabel ? `<span class="wd-tile-gender is-${gender}" title="${escapeHtml(genderLabel)}" aria-label="${escapeHtml(genderLabel)}">${gender === 'male' ? '♂' : '♀'} ${escapeHtml(genderLabel)}</span>` : ''].filter(Boolean).join(' · ');
    const warningItems = [[due, '!', 'Chưa khám', 'watch'], [days.valid && days.days >= 14, '◷', '≥14 ngày', 'discharge'], [days.valid && days.days === 0, '★', 'Mới nhập', 'stable'], [status === 'critical', '✚', 'Bệnh nặng', 'watch']].filter(([show]) => show).slice(0, 2);
    const warningHtml = warningItems.map(([, icon, text, tone]) => `<span class="wd-tile-warning is-${tone}" title="${text}" aria-label="${text}"><span aria-hidden="true">${icon}</span><span>${text}</span></span>`).join('');
    const flags = FLAG_DEFS.filter(def => (bed.flags || []).includes(def.key));
    const flagHtml = limit => flags.slice(0, limit).map(def => `<span class="wd-tile-flag" title="${escapeHtml(def.label)}" aria-label="${escapeHtml(def.label)}" style="background:${def.bg};color:${def.color}"><i class="fa-solid ${def.icon}" aria-hidden="true"></i></span>`).join('');
    const taskCount = dueTasks(bed, now).length;
    if (mode === 'map') {
        const mapArt = `<div class="wd-tile-art"><div class="wd-tile-bed-wrap">${svg}${occupied ? `<span class="wd-tile-avatar">${escapeHtml(initials || '?')}</span>` : ''}</div></div>`;
        const mapDot = occupied ? `<span class="wd-tile-status" title="${escapeHtml(statusLabel)}" aria-label="${escapeHtml(statusLabel)}"></span>` : '';
        const caption = occupied && density === 'full' ? `<div class="wd-tile-caption"><span class="wd-tile-patient${patient ? '' : ' is-unnamed'}" title="${escapeHtml(patient || 'Chưa ghi tên')}">${escapeHtml(patient || 'Chưa ghi tên')}</span>${dayChip}${flags.length ? `<div class="wd-tile-flags">${flagHtml(3)}</div>` : ''}</div>` : '';
        const admit = !occupied && !readOnly ? `<button type="button" class="wd-tile-admit-c" data-quick-admit="${escapeHtml(bed.id)}" aria-label="Nhận bệnh nhân vào ${escapeHtml(name || 'giường trống')}"><span>+ Nhận</span></button>` : '';
        return `<div class="wd-tile is-map is-${occupied ? gender : 'empty'} is-${status} dir-${direction} is-${density} color-${colorBy}${days.valid && days.days >= 14 ? ' days-long' : days.valid && days.days >= 7 ? ' days-watch' : ''}${Number(bed.w) === 2 ? ' is-wide' : ''}${Number(bed.h) === 2 ? ' is-tall' : ''}" data-bed-id="${escapeHtml(bed.id)}" aria-label="${escapeHtml(description)}"><div class="wd-tile-edit-content"><div class="wd-tile-head"><span class="wd-tile-name" title="${escapeHtml(name)}">${escapeHtml(shortBedName)}</span><span class="wd-tile-spacer"></span>${mapDot}</div>${mapArt}${caption}</div>${taskCount ? `<span class="wd-tile-task-dot" title="${taskCount} việc"></span>` : ''}${admit}</div>`;
    }
    const compact = `<div class="wd-tile-compact"><div class="wd-tile-head"><span class="wd-tile-compact-bed">${escapeHtml(shortBedName)}</span>${occupied ? dot : '<i class="wd-tile-compact-empty-icon fa-solid fa-bed" aria-hidden="true"></i>'}</div>${occupied ? `<div class="wd-tile-compact-person" title="${escapeHtml(patient)}">${escapeHtml(compactPatientName)}</div><div class="wd-tile-compact-meta">${escapeHtml([age ? `${age}t` : '', gender === 'male' ? '♂' : gender === 'female' ? '♀' : ''].filter(Boolean).join(' · '))}</div><span class="wd-tile-compact-watch" aria-hidden="true"></span>` : `<div class="wd-tile-compact-empty-label"></div>${mode === 'view' && !readOnly ? `<button type="button" class="wd-tile-admit-c" data-quick-admit="${escapeHtml(bed.id)}" aria-label="Nhận bệnh nhân vào ${escapeHtml(name || 'giường trống')}"><span>+ Nhận</span></button>` : ''}`}</div>`;
    const editTile = `<div class="wd-tile-edit-content"><div class="wd-tile-head"><span class="wd-tile-name" data-bed-label title="${escapeHtml(name)}">${escapeHtml(shortBedName)}</span><span class="wd-tile-spacer"></span>${dot}</div>${art}${occupied ? `<div class="wd-tile-caption">${patientHtml}${dayChip}</div>` : ''}</div>`;
    const detail = `<div class="wd-tile-detail"><div class="wd-tile-head">${label}<span class="wd-tile-spacer"></span>${dayChip}${dot}${record}</div><div class="wd-tile-person">${patientHtml}${meta ? `<span class="wd-tile-meta" title="${escapeHtml(metaText)}">${meta}</span>` : ''}</div>${flags.length ? `<div class="wd-tile-flags">${flagHtml(3)}</div>` : ''}${taskCount ? `<span class="wd-tile-tasks" title="Việc cần làm"><i class="fa-solid fa-list-check" aria-hidden="true"></i> ${taskCount}</span>` : ''}${diagnosis ? `<div class="wd-tile-diagnosis" title="${escapeHtml(diagnosis)}">${escapeHtml(diagnosis)}</div>` : ''}${warningHtml ? `<div class="wd-tile-warnings">${warningHtml}</div>` : ''}</div>`;
    const emptyView = `<div class="wd-tile-empty-view"><div class="wd-tile-head">${label}</div><div class="wd-tile-empty-action"><span class="wd-tile-small-bed">${svg}</span>${readOnly ? '<span>Trống</span>' : `<button type="button" class="wd-tile-action" data-quick-admit="${escapeHtml(bed.id)}">+ Nhận</button>`}</div></div>`;
    const compactView = compact.replace('</div>', `${flags.length ? `<span class="wd-tile-compact-flags">${flagHtml(2)}</span>` : ''}</div>`);
    return `<div class="wd-tile is-${occupied ? gender : 'empty'} is-${status} dir-${direction}${due ? ' is-due' : ''}${selected ? ' is-selected' : ''}${highlight ? ' is-highlighted' : ''}${edit ? ' is-edit' : ' is-view'} is-${density}${mode === 'view' && density === 'compact' ? ' is-compact-view' : ''} color-${colorBy}${days.valid && days.days >= 14 ? ' days-long' : days.valid && days.days >= 7 ? ' days-watch' : ''}${Number(bed.w) === 2 ? ' is-wide' : ''}${Number(bed.h) === 2 ? ' is-tall' : ''}" data-bed-id="${escapeHtml(bed.id)}" aria-label="${escapeHtml(description)}">${edit ? editTile : density === 'compact' ? compactView : occupied ? detail : emptyView}${!edit && density === 'compact' && taskCount ? '<span class="wd-tile-task-dot" title="Có việc cần làm"></span>' : ''}</div>`;
}
