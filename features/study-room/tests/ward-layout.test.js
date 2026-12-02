import test from 'node:test';
import assert from 'node:assert/strict';
import { BED_TEMPLATES, applyBedTemplate, createRoomObj, mirrorRoom, rotateRoom, resizeRoomGrid, insertGridLine, removeGridLine, compactRoom, renumberBeds } from '../../medical-record/ward-logic.js';

test('các mẫu giữ dữ liệu, đủ giường và không chồng nhau', () => {
    assert.equal(BED_TEMPLATES.length, 13);
    for (const { key } of BED_TEMPLATES) for (const count of [0, 4, 24, 48]) {
        const source = createRoomObj({ beds: [{ id: 'a', patientName: 'An' }] });
        const room = applyBedTemplate(source, key, count);
        assert.equal(room.beds.length, count, key);
        if (count) assert.equal(room.beds[0].patientName, 'An');
        const cells = new Set();
        for (const b of room.beds) {
            assert.ok(b.col >= 0 && b.col < room.bedCols && b.row >= 0 && b.row < room.bedRows, key);
            const cell = `${b.col},${b.row}`; assert.ok(!cells.has(cell), key); cells.add(cell);
        }
        assert.equal(source.beds[0].patientName, 'An');
    }
    const facing = applyBedTemplate(createRoomObj(), 'facing', 4);
    assert.deepEqual(facing.beds.map(b => b.dir), ['down', 'down', 'up', 'up']);
    assert.equal(facing.aisleAfterRow, 0);
});
test('đối xứng và xoay cả giường, nội thất, cửa', () => {
    const room = createRoomObj({ bedCols: 4, bedRows: 3, aisleAfterRow: 0, beds: [{ id: 'a', col: 0, row: 0, w: 2, h: 1, dir: 'up' }], decorTiles: [{ col: 3, row: 2, kind: 'sink' }] });
    const h = mirrorRoom(room, 'h'); assert.equal(h.beds[0].col, 2); assert.equal(h.decorTiles[0].col, 0);
    const v = mirrorRoom(room, 'v'); assert.equal(v.beds[0].row, 2); assert.equal(v.beds[0].dir, 'down'); assert.equal(v.aisleAfterRow, 1);
    const rotated = rotateRoom(room); assert.deepEqual([rotated.bedCols, rotated.bedRows, rotated.beds[0].col, rotated.beds[0].row, rotated.beds[0].w, rotated.beds[0].h, rotated.beds[0].dir], [3, 4, 2, 0, 1, 2, 'right']);
    assert.equal(rotated.doorSide, 'left'); assert.equal(rotated.aisleAfterRow, null); assert.equal(room.beds[0].col, 0);
});
test('mẫu chữ L chia đều cạnh ngang và cạnh dọc', () => {
    const room = applyBedTemplate(createRoomObj(), 'l_shape', 7);
    assert.deepEqual([room.bedCols, room.bedRows], [4, 4]);
    assert.equal(new Set(room.beds.map(b => `${b.col},${b.row}`)).size, 7);
    assert.deepEqual(room.beds.slice(4).map(b => [b.col, b.row, b.dir]), [[0, 1, 'right'], [0, 2, 'right'], [0, 3, 'right']]);
});
test('đổi kích thước và chèn xóa dòng cột an toàn', () => {
    const room = createRoomObj({ bedCols: 4, bedRows: 3, aisleAfterRow: 1, beds: [{ id: 'a', col: 2, row: 1, w: 2 }], decorTiles: [{ col: 1, row: 2, kind: 'desk' }] });
    assert.equal(resizeRoomGrid(room, 3, 3).room, room); assert.deepEqual(resizeRoomGrid(room, 3, 3).dropped, ['a']);
    assert.equal(resizeRoomGrid(room, 5, 4).room.bedCols, 5);
    const inserted = insertGridLine(room, 'row', 1); assert.equal(inserted.beds[0].row, 2); assert.equal(inserted.aisleAfterRow, 2);
    assert.equal(insertGridLine(room, 'col', 3), room);
    assert.equal(removeGridLine(room, 'row', 1), room);
    const removed = removeGridLine(inserted, 'row', 1); assert.equal(removed.beds[0].row, 1); assert.equal(removed.aisleAfterRow, 1);
    assert.equal(removeGridLine(room, 'col', 1).decorTiles.length, 0);
});
test('dồn giường tránh nội thất và đánh số theo thứ tự', () => {
    const room = createRoomObj({ bedCols: 4, bedRows: 2, beds: [{ id: 'a', col: 3, row: 1 }, { id: 'b', col: 2, row: 1 }, { id: 'c', col: 1, row: 0 }], decorTiles: [{ col: 0, row: 0, kind: 'desk' }] });
    const compact = compactRoom(room); assert.deepEqual(compact.beds.map(b => [b.col, b.row]), [[2, 0], [3, 0], [1, 0]]);
    const numbered = renumberBeds(room, { prefix: 'B', start: 3, order: 'snake' });
    assert.deepEqual(numbered.beds.map(b => b.name), ['B4', 'B5', 'B3']);
    assert.deepEqual(renumberBeds(room, { order: 'col' }).beds.map(b => b.name), ['G3', 'G2', 'G1']);
    assert.equal(room.beds[0].name, undefined);
});
