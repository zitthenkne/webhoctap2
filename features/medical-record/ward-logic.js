// Các phép biến đổi thuần cho sơ đồ bệnh phòng.
// Nhãn tình trạng dùng chung; `short` cho chỗ hẹp (tile, chip).
export const STATUS_LABELS = { stable: 'Ổn định', watch: 'Theo dõi', critical: 'Nặng', discharge: 'Chờ xuất viện' };
export const STATUS_SHORT = { ...STATUS_LABELS, discharge: 'Chờ XV' };
export const FLAG_DEFS = [
    { key: 'isolation', label: 'Cách ly', icon: 'fa-shield-virus', color: '#7a6fb0', bg: '#efeaff' },
    { key: 'fall', label: 'Nguy cơ té', icon: 'fa-person-falling', color: '#c98a1b', bg: '#fff3d6' },
    { key: 'allergy', label: 'Dị ứng', icon: 'fa-hand-dots', color: '#d9506a', bg: '#ffe4ea' },
    { key: 'npo', label: 'Nhịn ăn', icon: 'fa-utensils', color: '#3b82c4', bg: '#e6f1fb' },
    { key: 'dnr', label: 'DNR', icon: 'fa-heart-crack', color: '#54414b', bg: '#f3e9ee' },
];
const id = prefix => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
const integer = (v, fallback, min, max) => Math.min(max, Math.max(min, Number.isFinite(Number(v)) ? Math.floor(Number(v)) : fallback));

export const SIM_ROLES = [
    { key: 'nurse_station', label: 'Trạm ĐD', tone: 'mint' },
    { key: 'corridor', label: 'Hành lang', tone: 'cream' },
    { key: 'procedure', label: 'Thủ thuật', tone: 'lavender' },
    { key: 'on_call', label: 'P. Trực', tone: 'butter' },
    { key: 'stairs', label: 'Cầu thang', tone: 'sky' },
];
export const DECOR_KINDS = [
    { key: 'aisle', label: 'Lối đi' }, { key: 'desk', label: 'Bàn' },
    { key: 'cabinet', label: 'Tủ' }, { key: 'sink', label: 'Bồn rửa' },
    { key: 'door', label: 'Cửa' }, { key: 'window', label: 'Cửa sổ' },
    { key: 'pillar', label: 'Cột / Vách' },
];
export const BED_TEMPLATES = [
    { key: '2rows', label: 'Hai hàng', hint: 'Xếp giường thành hai hàng.' },
    { key: '1row', label: 'Một hàng', hint: 'Xếp giường theo một hàng.' },
    { key: 'grid2', label: 'Lưới 2 cột', hint: 'Xếp giường theo lưới hai cột.' },
    { key: 'grid3', label: 'Lưới 3 cột', hint: 'Xếp giường theo lưới ba cột.' },
    { key: 'grid4', label: 'Lưới 4 cột', hint: 'Xếp giường theo lưới bốn cột.' },
    { key: 'l_shape', label: 'Chữ L', hint: 'Xếp giường theo hình chữ L.' },
    { key: 'asym_mixed', label: 'Bất đối xứng', hint: 'Xếp hai phía với số giường khác nhau.' },
    { key: 'facing', label: 'Đối mặt', hint: 'Hai dãy giường hướng vào lối đi.' },
    { key: 'u_shape', label: 'Chữ U', hint: 'Giường ở ba cạnh hướng vào giữa.' },
    { key: 'perimeter', label: 'Quanh tường', hint: 'Giường quanh phòng hướng vào giữa.' },
    { key: 'pods', label: 'Cụm giường', hint: 'Các cụm hai nhân hai cách nhau bởi lối đi.' },
    { key: 'single_col', label: 'Một cột', hint: 'Xếp giường dọc theo cột.' },
    { key: 'clinic', label: 'Phòng khám', hint: 'Hai dãy sát tường chừa lối đi giữa.' },
];

