import test from 'node:test';
import assert from 'node:assert/strict';
import { FLAG_DEFS, createBedObj, toggleFlag, addTask, toggleTask, removeTask, dueTasks } from '../../medical-record/ward-logic.js';
import { bedTileHtml } from '../ward-bed-tile.js';

test('cờ và việc không thay đổi giường gốc', () => {
    const bed = createBedObj(), before = JSON.stringify(bed);
    assert.deepEqual(bed.flags, []); assert.deepEqual(bed.tasks, []);
    assert.equal(FLAG_DEFS.length, 5);
    const flagged = toggleFlag(bed, 'fall');
    assert.deepEqual(flagged.flags, ['fall']);
    assert.deepEqual(toggleFlag(flagged, 'fall').flags, []);
    assert.deepEqual(toggleFlag(bed, 'invalid').flags, []);
    const added = addTask(flagged, { text: 'Khám', due: '2026-05-15' });
    assert.equal(added.tasks[0].done, false); assert.ok(added.tasks[0].id); assert.ok(!Number.isNaN(Date.parse(added.tasks[0].createdAt)));
    const more = addTask(addTask(added, { text: 'Không hạn' }), { text: 'Tương lai', due: '2026-05-16' });
    assert.equal(dueTasks(more, new Date(2026, 4, 15, 12)).length, 2);
    const done = toggleTask(more, added.tasks[0].id);
    assert.equal(dueTasks(done, new Date(2026, 4, 15, 12)).length, 1);
    assert.equal(removeTask(done, added.tasks[0].id).tasks.length, 2);
    assert.equal(added.tasks[0].done, false); assert.equal(JSON.stringify(bed), before);
});

test('tile chi tiết và gọn giới hạn cờ và hiện việc đến hạn', () => {
    const bed = addTask(createBedObj({ occupied: true, flags: FLAG_DEFS.map(def => def.key) }), { text: 'Khám' });
    const detail = bedTileHtml(bed, { mode: 'view', density: 'detail' });
    const compact = bedTileHtml(bed, { mode: 'view', density: 'compact' });
    assert.equal((detail.match(/class="wd-tile-flag"/g) || []).length, 3);
    assert.equal((compact.match(/class="wd-tile-flag"/g) || []).length, 2);
    assert.match(detail, /fa-list-check/); assert.match(compact, /wd-tile-task-dot/);
});
