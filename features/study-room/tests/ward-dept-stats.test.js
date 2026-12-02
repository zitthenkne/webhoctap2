import test from 'node:test';
import assert from 'node:assert/strict';
import { deptStats } from '../../medical-record/ward-logic.js';
import { deptStatsHtml } from '../ward-dept-stats.js';

const now = new Date(2026, 4, 15, 12);
test('thống kê khoa bỏ phòng mô phỏng, chỉ tính bệnh nhân đang nằm và ngày hợp lệ', () => {
    const board = { rooms: [
        { id: 'a', name: 'Phòng A', beds: [
            { occupied: true, status: 'critical', admitDate: '2026-05-15' },
            { occupied: true, status: 'watch', admitDate: '13/05/2026', progressLog: [{ dt: '2026-05-15T08:00' }] },
            { occupied: true, admitDate: 'sai' }, { occupied: false, status: 'critical', admitDate: '2026-05-15' },
        ] },
        { id: 'b', name: 'Phòng B', beds: [] },
        { id: 'sim', kind: 'sim_room', beds: [{ occupied: true, status: 'critical' }] },
    ] };
    assert.deepEqual(deptStats(board, now), { total: 4, occupied: 3, empty: 1, critical: 1, watch: 1, due: 2, admittedToday: 1, avgStay: 1, byRoom: [{ roomId: 'a', name: 'Phòng A', occupied: 3, total: 4 }, { roomId: 'b', name: 'Phòng B', occupied: 0, total: 0 }] });
    assert.equal(deptStats(null, now).avgStay, null);
    assert.equal(deptStats({ rooms: [{ beds: [{ occupied: true, admitDate: '2026-05-16' }] }] }, now).avgStay, null);
});
test('giao diện thống kê định dạng tiếng Việt, thoát tên phòng và tô màu theo tỷ lệ', () => {
    const beds = n => Array.from({ length: 10 }, (_, i) => ({ occupied: i < n, admitDate: i === 0 ? '2026-05-14' : '2026-05-15' }));
    const html = deptStatsHtml({ rooms: [{ name: '<A>', beds: beds(6) }, { name: 'B', beds: beds(7) }, { name: 'C', beds: beds(9) }, { name: 'D', beds: beds(10) }] }, now);
    assert.match(html, /Đang nằm/); assert.match(html, /Nằm TB/); assert.match(html, /0,1 ngày/);
    assert.match(html, /&lt;A&gt;/); assert.doesNotMatch(html, /<A>/);
    assert.match(html, /wd-ds-bar-stable/); assert.equal((html.match(/wd-ds-bar-watch/g) || []).length, 2); assert.match(html, /wd-ds-bar-critical/);
    assert.match(html, /role="img" aria-label=/);
    assert.match(deptStatsHtml(null, now), /Nằm TB<\/span><strong class="wd-ds-value">—/);
});
