import test from 'node:test';
import assert from 'node:assert/strict';
import { createBedObj, mapRecordToBed, progressEntries, groupProgressByDay, withProgressLog, vitalFlags, progressDue, roomSummary, maskName, handoverText, dischargeBed, transferPatient } from '../../medical-record/ward-logic.js';

test('giường có mặc định các trường thông tin mới', () => {
    const bed = createBedObj();
    assert.deepEqual([bed.admitReason, bed.progressNote, bed.monitorPlan, bed.progressAt, bed.vitals], ['', '', '', '', null]);
    assert.equal(bed.history, '');
});

test('ánh xạ bệnh sử dạng chuỗi từ hồ sơ', () => {
    assert.equal(mapRecordToBed({ benhSu: 'Đau bụng từ hôm qua.' }).history, 'Đau bụng từ hôm qua.');
    assert.equal(mapRecordToBed({ benhSu: { text: 'không phải chuỗi' } }).history, '');
});

test('ánh xạ thông tin từ lần theo dõi mới nhất, bỏ phần tử không phải object', () => {
    const bed = mapRecordToBed({
        lyDoVaoVien: 'Đau bụng', chanDoanSoBo: 'Viêm ruột thừa',
        theoDoi: [
            { dt: '2026-08-23T20:00', dienTien: 'Cũ', xuTri: 'Theo dõi cũ', m: '70' },
            null, 'invalid',
            { dt: '2026-08-24T20:00', dienTien: 'Mới', xuTri: 'Xử trí mới', ha: '120/80', spo2: '98' },
        ],
    });
    assert.equal(bed.admitReason, 'Đau bụng');
    assert.equal(bed.diagnosis, 'Viêm ruột thừa');
    assert.equal(bed.progressNote, 'Mới');
    assert.equal(bed.monitorPlan, 'Xử trí mới');
    assert.equal(bed.progressAt, '2026-08-24T20:00');
    assert.deepEqual(bed.vitals, { m: '', ha: '120/80', t: '', nt: '', spo2: '98' });
    assert.equal(bed.progressLog.length, 2);
});

test('nhật ký tiến triển nhóm theo ngày và giữ tương thích legacy', () => {
    const bed = mapRecordToBed({ hanhChinh: { ngayVaoVien: '2026-08-23' }, theoDoi: [
        { id: 'a', dt: '2026-08-23T20:00', dienTien: 'Ngày vào' },
        { id: 'b', dt: '2026-08-24T08:00', dienTien: 'Ngày sau' },
    ] });
    assert.deepEqual(groupProgressByDay(bed).map(group => [group.date, group.hospitalDay]), [['2026-08-24', 2], ['2026-08-23', 1]]);
    assert.equal(progressEntries({ progressNote: 'Cũ', progressAt: '2026-08-23T09:00' })[0].id, 'legacy');
    const updated = withProgressLog(bed, [{ id: 'c', dt: '2026-08-25T10:00', note: 'Mới', plan: 'Theo dõi', vitals: { m: '80' } }]);
    assert.deepEqual([updated.progressNote, updated.monitorPlan, updated.progressAt, updated.vitals.m], ['Mới', 'Theo dõi', '2026-08-25T10:00', '80']);
});

test('không có theo dõi thì thông tin mới rỗng và lý do không thành chẩn đoán', () => {
    const bed = mapRecordToBed({ lyDoVaoVien: 'Sốt', huongDieuTri: 'Điều trị hỗ trợ' });
    assert.equal(bed.diagnosis, '');
    assert.equal(bed.admitReason, 'Sốt');
    assert.equal(bed.progressNote, '');
    assert.equal(bed.monitorPlan, 'Điều trị hỗ trợ');
    assert.equal(bed.progressAt, '');
    assert.equal(bed.vitals, null);
});

test('dấu hiệu sinh tồn đúng ngưỡng và bỏ giá trị không hợp lệ', () => {
    assert.deepEqual(vitalFlags({ m: '101', ha: '160/80', t: '38,0', nt: '25', spo2: '93' }), { m: 'high', ha: 'high', t: 'high', nt: 'high', spo2: 'low' });
    assert.deepEqual(vitalFlags({ m: 49, ha: '89/60', t: 35.9, nt: 9, spo2: 94 }), { m: 'low', ha: 'low', t: 'low', nt: 'low', spo2: '' });
    assert.deepEqual(vitalFlags({ m: 100, ha: '90/60', t: 36, nt: 24, spo2: 'abc' }), { m: '', ha: '', t: '', nt: '', spo2: '' });
    assert.deepEqual(vitalFlags(null), { m: '', ha: '', t: '', nt: '', spo2: '' });
});

