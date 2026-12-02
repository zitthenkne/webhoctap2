import test from 'node:test';
import assert from 'node:assert/strict';
import { bedsInRect, moveBeds, moveBedTo, swapBeds, resizeBedCount, duplicateBeds, deleteBeds, alignBeds, setBedsProp, findFreeCell, layoutIssues, createHistory, nextBedName, autoNameBeds } from '../../medical-record/ward-layout-ops.js';

const makeRoom = () => ({ bedCols: 5, bedRows: 3, beds: [
    { id: 'a', name: 'A', col: 0, row: 0, w: 2, h: 1, occupied: true, patientName: 'An', age: '20', gender: 'nam', diagnosis: 'X', status: 'ill' },
    { id: 'b', name: 'B', col: 3, row: 0 },
], decorTiles: [{ col: 2, row: 1, kind: 'desk' }] });

test('chọn hình chữ nhật và di chuyển cả nhóm an toàn', () => {
    const room = makeRoom(), original = structuredClone(room);
    assert.deepEqual(bedsInRect(room, { c0: 1, r0: 0, c1: 1, r1: 0 }), ['a']);
    assert.deepEqual(bedsInRect(room, { c0: 3, r0: 1, c1: 0, r1: 0 }), ['a', 'b']);
    assert.equal(moveBeds(room, ['a'], 2, 0), null);
    assert.equal(moveBeds(room, ['a'], 1, 1), null);
    assert.equal(moveBeds(room, ['a'], -1, 0), null);
    assert.deepEqual(moveBeds(room, ['a', 'b'], 0, 2).beds.map(b => b.row), [2, 2]);
    assert.deepEqual(room, original);
});

test('đổi chỗ và di chuyển một giường không mutate, kiểm tra va chạm', () => {
    const room = { bedCols: 3, bedRows: 2, beds: [{ id: 'a', col: 0, row: 0 }, { id: 'b', col: 2, row: 0 }], decorTiles: [] };
    const original = structuredClone(room);
    assert.deepEqual(swapBeds(room, 'a', 'b').beds.map(b => [b.col, b.row]), [[2, 0], [0, 0]]);
    assert.equal(swapBeds({ ...room, bedCols: 1 }, 'a', 'b'), null);
    assert.deepEqual(moveBedTo(room, 'a', 1, 1).beds[0], { ...room.beds[0], col: 1, row: 1 });
    assert.equal(moveBedTo(room, 'a', 2, 0), null);
    assert.deepEqual(room, original);
});

test('resize fill tăng giảm và reflow giữ dữ liệu bệnh nhân theo thứ tự', () => {
    const room = { bedCols: 2, bedRows: 1, beds: [{ id: 'a', name: 'G1', col: 0, row: 0 }, { id: 'b', name: 'G2', col: 1, row: 0, occupied: true, patientName: 'An' }], decorTiles: [] };
    const grown = resizeBedCount(room, 3).room;
    assert.equal(grown.bedRows, 2); assert.equal(grown.beds[2].name, 'G3'); assert.deepEqual([grown.beds[2].col, grown.beds[2].row], [0, 1]);
    const shrunk = resizeBedCount(room, 1);
    assert.equal(shrunk.room.beds.length, 1); assert.equal(shrunk.room.beds[0].id, 'b'); assert.equal(shrunk.blocked, 1); assert.equal(shrunk.removed, 1);
    const reflow = resizeBedCount(room, 2, { mode: 'reflow' }).room;
    assert.equal(reflow.beds[0].patientName, ''); assert.equal(reflow.beds[1].patientName, 'An');
});

