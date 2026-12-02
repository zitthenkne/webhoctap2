import { applyBedTemplate, createBedObj } from './ward-logic.js';

const overlaps = (a, b) => a.col < b.col + (b.w || 1) && a.col + (a.w || 1) > b.col && a.row < b.row + (b.h || 1) && a.row + (a.h || 1) > b.row;
const inBounds = (room, bed) => Number.isInteger(bed.col) && Number.isInteger(bed.row) && bed.col >= 0 && bed.row >= 0 && bed.col + (bed.w || 1) <= room.bedCols && bed.row + (bed.h || 1) <= room.bedRows;
const fits = (room, bed, others) => inBounds(room, bed) && !others.some(other => overlaps(bed, other)) && !(room.decorTiles || []).some(tile => overlaps(bed, tile));

const normalizedBedName = name => String(name ?? '').replace(/\s/g, '').toLocaleLowerCase();

export function nextBedName(room, prefix = 'G') {
    const names = new Set((room.beds || []).map(bed => normalizedBedName(bed.name)));
    for (let number = 1; ; number++) {
        const candidate = `${prefix}${number}`;
        if (!names.has(normalizedBedName(candidate))) return candidate;
    }
}

export function autoNameBeds(room, prefix = 'G') {
    const beds = [...(room.beds || [])].sort((a, b) => a.row - b.row || a.col - b.col);
    let namedRoom = { ...room, beds: [...(room.beds || [])] };
    for (const bed of beds) {
        if (String(bed.name ?? '').trim()) continue;
        const name = nextBedName(namedRoom, prefix);
        namedRoom.beds = namedRoom.beds.map(current => current.id === bed.id ? { ...current, name } : current);
    }
    return namedRoom;
}

export function bedsInRect(room, { c0, r0, c1, r1 }) {
    const rect = { col: Math.min(c0, c1), row: Math.min(r0, r1), w: Math.abs(c1 - c0) + 1, h: Math.abs(r1 - r0) + 1 };
    return (room.beds || []).filter(bed => overlaps(bed, rect)).map(bed => bed.id);
}

export function moveBeds(room, ids, dc, dr) {
    if (!Number.isInteger(dc) || !Number.isInteger(dr)) return null;
    const selected = new Set(ids), beds = room.beds || [];
    const others = beds.filter(bed => !selected.has(bed.id));
    const moved = beds.map(bed => selected.has(bed.id) ? { ...bed, col: bed.col + dc, row: bed.row + dr } : bed);
    if (moved.some(bed => selected.has(bed.id) && !fits(room, bed, others))) return null;
    return { ...room, beds: moved };
}

export function swapBeds(room, idA, idB) {
    const beds = room.beds || [], aIndex = beds.findIndex(bed => bed.id === idA), bIndex = beds.findIndex(bed => bed.id === idB);
    if (aIndex < 0 || bIndex < 0 || aIndex === bIndex) return null;
    const a = beds[aIndex], b = beds[bIndex];
    const candidate = [...beds];
    candidate[aIndex] = { ...a, col: b.col, row: b.row, w: b.w || 1, h: b.h || 1, dir: b.dir };
    candidate[bIndex] = { ...b, col: a.col, row: a.row, w: a.w || 1, h: a.h || 1, dir: a.dir };
    const valid = list => list.every((bed, index) => fits(room, bed, list.filter((_, other) => other !== index)));
    if (valid(candidate)) return { ...room, beds: candidate };
    const positionsOnly = [...beds];
    positionsOnly[aIndex] = { ...a, col: b.col, row: b.row };
    positionsOnly[bIndex] = { ...b, col: a.col, row: a.row };
    return valid(positionsOnly) ? { ...room, beds: positionsOnly } : null;
}

export function moveBedTo(room, id, col, row) {
    if (!Number.isInteger(col) || !Number.isInteger(row)) return null;
    const beds = room.beds || [], index = beds.findIndex(bed => bed.id === id);
    if (index < 0) return null;
    const moved = beds.map((bed, i) => i === index ? { ...bed, col, row } : bed);
    return fits(room, moved[index], moved.filter((_, i) => i !== index)) ? { ...room, beds: moved } : null;
}

export function resizeBedCount(room, count, { mode = 'fill', template } = {}) {
    const n = Math.min(48, Math.max(0, Math.floor(Number.isFinite(Number(count)) ? Number(count) : 0)));
    const originalCount = (room.beds || []).length;
    if (mode === 'reflow') {
        const layoutTemplate = template || room.layoutTemplate || '2rows';
        const laidOut = applyBedTemplate(room, layoutTemplate, n);
        const withNames = autoNameBeds(laidOut);
        return { room: { ...withNames, layoutTemplate: room.layoutTemplate }, removed: Math.max(0, originalCount - n), blocked: 0 };
    }
    let beds = [...(room.beds || [])], bedRows = room.bedRows, blocked = 0;
    if (n > beds.length) {
        while (beds.length < n) {
            let working = { ...room, bedRows, beds };
            let pos = findFreeCell(working);
            while (!pos && bedRows < 12) { bedRows++; working = { ...room, bedRows, beds }; pos = findFreeCell(working); }
            if (!pos) break;
            beds.push(createBedObj({ name: nextBedName({ ...room, beds }), ...pos }));
        }
    } else if (n < beds.length) {
        const ordered = [...beds].sort((a, b) => b.row - a.row || b.col - a.col);
        const remove = new Set();
        for (const bed of ordered) {
            if (beds.length - remove.size <= n) break;
            if (bed.occupied) { blocked++; continue; }
            remove.add(bed.id);
        }
        beds = beds.filter(bed => !remove.has(bed.id));
    }
    return { room: { ...room, bedRows, beds }, removed: originalCount - beds.length, blocked };
}

