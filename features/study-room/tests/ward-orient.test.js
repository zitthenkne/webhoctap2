import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoomObj, createBedObj, setDoor, setWindow, rotateRoom, rotateRoomCCW, orientRoomForPortrait } from '../../medical-record/ward-logic.js';

test('wall openings clamp and snap to half cells', () => {
    const room = createRoomObj({ bedCols: 6, bedRows: 2 });
    assert.equal(setDoor(room, 'top', -1).doorPos, 0);
    assert.equal(setDoor(room, 'right', 2).doorPos, 1);
    assert.equal(setDoor(room, 'top', 0.3).doorPos, 4 / 12);
    assert.equal(setDoor(room, 'left', 0.3).doorPos, 1 / 4);
    assert.equal(setWindow(room, 'bottom', 0.3).windowPos, 4 / 12);
    assert.equal(room.doorPos, undefined);
});

test('rotations preserve openings and return to original layout', () => {
    const room = createRoomObj({ bedCols: 6, bedRows: 2, doorSide: 'right', doorPos: 0.25, windowSide: 'top', windowPos: 0.75, beds: [createBedObj({ id: 'bed', col: 5, row: 0 })] });
    const cw = rotateRoom(room);
    assert.equal(cw.doorSide, 'bottom');
    assert.equal(cw.doorPos, 0.75);
    assert.equal(cw.windowSide, 'right');
    assert.equal(cw.windowPos, 0.75);
    assert.deepEqual(rotateRoomCCW(cw), room);
    assert.deepEqual(rotateRoom(rotateRoom(rotateRoom(cw))), room);
    assert.equal(rotateRoom(createRoomObj()).doorPos, 0.5);
});

test('portrait orientation chooses rotation and preserves bed identity', () => {
    const room = createRoomObj({ bedCols: 6, bedRows: 2, doorSide: 'right', beds: [createBedObj({ id: 'bed', col: 5, row: 0 })] });
    const right = orientRoomForPortrait(room);
    assert.equal(right.rotation, 90);
    assert.equal(right.room.doorSide, 'bottom');
    assert.equal(right.room.beds[0].id, 'bed');
    assert.equal(right.room.beds[0].col, 1);
    assert.equal(right.room.beds[0].row, 5);
    const left = orientRoomForPortrait({ ...room, doorSide: 'left' });
    assert.equal(left.rotation, -90);
    assert.equal(left.room.doorSide, 'bottom');
    assert.equal(left.room.beds[0].id, 'bed');
    const portrait = createRoomObj({ bedCols: 2, bedRows: 4 });
    assert.deepEqual(orientRoomForPortrait(portrait), { room: portrait, rotation: 0 });
    assert.equal(room.beds[0].col, 5);
});