test('nhắc diễn tiến theo ngày địa phương, kể cả dữ liệu cũ', () => {
    const now = new Date(2026, 7, 24, 12);
    assert.equal(progressDue({ occupied: false }, now), false);
    assert.equal(progressDue({ occupied: true, progressLog: [{ dt: '2026-08-23T23:00' }] }, now), true);
    assert.equal(progressDue({ occupied: true, progressNote: 'Ổn', progressAt: '2026-08-24T01:00' }, now), false);
});

test('tổng hợp phòng chỉ tính bệnh nhân đang nằm', () => {
    const room = { beds: [{ occupied: true, gender: 'male', status: 'critical', admitDate: '2026-08-10' }, { occupied: true, gender: 'female', status: 'watch', admitDate: '2026-08-11', progressLog: [{ dt: '2026-08-24T09:00' }] }, { occupied: false, gender: 'male', status: 'critical' }] };
    assert.deepEqual(roomSummary(room, new Date(2026, 7, 24, 12)), { total: 3, occupied: 2, empty: 1, male: 1, female: 1, critical: 1, watch: 1, due: 1, longStay: 1 });
});

test('ẩn họ tên theo từ cuối', () => {
    assert.equal(maskName('  Nguyễn  Văn An '), 'N.V. An');
    assert.equal(maskName('An'), 'An');
    assert.equal(maskName(''), '');
});

test('giao ban dùng diễn tiến mới nhất, ngày điều trị và tùy chọn ẩn tên', () => {
    const room = { name: 'Phòng 1', beds: [{ name: 'G1', occupied: true, patientName: 'Nguyễn Văn An', age: 30, admitDate: '2026-08-23', diagnosis: 'Sốt', progressLog: [{ dt: '2026-08-24T10:00', note: 'Mới', plan: 'Theo dõi' }, { dt: '2026-08-23T10:00', note: 'Cũ' }] }, { name: 'G2', occupied: false }] };
    assert.equal(handoverText(room, { now: new Date(2026, 7, 24), hideNames: true }), 'Phòng 1 · 24/08/2026 · 1/2 giường\nG1 · N.V. An · 30t · N2 · Sốt\n  Diễn tiến: Mới — Xử trí: Theo dõi');
    assert.match(handoverText(room, { now: new Date(2026, 7, 24) }), /Nguyễn Văn An/);
});

test('xuất viện giữ vị trí, xóa toàn bộ thông tin bệnh nhân', () => {
    const bed = createBedObj({ id: 'a', name: 'G1', col: 2, row: 3, w: 2, h: 1, dir: 'left', occupied: true, patientName: 'An', linkedRecordId: 'hs', progressLog: [{ note: 'Ổn' }], extra: 'riêng' });
    const result = dischargeBed(bed);
    assert.deepEqual([result.id, result.name, result.col, result.row, result.w, result.h, result.dir], ['a', 'G1', 2, 3, 2, 1, 'left']);
    assert.deepEqual([result.occupied, result.patientName, result.linkedRecordId, result.progressLog, result.extra], [false, '', '', [], undefined]);
    assert.equal(bed.patientName, 'An');
});

test('chuyển bệnh nhân đổi mọi trường ngoài vị trí và không sửa đầu vào', () => {
    const beds = [{ id: 'a', name: 'G1', col: 0, occupied: true, patientName: 'An', extra: 42 }, { id: 'b', name: 'G2', col: 1, occupied: false, patientName: '' }];
    const result = transferPatient(beds, 'a', 'b');
    assert.deepEqual(result, [{ id: 'a', name: 'G1', col: 0, occupied: false, patientName: '' }, { id: 'b', name: 'G2', col: 1, occupied: true, patientName: 'An', extra: 42 }]);
    assert.equal(beds[0].patientName, 'An');
    assert.equal(transferPatient(beds, 'a', 'missing'), beds);
});

test('snapshot phòng che họ tên mặc định, tắt được', async () => {
    const { extractRoomShareDoc } = await import('../../medical-record/ward-logic.js');
    const board = { id: 'w', rooms: [{ id: 'a', beds: [{ id: 'b1', patientName: 'Nguyễn Văn An' }] }] };
    assert.equal(extractRoomShareDoc(board, 'a').rooms[0].beds[0].patientName, 'N.V. An');
    assert.equal(board.rooms[0].beds[0].patientName, 'Nguyễn Văn An');
    board.rooms[0].shareHideNames = false;
    assert.equal(extractRoomShareDoc(board, 'a').rooms[0].beds[0].patientName, 'Nguyễn Văn An');
});