export function calcHospitalDays(value, nowDate = new Date()) {
    const invalid = { valid: false, days: null, dayOrdinal: null, label: '', shortLabel: '' };
    const s = String(value || '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s), y, month, day;
    if (m) [, y, month, day] = m;
    else { m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); if (!m) return invalid; [, day, month, y] = m; }
    y = Number(y); month = Number(month); day = Number(day);
    const date = new Date(0); date.setUTCHours(0, 0, 0, 0); date.setUTCFullYear(y, month - 1, day);
    if (y < 1 || date.getUTCFullYear() !== y || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || !(nowDate instanceof Date) || !Number.isFinite(nowDate.getTime())) return invalid;
    const today = new Date(0); today.setUTCHours(0, 0, 0, 0); today.setUTCFullYear(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
    const days = Math.round((today - date) / 86400000);
    if (days < 0) return invalid;
    const dayOrdinal = days + 1;
    return { valid: true, days, dayOrdinal, label: days ? `${days} ngày (Ngày thứ ${dayOrdinal})` : 'Hôm nay (Ngày 1)', shortLabel: `N${dayOrdinal}` };
}

export function createBedObj(overrides = {}) {
    const bed = { id: id('BED'), name: '', col: 0, row: 0, dir: 'up', w: 1, h: 1, occupied: false, patientName: '', age: '', gender: '', admitDate: '', examiner: '', diagnosis: '', clinicalNote: '', admitReason: '', history: '', progressNote: '', monitorPlan: '', progressAt: '', vitals: null, progressLog: [], flags: [], tasks: [], linkedRecordId: '', status: '', ...overrides };
    bed.dir = ['up', 'right', 'down', 'left'].includes(bed.dir) ? bed.dir : 'up';
    bed.w = integer(bed.w, 1, 1, 2); bed.h = integer(bed.h, 1, 1, 2);
    return bed;
}
export function toggleFlag(bed, key) {
    if (!FLAG_DEFS.some(def => def.key === key)) return { ...bed };
    const flags = Array.isArray(bed.flags) ? bed.flags : [];
    return { ...bed, flags: flags.includes(key) ? flags.filter(flag => flag !== key) : [...flags, key] };
}
export function addTask(bed, { text, due } = {}) {
    return { ...bed, tasks: [...(bed.tasks || []), { id: id('TASK'), text: String(text ?? ''), due: due || null, done: false, createdAt: new Date().toISOString() }] };
}
export function toggleTask(bed, taskId) {
    return { ...bed, tasks: (bed.tasks || []).map(task => task.id === taskId ? { ...task, done: !task.done } : task) };
}
export function removeTask(bed, taskId) {
    return { ...bed, tasks: (bed.tasks || []).filter(task => task.id !== taskId) };
}
export function dueTasks(bed, now = new Date()) {
    return (bed?.tasks || []).filter(task => !task.done && (task.due == null || task.due <= localDay(now)));
}
export function rotateBed(bed) {
    const dirs = ['up', 'right', 'down', 'left'];
    return { ...bed, dir: dirs[(Math.max(0, dirs.indexOf(bed.dir)) + 1) % dirs.length] };
}
export function cycleBedSize(bed, bedCols = 12) {
    const w = bed.w || 1, h = bed.h || 1;
    if (w === 1 && h === 1 && bedCols >= 2) return { ...bed, w: 2, h: 1, dir: ['up', 'down'].includes(bed.dir || 'up') ? 'left' : bed.dir };
    if (w === 2 && h === 1) return { ...bed, w: 1, h: 2, dir: ['left', 'right'].includes(bed.dir) ? 'up' : (bed.dir || 'up') };
    return { ...bed, w: 1, h: 1 };
}
export function createRoomObj(overrides = {}) {
    const room = { id: id('ROOM'), name: '', kind: 'patient_room', simRole: 'other', col: 0, row: 0, w: 1, h: 1, bedCols: 2, bedRows: 1, doorSide: 'bottom', windowSide: 'top', aisleAfterRow: null, beds: [], decorTiles: [], ...overrides };
    room.w = integer(room.w, 1, 1, 2); room.h = integer(room.h, 1, 1, 2);
    room.bedCols = integer(room.bedCols, 2, 2, 12); room.bedRows = integer(room.bedRows, 1, 1, 12);
    return room;
}
export function createBoardObj({ title = '', departmentName = '', hospitalName = '', folderId = '', firstRoomName = 'Phòng 1', template = '2rows', bedCount = 4, gridCols = 4, gridRows = 2 } = {}) {
    const room = applyBedTemplate(createRoomObj({ name: firstRoomName }), template, bedCount);
    return { id: id('WARD'), title, departmentName, hospitalName, folderId, gridCols: integer(gridCols, 4, 2, 8), gridRows: integer(gridRows, 2, 2, 8), rooms: [room], _t: Date.now() };
}
export function applyBedTemplate(room, templateKey, count) {
    const n = integer(count, 0, 0, 48);
    let cols, rows;
    if (['facing', 'u_shape', 'perimeter', 'pods', 'single_col', 'clinic'].includes(templateKey)) {
        const positions = [];
        const add = (col, row, dir) => { if (positions.length < n && !positions.some(p => p.col === col && p.row === row)) positions.push({ col, row, dir }); };
        if (templateKey === 'facing') {
            cols = Math.max(2, Math.min(12, Math.ceil(n / 2))); rows = Math.max(2, Math.ceil(n / cols));
            for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) add(c, r, r % 2 ? 'up' : 'down');
        } else if (templateKey === 'single_col') {
            cols = Math.max(2, Math.ceil(n / 12)); rows = Math.max(1, Math.min(12, n));
            for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) add(c, r, 'up');
        } else if (templateKey === 'pods') {
            cols = 11; rows = 11;
            for (let pr = 0; pr < 11; pr += 3) for (let pc = 0; pc < 11; pc += 3)
                for (let r = pr; r < Math.min(pr + 2, 11); r++) for (let c = pc; c < Math.min(pc + 2, 11); c++) add(c, r, r === pr ? 'down' : 'up');
            cols = Math.max(2, ...positions.map(p => p.col + 1)); rows = Math.max(1, ...positions.map(p => p.row + 1));
        } else {
            // Mở rộng dần chu vi để giữ đủ giường.
            cols = 3; rows = 2;
            const capacity = () => templateKey === 'clinic' ? 2 * rows : templateKey === 'u_shape' ? cols + 2 * (rows - 1) : 2 * cols + 2 * (rows - 2);
            while (capacity() < n && (cols < 12 || rows < 12)) {
                if (templateKey === 'clinic' && rows < 12) rows++;
                else if (cols <= rows && cols < 12) cols++;
                else if (rows < 12) rows++;
                else cols++;
            }
            if (templateKey === 'clinic') {
                for (let r = 0; r < rows; r++) { add(0, r, 'right'); add(cols - 1, r, 'left'); }
            } else {
                for (let c = 0; c < cols; c++) add(c, 0, 'down');
                for (let r = 1; r < rows; r++) { add(0, r, 'right'); add(cols - 1, r, 'left'); }
                if (templateKey === 'perimeter') for (let c = 1; c < cols - 1; c++) add(c, rows - 1, 'up');
            }
            // Khi vượt sức chứa sát tường, giữ đủ giường ở các ô còn trống.
            for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) add(c, r, c < cols / 2 ? 'right' : 'left');
        }
        const beds = positions.map((pos, i) => createBedObj({ ...(room.beds?.[i] || {}), ...pos, w: 1, h: 1 }));
        return { ...room, bedCols: cols, bedRows: rows, aisleAfterRow: templateKey === 'facing' ? 0 : null, beds };
    }
    if (templateKey === 'l_shape' || templateKey === 'asym_mixed') {
        const positions = [];
        if (templateKey === 'l_shape') {
            const horizontal = Math.max(2, Math.ceil(n / 2));
            for (let col = 0; col < horizontal && positions.length < n; col++) positions.push({ col, row: 0, dir: 'up' });
            for (let row = 1; row < 12 && positions.length < n; row++) positions.push({ col: 0, row, dir: 'right' });
            for (let row = 1; row < 12 && positions.length < n; row++) for (let col = 1; col < 12 && positions.length < n; col++) positions.push({ col, row, dir: 'up' });
        } else {
            const left = Math.floor(n * 2 / 5), right = n - left;
            const perSide = Math.max(1, Math.ceil(Math.max(left, right) / 12));
            for (let i = 0; i < left; i++) positions.push({ col: Math.floor(i / 12), row: i % 12, dir: 'up' });
            for (let i = 0; i < right; i++) positions.push({ col: perSide + 1 + Math.floor(i / 12), row: i % 12, dir: 'left' });
        }
        const beds = positions.map((pos, i) => createBedObj({ ...(room.beds?.[i] || {}), ...pos, w: 1, h: 1 }));
        return { ...room, bedCols: Math.max(2, ...positions.map(p => p.col + 1)), bedRows: Math.max(1, ...positions.map(p => p.row + 1)), aisleAfterRow: null, beds };
    }
    if (templateKey === '2rows') { cols = Math.max(2, Math.ceil(n / 2)); rows = 2; }
    else if (templateKey === '1row') { cols = Math.max(2, n); rows = 1; }
    else { cols = Number(/^grid([234])$/.exec(templateKey)?.[1] || 2); rows = Math.max(1, Math.ceil(n / cols)); }
    // Giữ toàn bộ giường khi số lượng vượt sức chứa mặc định của mẫu.
    cols = Math.min(12, cols); rows = Math.max(rows, Math.ceil(n / cols));
    const beds = Array.from({ length: n }, (_, i) => createBedObj({ ...(room.beds?.[i] || {}), col: i % cols, row: Math.floor(i / cols), w: 1, h: 1 }));
    return { ...room, bedCols: cols, bedRows: rows, aisleAfterRow: templateKey === '2rows' ? 0 : null, beds };
}
export function setRoomDecorTile(room, col, row, kind) {
    if (!Number.isInteger(col) || !Number.isInteger(row) || col < 0 || row < 0) return room;
    const erase = !kind || kind === 'erase';
    if (!erase && (!DECOR_KINDS.some(item => item.key === kind) || (room.beds || []).some(bed => overlaps(bed, { col, row })))) return room;
    const decorTiles = (room.decorTiles || []).filter(tile => tile.col !== col || tile.row !== row);
    if (!erase) decorTiles.push({ col, row, kind });
    return { ...room, decorTiles };
}
const overlaps = (a, b) => a.col < b.col + (b.w || 1) && a.col + (a.w || 1) > b.col && a.row < b.row + (b.h || 1) && a.row + (a.h || 1) > b.row;
const setWallOpening = (room, kind, side, pos) => {
    if (!['top', 'right', 'bottom', 'left'].includes(side)) return room;
    const cells = ['top', 'bottom'].includes(side) ? room.bedCols : room.bedRows;
    const value = Number.isFinite(Number(pos)) && pos != null ? Number(pos) : 0.5;
    const steps = 2 * cells;
    return { ...room, [`${kind}Side`]: side, [`${kind}Pos`]: Math.round(Math.min(1, Math.max(0, value)) * steps) / steps };
};
export function setDoor(room, side, pos) { return setWallOpening(room, 'door', side, pos); }
export function setWindow(room, side, pos) { return setWallOpening(room, 'window', side, pos); }
export function mirrorRoom(room, axis) {
    if (!['h', 'v'].includes(axis)) return room;
    const horizontal = axis === 'h';
    const flipSide = side => horizontal ? ({ left: 'right', right: 'left' }[side] || side) : ({ top: 'bottom', bottom: 'top' }[side] || side);
    const flipDir = dir => horizontal ? ({ left: 'right', right: 'left' }[dir] || dir) : ({ up: 'down', down: 'up' }[dir] || dir);
    const transform = item => horizontal
        ? { ...item, col: room.bedCols - item.col - (item.w || 1) }
        : { ...item, row: room.bedRows - item.row - (item.h || 1) };
    return { ...room, doorSide: flipSide(room.doorSide), windowSide: flipSide(room.windowSide),
        aisleAfterRow: !horizontal && room.aisleAfterRow != null ? room.bedRows - 2 - room.aisleAfterRow : room.aisleAfterRow,
        beds: (room.beds || []).map(b => ({ ...transform(b), dir: flipDir(b.dir) })), decorTiles: (room.decorTiles || []).map(transform) };
}
export function rotateRoom(room) {
    const sides = { top: 'right', right: 'bottom', bottom: 'left', left: 'top' };
    const dirs = { up: 'right', right: 'down', down: 'left', left: 'up' };
    const transform = item => ({ ...item, col: room.bedRows - item.row - (item.h || 1), row: item.col });
    const rotatePos = (side, pos) => ['right', 'left'].includes(side) ? 1 - (pos ?? 0.5) : (pos ?? 0.5);
    return { ...room, bedCols: room.bedRows, bedRows: room.bedCols, doorSide: sides[room.doorSide] || room.doorSide,
        doorPos: rotatePos(room.doorSide, room.doorPos), windowSide: sides[room.windowSide] || room.windowSide,
        windowPos: rotatePos(room.windowSide, room.windowPos), aisleAfterRow: null,
        beds: (room.beds || []).map(b => ({ ...transform(b), w: b.h || 1, h: b.w || 1, dir: dirs[b.dir || 'up'] || b.dir })),
        decorTiles: (room.decorTiles || []).map(transform) };
}
export function rotateRoomCCW(room) { return rotateRoom(rotateRoom(rotateRoom(room))); }
export function orientRoomForPortrait(room) {
    if (room.bedCols <= room.bedRows) return { room, rotation: 0 };
    return room.doorSide === 'left'
        ? { room: rotateRoomCCW(room), rotation: -90 }
        : { room: rotateRoom(room), rotation: 90 };
}
export function resizeRoomGrid(room, cols, rows) {
    if (!Number.isInteger(cols) || cols < 2 || cols > 12 || !Number.isInteger(rows) || rows < 1 || rows > 12) return { room, dropped: ['Kích thước không hợp lệ'] };
    const dropped = [...(room.beds || []).filter(b => b.col < 0 || b.row < 0 || b.col + (b.w || 1) > cols || b.row + (b.h || 1) > rows).map(b => String(b.id)),
        ...(room.decorTiles || []).filter(t => t.col < 0 || t.row < 0 || t.col >= cols || t.row >= rows).map(t => `${t.kind}:${t.col},${t.row}`)];
    if (dropped.length) return { room, dropped };
    return { room: { ...room, bedCols: cols, bedRows: rows, aisleAfterRow: room.aisleAfterRow != null && room.aisleAfterRow < rows - 1 ? room.aisleAfterRow : null }, dropped };
}
export function insertGridLine(room, axis, index) {
    if (!['row', 'col'].includes(axis)) return room;
    const row = axis === 'row', size = row ? room.bedRows : room.bedCols, coord = row ? 'row' : 'col', span = row ? 'h' : 'w';
    if (!Number.isInteger(index) || index < 0 || index > size || size >= 12 || (room.beds || []).some(b => b[coord] < index && b[coord] + (b[span] || 1) > index)) return room;
    const shift = item => ({ ...item, [coord]: item[coord] >= index ? item[coord] + 1 : item[coord] });
    return { ...room, [row ? 'bedRows' : 'bedCols']: size + 1,
        aisleAfterRow: row && room.aisleAfterRow != null && index <= room.aisleAfterRow ? room.aisleAfterRow + 1 : room.aisleAfterRow,
        beds: (room.beds || []).map(shift), decorTiles: (room.decorTiles || []).map(shift) };
}
export function removeGridLine(room, axis, index) {
    if (!['row', 'col'].includes(axis)) return room;
    const row = axis === 'row', size = row ? room.bedRows : room.bedCols, coord = row ? 'row' : 'col', span = row ? 'h' : 'w';
    if (!Number.isInteger(index) || index < 0 || index >= size || size <= (row ? 1 : 2) || (room.beds || []).some(b => b[coord] <= index && b[coord] + (b[span] || 1) > index)) return room;
    const shift = item => ({ ...item, [coord]: item[coord] > index ? item[coord] - 1 : item[coord] });
    let aisle = room.aisleAfterRow;
    if (row && aisle != null) { if (index <= aisle) aisle--; if (aisle < 0 || aisle >= size - 2) aisle = null; }
    return { ...room, [row ? 'bedRows' : 'bedCols']: size - 1, aisleAfterRow: aisle,
        beds: (room.beds || []).map(shift), decorTiles: (room.decorTiles || []).filter(t => t[coord] !== index).map(shift) };
}
export function compactRoom(room) {
    const placed = [], decor = room.decorTiles || [];
    for (const bed of room.beds || []) {
        let pos = null;
        for (let r = 0; r < room.bedRows && !pos; r++) for (let c = 0; c < room.bedCols; c++) {
            const candidate = { ...bed, col: c, row: r };
            if (c + (bed.w || 1) <= room.bedCols && r + (bed.h || 1) <= room.bedRows && ![...placed, ...decor, ...(room.beds || []).filter(b => b !== bed && !placed.some(p => p.id === b.id))].some(other => other !== bed && overlaps(candidate, other))) { pos = candidate; break; }
        }
        placed.push(pos || { ...bed });
    }
    return { ...room, beds: placed };
}
export function renumberBeds(room, { prefix = 'G', start = 1, order = 'row' } = {}) {
    const sorted = [...(room.beds || [])].sort((a, b) => order === 'col' ? a.col - b.col || a.row - b.row : a.row - b.row || (order === 'snake' && a.row % 2 ? b.col - a.col : a.col - b.col));
    const names = new Map(sorted.map((bed, i) => [bed, `${prefix}${start + i}`]));
    return { ...room, beds: (room.beds || []).map(b => ({ ...b, name: names.get(b) })) };
}
export function packRoomPosition(rooms, roomId, targetCol, targetRow, gridCols) {
    const out = rooms.map(r => ({ ...r })), moving = out.find(r => String(r.id) === String(roomId));
    if (!moving || !Number.isInteger(targetCol) || !Number.isInteger(targetRow) || !Number.isInteger(gridCols) || targetCol < 0 || targetRow < 0 || targetCol + (moving.w || 1) > gridCols) return out;
    const old = { col: moving.col, row: moving.row }, target = { ...moving, col: targetCol, row: targetRow };
    const others = out.filter(r => r !== moving), hits = others.filter(r => overlaps(target, r));
    if (hits.length === 1 && (hits[0].w || 1) === (moving.w || 1) && (hits[0].h || 1) === (moving.h || 1)) {
        const swap = { ...hits[0], ...old };
        if (!overlaps(target, swap) && !others.some(r => r !== hits[0] && overlaps(swap, r))) { Object.assign(hits[0], old); Object.assign(moving, target); return out; }
    }
    if (!hits.length) { Object.assign(moving, target); return out; }
    // Tìm theo khoảng cách Manhattan, rồi hàng/cột để kết quả ổn định.
    const maxRow = Math.max(targetRow, ...others.map(r => r.row + (r.h || 1)), 0) + (moving.h || 1);
    const candidates = [];
    for (let row = 0; row <= maxRow; row++) for (let col = 0; col + (moving.w || 1) <= gridCols; col++) candidates.push({ col, row });
    candidates.sort((a, b) => (Math.abs(a.col-targetCol)+Math.abs(a.row-targetRow)) - (Math.abs(b.col-targetCol)+Math.abs(b.row-targetRow)) || a.row-b.row || a.col-b.col);
    const pos = candidates.find(p => !others.some(r => overlaps({ ...moving, ...p }, r)));
    if (pos) Object.assign(moving, pos);
    return out;
}
export function packBedPosition(beds, bedId, targetCol, targetRow, bedCols, bedRows) {
    const out = beds.map(b => ({ ...b })), moving = out.find(b => String(b.id) === String(bedId));
    const w = moving?.w || 1, h = moving?.h || 1;
    if (!moving || !Number.isInteger(bedCols) || !Number.isInteger(targetCol) || !Number.isInteger(targetRow) || targetCol < 0 || targetCol + w > bedCols || targetRow < 0 || targetRow + h > 12) return { beds: out, bedRows };
    const target = { ...moving, col: targetCol, row: targetRow }, others = out.filter(b => b !== moving);
    const hits = others.filter(b => overlaps(target, b));
    if (hits.length === 1 && (hits[0].w || 1) === w && (hits[0].h || 1) === h) {
        const swap = { ...hits[0], col: moving.col, row: moving.row };
        if (!overlaps(target, swap) && !others.some(b => b !== hits[0] && overlaps(swap, b))) { Object.assign(hits[0], { col: moving.col, row: moving.row }); Object.assign(moving, target); return { beds: out, bedRows: Math.max(bedRows, targetRow + h) }; }
    }
    if (!hits.length) Object.assign(moving, target);
    else {
        const candidates = [];
        for (let row = 0; row + h <= 12; row++) for (let col = 0; col + w <= bedCols; col++) candidates.push({ col, row });
        candidates.sort((a, b) => (Math.abs(a.col-targetCol)+Math.abs(a.row-targetRow)) - (Math.abs(b.col-targetCol)+Math.abs(b.row-targetRow)) || a.row-b.row || a.col-b.col);
        const pos = candidates.find(p => !others.some(b => overlaps({ ...moving, ...p }, b)));
        if (pos) Object.assign(moving, pos);
    }
    return { beds: out, bedRows: Math.max(bedRows, moving.row + h) };
}
const progressVitals = item => ['m', 'ha', 't', 'nt', 'spo2'].some(key => item?.[key] != null && item[key] !== '')
    ? Object.fromEntries(['m', 'ha', 't', 'nt', 'spo2'].map(key => [key, item[key] ?? ''])) : null;
