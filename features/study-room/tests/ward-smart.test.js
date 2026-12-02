import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as W from '../../medical-record/ward-logic.js';

const room = () => ({ id: 'r', bedCols: 3, bedRows: 2, beds: [
    W.createBedObj({ id: 'a', name: 'G1', col: 0, row: 0, occupied: true, patientName: 'Đặng An', gender: 'male', diagnosis: 'Viêm phổi', admitDate: '2020-01-01' }),
    W.createBedObj({ id: 'b', name: 'G2', col: 1, row: 0 }),
] });
test('việc hôm nay và lượt nhập theo ngày địa phương', () => {
    const now = new Date(2026, 4, 15, 12), r = { beds: [
        { id: 'a', occupied: true, status: 'critical', admitDate: '2026-05-01', progressLog: [] },
        { id: 'b', occupied: true, admitDate: '2026-05-15', progressLog: [{ dt: '2026-05-15T08:00', note: 'Đã khám' }] },
        { id: 'c', occupied: false, admitDate: '2026-05-15', status: 'critical' },
    ] };
    assert.deepEqual(W.todayTasks(r, now), [
        { bedId: 'a', kind: 'due', label: 'Chưa khám' }, { bedId: 'a', kind: 'critical', label: 'Nặng' },
        { bedId: 'a', kind: 'longStay', label: 'Nằm lâu' }, { bedId: 'b', kind: 'new', label: 'Nhập hôm nay' },
    ]);
    assert.deepEqual(W.roomFlow(r, now), { admittedToday: 1 });
    assert.deepEqual(W.todayTasks(null, now), []);
});
test('L1–L4: tìm và gợi ý giường', () => {
    const r = room(), before = JSON.stringify(r);
    assert.equal(W.normalizeVi('ĐẶNG'), 'dang');
    assert.ok(W.matchBed(r.beds[0], 'viem phoi'));
    assert.ok(!W.matchBed(r.beds[0], 'khong co'));
    assert.equal(W.suggestBeds(r, { gender: 'male' })[0].bedId, 'b');
    assert.match(W.suggestBeds(r, { gender: 'male' })[0].reason, /cùng giới/);
    assert.equal(W.suggestBedsInBoard({ rooms: [r] }, { roomId: 'r' })[0].roomId, 'r');
    assert.deepEqual(W.suggestBedsInBoard({ rooms: [r] }, { roomId: 'x' }), []);
    assert.equal(JSON.stringify(r), before);
});
test('L5–L8: bố cục và sắp xếp không đổi dữ liệu gốc', () => {
    const r = room(), before = JSON.stringify(r);
    assert.equal(W.nextBedNumber(r), 'G3');
    const copy = W.duplicateBed(r, 'a');
    assert.equal(copy.beds.length, 3); assert.equal(copy.beds[2].occupied, false); assert.equal(copy.beds[2].patientName, '');
    assert.throws(() => W.cloneRoomLayout(r, r));
    const dst = W.cloneRoomLayout(r, { id: 'dst', beds: [] });
    assert.equal(dst.beds[0].occupied, false); assert.notEqual(dst.beds[0].id, 'a');
    for (const key of ['bed', 'days', 'status', 'name']) assert.equal(W.sortBeds(r.beds, key).length, 2);
    assert.equal(JSON.stringify(r), before);
});
test('L9–L12: tuổi, chẩn đoán, thống kê và đổi giường', () => {
    const now = new Date(2026, 0, 1), r = room(), board = { rooms: [r] };
    assert.equal(W.parseAge('48', now), 48); assert.equal(W.parseAge('1975', now), 51);
    assert.equal(W.parseAge('2030', now), null); assert.equal(W.parseAge('abc', now), null);
    assert.deepEqual(W.diagnosisSuggestions(board), ['Viêm phổi']);
    assert.equal(W.boardHeat(board)[0].occupancy, 0.5);
    const swapped = W.swapPatients(r, 'a', 'b');
    assert.equal(swapped.beds[1].patientName, 'Đặng An'); assert.equal(swapped.beds[0].id, 'a');
    assert.equal(r.beds[0].patientName, 'Đặng An');
});
test('L13–L14: trạng thái và lịch sử ra viện', async () => {
    const memory = new Map(); globalThis.localStorage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
    let source = await readFile(new URL('../../medical-record/ward-store.js', import.meta.url), 'utf8');
    source = source.replace(/^import .*;\s*$/gm, '').replace(/^export \* from .*;\s*$/gm, '');
    source = 'const db = {}; const sessionUser = () => null;\n' + source;
    const store = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    assert.equal(store.getSyncState('missing'), null); assert.equal(store.pendingCount(), 0);
    store.saveBoard({ id: 'b', rooms: [] }); assert.equal(store.getSyncState('b').state, 'local');
    assert.equal(store.getSyncState('b').lastSyncedAt, null); assert.equal(store.pendingCount(), 1);
    const bed = room().beds[0], entry = store.recordDischarge('b', 'r', bed); bed.patientName = 'Changed';
    store.recordDischarge('b', 'other', bed); store.recordDischarge('other', 'r', bed);
    assert.equal(store.dischargesToday('b', 'r'), 1); assert.equal(store.dischargesToday('b', 'missing'), 0);
    assert.equal(store.listDischarges('b').find(item => item.id === entry.id).bed.patientName, 'Đặng An');
    assert.equal(store.listDischarges('other').length, 1); store.removeDischarge('b', entry.id);
    assert.equal(store.dischargesToday('b', 'r'), 0); delete globalThis.localStorage;
});