test('tìm chỗ, sao chép giường trống và xóa theo id', () => {
    const room = makeRoom();
    assert.deepEqual(findFreeCell(room, 2, 1), { col: 0, row: 1 });
    const result = duplicateBeds(room, ['a', 'b']);
    assert.equal(result.newIds.length, 2);
    const copy = result.room.beds[2];
    assert.notEqual(copy.id, 'a'); assert.equal(copy.name, 'G1');
    for (const key of ['patientName', 'age', 'gender', 'diagnosis', 'status']) assert.equal(copy[key], '');
    assert.equal(copy.occupied, false); assert.deepEqual([copy.col, copy.row], [0, 1]);
    const unnamed = duplicateBeds({ bedCols: 2, bedRows: 1, beds: [{ id: 'empty', name: '', col: 0, row: 0 }], decorTiles: [] }, ['empty']);
    assert.equal(unnamed.room.beds[1].name, 'G1');
    assert.equal(deleteBeds(result.room, result.newIds).beds.length, 2);
    const full = { bedCols: 1, bedRows: 1, beds: [{ id: 'x', col: 0, row: 0 }], decorTiles: [] };
    assert.equal(findFreeCell(full), null); assert.deepEqual(duplicateBeds(full, ['x']).newIds, []);
    assert.equal(room.beds.length, 2);
});

test('tên giường tiếp theo bỏ qua tên đã có, tự điền theo hàng cột mà không mutate', () => {
    const room = { beds: [
        { id: 'later', name: '', row: 1, col: 0 },
        { id: 'named', name: ' g 1 ', row: 0, col: 1 },
        { id: 'first', name: '', row: 0, col: 0 },
    ] };
    assert.equal(nextBedName(room), 'G2');
    assert.equal(nextBedName({ beds: [{ name: 'x1' }] }, 'X'), 'X2');
    const named = autoNameBeds(room);
    assert.deepEqual(named.beds.map(bed => bed.name), ['G3', ' g 1 ', 'G2']);
    assert.deepEqual(room.beds.map(bed => bed.name), ['', ' g 1 ', '']);
});

test('căn sát vật cản và thay thuộc tính có kiểm tra va chạm', () => {
    const room = makeRoom();
    assert.deepEqual(alignBeds(room, ['a', 'b'], 'right').beds.map(b => b.col), [2, 4]);
    assert.deepEqual(alignBeds(room, ['a'], 'bottom').beds[0].row, 2);
    room.decorTiles.push({ col: 4, row: 1, kind: 'sink' });
    const result = setBedsProp(room, ['a', 'b'], { w: 2, h: 2, dir: 'right', name: 'ignored' });
    assert.deepEqual(result.skipped, ['b']);
    assert.equal(result.room.beds[0].h, 2); assert.equal(result.room.beds[0].name, 'A');
    assert.deepEqual(result.room.beds[1], room.beds[1]);
    assert.equal(room.beds[0].h, 1);
});

test('báo lỗi ngoài lưới, chồng giường và vật dụng', () => {
    const room = { bedCols: 2, bedRows: 2, beds: [{ id: 'a', col: 1, row: 0, w: 2 }, { id: 'b', col: 1, row: 0 }], decorTiles: [{ col: 1, row: 0 }] };
    const issues = layoutIssues(room);
    assert.deepEqual(issues.map(i => i.type), ['outside', 'overlap', 'decor_overlap', 'decor_overlap']);
    assert.deepEqual(issues[1].ids, ['a', 'b']); assert.ok(issues.every(i => i.msg));
    assert.deepEqual(layoutIssues(makeRoom()), []);
});

test('lịch sử sao chép sâu, giới hạn và xóa nhánh redo', () => {
    const history = createHistory(2), a = { x: { n: 1 } }, b = { x: { n: 2 } }, c = { x: { n: 3 } };
    history.push(a); a.x.n = 99; history.push(b); history.push(c);
    assert.equal(history.undo({ x: { n: 4 } }).x.n, 3);
    assert.equal(history.undo(c).x.n, 2); assert.equal(history.undo(b), null);
    assert.equal(history.redo(b).x.n, 3); assert.equal(history.canRedo(), true);
    history.push(b); assert.equal(history.canRedo(), false);
    b.x.n = 10; assert.equal(history.undo(c).x.n, 2);
    history.clear(); assert.equal(history.canUndo(), false); assert.equal(history.canRedo(), false);
    const empty = createHistory(0); empty.push(a); assert.equal(empty.undo(a), null);
});