const localDateTime = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
export function newProgressEntry(partial = {}) {
    return { id: id('PROGRESS'), dt: localDateTime(), note: '', plan: '', vitals: null, ...partial };
}
export function progressEntries(bed = {}) {
    const log = Array.isArray(bed.progressLog) ? bed.progressLog.filter(entry => entry && typeof entry === 'object' && !Array.isArray(entry)) : [];
    const entries = log.length ? log : (bed.progressNote || bed.monitorPlan ? [{ id: 'legacy', dt: bed.progressAt || '', note: bed.progressNote || '', plan: bed.monitorPlan || '', vitals: bed.vitals || null }] : []);
    return entries.map(entry => ({ ...entry })).sort((a, b) => String(a.dt || '').localeCompare(String(b.dt || '')));
}
export function groupProgressByDay(bed = {}) {
    const groups = new Map();
    for (const entry of progressEntries(bed)) {
        const date = String(entry.dt || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        if (!groups.has(date)) {
            const elapsed = calcHospitalDays(bed.admitDate, new Date(`${date}T00:00:00Z`));
            groups.set(date, { date, label: `${date.slice(8, 10)}/${date.slice(5, 7)}`, hospitalDay: elapsed.valid ? elapsed.dayOrdinal : null, entries: [] });
        }
        groups.get(date).entries.push(entry);
    }
    return [...groups.values()].map(group => ({ ...group, entries: group.entries.sort((a, b) => String(b.dt || '').localeCompare(String(a.dt || ''))) })).sort((a, b) => b.date.localeCompare(a.date));
}
export function withProgressLog(bed = {}, log = []) {
    const progressLog = (Array.isArray(log) ? log : []).map(entry => ({ ...entry }));
    const latest = [...progressLog].sort((a, b) => String(b.dt || '').localeCompare(String(a.dt || '')))[0];
    return { ...bed, progressLog, progressNote: latest?.note || '', monitorPlan: latest?.plan || '', progressAt: latest?.dt || '', vitals: latest?.vitals || null };
}
const bedPositionKeys = ['id', 'name', 'col', 'row', 'w', 'h', 'dir'];
const localDay = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function vitalFlags(vitals = {}) {
    const number = value => {
        if (value == null || String(value).trim() === '') return null;
        const n = Number(String(value).trim().replace(',', '.'));
        return Number.isFinite(n) ? n : null;
    };
    const flag = (value, high, low) => value == null ? '' : high(value) ? 'high' : low(value) ? 'low' : '';
    const v = vitals || {};
    return {
        m: flag(number(v.m), n => n > 100, n => n < 50),
        ha: flag(number(String(v.ha ?? '').split('/')[0]), n => n >= 160, n => n < 90),
        t: flag(number(v.t), n => n >= 38, n => n < 36),
        nt: flag(number(v.nt), n => n > 24, n => n < 10),
        spo2: flag(number(v.spo2), () => false, n => n < 94),
    };
}

export function progressDue(bed, now = new Date()) {
    return Boolean(bed?.occupied) && !progressEntries(bed).some(entry => String(entry.dt || '').slice(0, 10) === localDay(now));
}

export function roomSummary(room, now = new Date()) {
    const beds = room?.beds || [];
    const summary = { total: beds.length, occupied: 0, empty: 0, male: 0, female: 0, critical: 0, watch: 0, due: 0, longStay: 0 };
    for (const bed of beds) {
        if (!bed.occupied) { summary.empty++; continue; }
        summary.occupied++;
        if (bed.gender === 'male') summary.male++;
        if (bed.gender === 'female') summary.female++;
        if (bed.status === 'critical') summary.critical++;
        if (bed.status === 'watch') summary.watch++;
        if (progressDue(bed, now)) summary.due++;
        const stay = calcHospitalDays(bed.admitDate, now);
        if (stay.valid && stay.days >= 14) summary.longStay++;
    }
    return summary;
}

export function todayTasks(room, now = new Date()) {
    const tasks = [];
    for (const bed of room?.beds || []) {
        if (!bed.occupied) continue;
        const add = (kind, label) => tasks.push({ bedId: bed.id, kind, label });
        if (progressDue(bed, now)) add('due', 'Chưa khám');
        if (bed.status === 'critical') add('critical', 'Nặng');
        const stay = calcHospitalDays(bed.admitDate, now);
        if (stay.valid && stay.days >= 14) add('longStay', 'Nằm lâu');
        if (stay.valid && stay.days === 0) add('new', 'Nhập hôm nay');
    }
    return tasks;
}

export function roomFlow(room, now = new Date()) {
    return { admittedToday: (room?.beds || []).filter(bed => bed.occupied && calcHospitalDays(bed.admitDate, now).days === 0).length };
}

export function deptStats(board, now = new Date()) {
    const stats = { total: 0, occupied: 0, empty: 0, critical: 0, watch: 0, due: 0, admittedToday: 0, avgStay: null, byRoom: [] };
    const stays = [];
    for (const room of board?.rooms || []) {
        if (room.kind === 'sim_room') continue;
        const summary = roomSummary(room, now);
        for (const key of ['total', 'occupied', 'empty', 'critical', 'watch', 'due']) stats[key] += summary[key];
        stats.byRoom.push({ roomId: room.id, name: room.name, occupied: summary.occupied, total: summary.total });
        for (const bed of room.beds || []) {
            if (!bed.occupied) continue;
            const stay = calcHospitalDays(bed.admitDate, now);
            if (stay.valid) { stays.push(stay.days); if (stay.days === 0) stats.admittedToday++; }
        }
    }
    if (stays.length) stats.avgStay = Math.round(stays.reduce((sum, days) => sum + days, 0) / stays.length * 10) / 10;
    return stats;
}

export function maskName(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    return words.length < 2 ? (words[0] || '') : `${words.slice(0, -1).map(word => `${Array.from(word)[0]}.`).join('')} ${words.at(-1)}`;
}

export function handoverText(room, { now = new Date(), hideNames = false } = {}) {
    const beds = room?.beds || [];
    const occupied = beds.filter(bed => bed.occupied);
    const date = localDay(now).split('-').reverse().join('/');
    const lines = [`${room?.name || ''} · ${date} · ${occupied.length}/${beds.length} giường`];
    for (const bed of occupied) {
        const stay = calcHospitalDays(bed.admitDate, now);
        const latest = progressEntries(bed).at(-1);
        lines.push(`${bed.name || ''} · ${hideNames ? maskName(bed.patientName) : (bed.patientName || '')} · ${bed.age ?? ''}t · ${stay.shortLabel} · ${bed.diagnosis || ''}`);
        lines.push(`  Diễn tiến: ${latest?.note || ''} — Xử trí: ${latest?.plan || ''}`);
    }
    return lines.join('\n');
}

export function dischargeBed(bed) {
    const position = Object.fromEntries(bedPositionKeys.map(key => [key, bed[key]]));
    return { ...position, occupied: false, patientName: '', age: '', gender: '', admitDate: '', examiner: '', diagnosis: '', clinicalNote: '', admitReason: '', history: '', progressNote: '', monitorPlan: '', progressAt: '', vitals: null, progressLog: [], linkedRecordId: '', status: '' };
}

export function transferPatient(beds, fromId, toId) {
    const from = beds.find(bed => bed.id === fromId), to = beds.find(bed => bed.id === toId);
    if (!from || !to || from === to) return beds;
    const position = bed => Object.fromEntries(Object.entries(bed).filter(([key]) => bedPositionKeys.includes(key)));
    const patient = bed => Object.fromEntries(Object.entries(bed).filter(([key]) => !bedPositionKeys.includes(key)));
    return beds.map(bed => bed === from ? { ...position(from), ...patient(to) } : bed === to ? { ...position(to), ...patient(from) } : bed);
}

export const normalizeVi = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
export function matchBed(bed, q) {
    const needle = normalizeVi(q).trim();
    return !needle || ['name', 'patientName', 'diagnosis', 'clinicalNote', 'admitReason', 'history', 'progressNote', 'monitorPlan']
        .some(key => normalizeVi(bed?.[key]).includes(needle));
}
export function suggestBeds(room, { gender } = {}) {
    const beds = room?.beds || [], markers = [...(room?.decorTiles || []), ...(room?.doors || []), ...(room?.door ? [room.door] : [])]
        .filter(item => /door|cua|station|tram/.test(normalizeVi(item.type || item.kind || item.role || item.name)) || item === room?.door);
    return beds.filter(bed => !bed.occupied).map(bed => {
        const adjacent = beds.filter(other => other.occupied && Math.abs((other.col || 0) - (bed.col || 0)) + Math.abs((other.row || 0) - (bed.row || 0)) === 1);
        const same = gender && adjacent.some(other => other.gender === gender), mixed = gender && adjacent.some(other => other.gender && other.gender !== gender);
        const side = room?.doorSide, doorDistance = side === 'left' ? bed.col : side === 'right' ? room.bedCols - 1 - bed.col : side === 'top' ? bed.row : side === 'bottom' ? room.bedRows - 1 - bed.row : Infinity;
        const distance = Math.min(doorDistance, ...markers.filter(m => Number.isFinite(m.col) && Number.isFinite(m.row)).map(m => Math.abs(m.col - bed.col) + Math.abs(m.row - bed.row)));
        const near = distance <= 2;
        return { bedId: bed.id, score: (same ? 10 : 0) - (mixed ? 10 : 0) + (near ? 2 : 0), reason: [same && 'Cạnh giường cùng giới', mixed && 'Cạnh giường khác giới', near && 'Gần trạm hoặc cửa'].filter(Boolean).join(' · ') || 'Giường trống' };
    }).sort((a, b) => b.score - a.score);
}
export function suggestBedsInBoard(board, { gender, roomId } = {}) {
    return (board?.rooms || []).filter(room => roomId == null || String(room.id) === String(roomId))
        .flatMap(room => suggestBeds(room, { gender }).map(item => ({ roomId: room.id, ...item }))).sort((a, b) => b.score - a.score);
}
export function nextBedNumber(room) {
    const names = new Set((room?.beds || []).map(bed => normalizeVi(bed.name).replace(/\s/g, '')));
    for (let n = 1; ; n++) if (!names.has(`g${n}`) && !names.has(`giuong${n}`) && !names.has(String(n))) return `G${n}`;
}
export function duplicateBed(room, bedId) {
    const beds = room?.beds || [], source = beds.find(bed => bed.id === bedId);
    if (!source) return room;
    const overlap = (a, b) => a.col < b.col + (b.w || 1) && a.col + (a.w || 1) > b.col && a.row < b.row + (b.h || 1) && a.row + (a.h || 1) > b.row;
    const cells = [];
    for (let row = 0; row + (source.h || 1) <= room.bedRows; row++) for (let col = 0; col + (source.w || 1) <= room.bedCols; col++) {
        const candidate = { ...source, col, row };
        if (![...beds, ...(room.decorTiles || [])].some(other => overlap(candidate, other))) cells.push(candidate);
    }
    cells.sort ( (a, b) => (Math.abs(a.col - source.col) + Math.abs(a.row - source.row)) - (Math.abs(b.col - source.col) + Math.abs(b.row - source.row)) || a.row - b.row || a.col - b.col);
    if (!cells.length) return room;
    const clean = dischargeBed(cells[0]);
    return { ...room, beds: [...beds, createBedObj({ ...clean, id: id('BED'), name: nextBedNumber(room) })] };
}
export function cloneRoomLayout(src, dst) {
    if ((dst?.beds || []).some(bed => bed.occupied)) throw new Error('Phòng đích đang có bệnh nhân');
    const beds = (src?.beds || []).map(bed => createBedObj({ ...dischargeBed(bed), id: id('BED') }));
    return { ...dst, bedCols: src.bedCols, bedRows: src.bedRows, doorSide: src.doorSide, windowSide: src.windowSide, aisleAfterRow: src.aisleAfterRow, layoutTemplate: src.layoutTemplate, decorTiles: (src.decorTiles || []).map(tile => ({ ...tile })), beds };
}
export function sortBeds(beds, key = 'bed') {
    const rank = { critical: 0, watch: 1, discharge: 2, stable: 3 };
    const compare = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'vi', { numeric: true, sensitivity: 'base' });
    return [...(beds || [])].sort((a, b) => {
        if (key === 'days') return (calcHospitalDays(b.admitDate).days ?? -1) - (calcHospitalDays(a.admitDate).days ?? -1) || compare(a.name, b.name);
        if (key === 'status') return (rank[a.status] ?? 4) - (rank[b.status] ?? 4) || compare(a.name, b.name);
        return compare(key === 'name' ? a.patientName : a.name, key === 'name' ? b.patientName : b.name) || compare(a.name, b.name);
    });
}
export function parseAge(input, now = new Date()) {
    const text = String(input ?? '').trim();
    if (!/^\d{1,4}$/.test(text) || !(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
    const number = Number(text), age = text.length === 4 ? now.getFullYear() - number : number;
    return age >= 0 && age <= 150 ? age : null;
}
export function diagnosisSuggestions(board, limit = 8) {
    const counts = new Map();
    for (const room of board?.rooms || []) for (const bed of room.beds || []) {
        const label = String(bed.diagnosis || '').trim(), key = normalizeVi(label);
        if (key) { const entry = counts.get(key) || { label, count: 0 }; entry.count++; counts.set(key, entry); }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'vi')).slice(0, Math.max(0, limit)).map(entry => entry.label);
}
export function boardHeat(board) {
    return (board?.rooms || []).map(room => { const s = roomSummary(room); return { roomId: room.id, occupancy: s.total ? s.occupied / s.total : 0, critical: s.critical, due: s.due, longStay: s.longStay }; });
}
export function swapPatients(room, bedA, bedB) {
    return { ...room, beds: transferPatient(room?.beds || [], typeof bedA === 'object' ? bedA?.id : bedA, typeof bedB === 'object' ? bedB?.id : bedB) };
}
export function mapRecordToBed(rec = {}) {
    const hc = rec.hanhChinh || {}, raw = String(hc.gioiTinh || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const gender = ['nam', 'male', 'm'].includes(raw) ? 'male' : ['nu', 'female', 'f'].includes(raw) ? 'female' : '';
    const theoDoi = Array.isArray(rec.theoDoi) ? rec.theoDoi.filter(item => item && typeof item === 'object' && !Array.isArray(item)) : [];
    const progressLog = theoDoi.map(item => ({ id: item.id || id('PROGRESS'), dt: item.dt || '', note: item.dienTien || '', plan: item.xuTri || '', vitals: progressVitals(item) })).sort((a, b) => String(a.dt || '').localeCompare(String(b.dt || '')));
    const latest = [...theoDoi].sort((a, b) => String(b.dt || '').localeCompare(String(a.dt || '')))[0];
    const vitals = latest && ['m', 'ha', 't', 'nt', 'spo2'].some(key => latest[key] != null && latest[key] !== '')
        ? Object.fromEntries(['m', 'ha', 't', 'nt', 'spo2'].map(key => [key, latest[key] ?? ''])) : null;
    return { patientName: hc.hoTen || '', age: hc.tuoi ?? hc.namSinh ?? '', gender, admitDate: hc.ngayVaoVien || '', examiner: rec.sinhVien?.hoTen || '', diagnosis: rec.chanDoanXacDinh || rec.chanDoanSoBo || '', clinicalNote: rec.tomTatBenhAn || rec.huongDieuTri || '', admitReason: rec.lyDoVaoVien || '', history: typeof rec.benhSu === 'string' ? rec.benhSu : '', progressNote: latest?.dienTien || '', monitorPlan: latest?.xuTri || (typeof rec.huongDieuTri === 'string' ? rec.huongDieuTri : '') || '', progressAt: latest?.dt || '', vitals, progressLog, linkedRecordId: rec.id || '', occupied: true };
}
export function extractRoomShareDoc(board, roomId) {
    const room = (board.rooms || []).find(r => String(r.id) === String(roomId));
    if (!room) return null;
    const { isPublic, publicUntil, sharedWith, editors, sharedBy, sharedRooms, ...base } = board;
    const copy = structuredClone(room);
    const hideNames = room.shareHideNames !== false;
    if (hideNames) copy.beds = (copy.beds || []).map(bed => ({ ...bed, patientName: maskName(bed.patientName) }));
    return { ...base, id: `${board.id}__room__${roomId}`, rooms: [copy], scopeRoomId: roomId, parentBoardId: board.id, hideNames };
}
export function wardStats(board, roomId) {
    const stats = { totalBeds: 0, occupiedBeds: 0, emptyBeds: 0, maleCount: 0, femaleCount: 0, criticalCount: 0, watchCount: 0, patientRooms: 0, simRooms: 0 };
    for (const room of board?.rooms || []) {
        if (roomId != null && String(room.id) !== String(roomId)) continue;
        if (room.kind === 'sim_room') { stats.simRooms++; continue; }
        stats.patientRooms++;
        for (const bed of room.beds || []) {
            stats.totalBeds++;
            if (!bed.occupied) { stats.emptyBeds++; continue; }
            stats.occupiedBeds++;
            if (bed.gender === 'male') stats.maleCount++; if (bed.gender === 'female') stats.femaleCount++;
            if (bed.status === 'critical') stats.criticalCount++; if (bed.status === 'watch') stats.watchCount++;
        }
    }
    return stats;
}