export function findFreeCell(room, w = 1, h = 1) {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) return null;
    for (let row = 0; row + h <= room.bedRows; row++) {
        for (let col = 0; col + w <= room.bedCols; col++) {
            if (fits(room, { col, row, w, h }, room.beds || [])) return { col, row };
        }
    }
    return null;
}

export function duplicateBeds(room, ids) {
    const selected = new Set(ids), beds = [...(room.beds || [])], newIds = [];
    for (const bed of room.beds || []) {
        if (!selected.has(bed.id)) continue;
        const pos = findFreeCell({ ...room, beds }, bed.w || 1, bed.h || 1);
        if (!pos) continue;
        const { id, patientName, age, gender, admitDate, examiner, diagnosis, clinicalNote, linkedRecordId, status, ...layout } = bed;
        const copy = createBedObj({ ...layout, ...pos, name: nextBedName({ ...room, beds }, 'G'), occupied: false });
        beds.push(copy); newIds.push(copy.id);
    }
    return { room: { ...room, beds }, newIds };
}

export function deleteBeds(room, ids) {
    const selected = new Set(ids);
    return { ...room, beds: (room.beds || []).filter(bed => !selected.has(bed.id)) };
}

export function alignBeds(room, ids, mode) {
    const steps = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
    if (!steps[mode]) return { ...room, beds: [...(room.beds || [])] };
    const selected = new Set(ids), beds = (room.beds || []).map(bed => ({ ...bed }));
    const moving = beds.filter(bed => selected.has(bed.id));
    moving.sort((a, b) => mode === 'left' ? a.col - b.col : mode === 'right' ? (b.col + (b.w || 1)) - (a.col + (a.w || 1)) : mode === 'top' ? a.row - b.row : (b.row + (b.h || 1)) - (a.row + (a.h || 1)));
    const [dc, dr] = steps[mode];
    for (const bed of moving) {
        const others = beds.filter(other => other !== bed);
        while (fits(room, { ...bed, col: bed.col + dc, row: bed.row + dr }, others)) { bed.col += dc; bed.row += dr; }
    }
    return { ...room, beds };
}

export function setBedsProp(room, ids, patch) {
    const selected = new Set(ids), beds = (room.beds || []).map(bed => ({ ...bed })), skipped = [];
    const changes = {};
    for (const key of ['dir', 'w', 'h']) if (Object.hasOwn(patch, key)) changes[key] = patch[key];
    for (let i = 0; i < beds.length; i++) {
        const bed = beds[i];
        if (!selected.has(bed.id)) continue;
        const next = { ...bed, ...changes };
        if ((next.w != null && ![1, 2].includes(next.w)) || (next.h != null && ![1, 2].includes(next.h)) || (next.dir != null && !['up', 'right', 'down', 'left'].includes(next.dir)) || !fits(room, next, beds.filter((_, index) => index !== i))) skipped.push(bed.id);
        else beds[i] = next;
    }
    return { room: { ...room, beds }, skipped };
}

export function layoutIssues(room) {
    const beds = room.beds || [], issues = [];
    for (let i = 0; i < beds.length; i++) {
        const bed = beds[i];
        if (!inBounds(room, bed)) issues.push({ type: 'outside', ids: [bed.id], msg: 'Giường nằm ngoài lưới.' });
        for (let j = i + 1; j < beds.length; j++) if (overlaps(bed, beds[j])) issues.push({ type: 'overlap', ids: [bed.id, beds[j].id], msg: 'Các giường chồng lên nhau.' });
        if ((room.decorTiles || []).some(tile => overlaps(bed, tile))) issues.push({ type: 'decor_overlap', ids: [bed.id], msg: 'Giường chồng lên vật dụng.' });
    }
    return issues;
}

export function createHistory(limit = 60) {
    const capacity = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 60;
    const past = [], future = [];
    const add = (stack, snap) => { if (capacity) { stack.push(structuredClone(snap)); if (stack.length > capacity) stack.shift(); } };
    return {
        push(snap) { add(past, snap); future.length = 0; },
        undo(current) { if (!past.length) return null; add(future, current); return structuredClone(past.pop()); },
        redo(current) { if (!future.length) return null; add(past, current); return structuredClone(future.pop()); },
        canUndo() { return past.length > 0; },
        canRedo() { return future.length > 0; },
        clear() { past.length = 0; future.length = 0; },
    };
}
