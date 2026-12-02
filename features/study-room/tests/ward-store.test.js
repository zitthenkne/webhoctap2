import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { calcHospitalDays, createBedObj, rotateBed, cycleBedSize, createRoomObj, createBoardObj, applyBedTemplate, setRoomDecorTile, DECOR_KINDS, SIM_ROLES, packRoomPosition, packBedPosition, mapRecordToBed, extractRoomShareDoc, wardStats } from '../../medical-record/ward-logic.js';

test('lưu board chung chỉ ghi rooms và updatedAt', async () => {
    const source = await readFile(new URL('../../medical-record/ward-store.js', import.meta.url), 'utf8');
    const mock = `const db={}; const sessionUser=()=>({uid:'guest'}); const doc=(_,__,id)=>id; const serverTimestamp=()=> 'server-time'; const updateDoc=(...args)=>globalThis.__sharedWrites.push(args);`;
    const code = source.replace(/^import .*;\r?\n/gm, '').replace(/^export \* from .*;\r?\n/gm, '');
    const store = await import(`data:text/javascript;base64,${Buffer.from(mock + code).toString('base64')}`);
    const old = { localStorage: globalThis.localStorage, window: globalThis.window, CustomEvent: globalThis.CustomEvent };
    const data = new Map(); globalThis.__sharedWrites = [];
    globalThis.localStorage = { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v) };
    globalThis.window = { dispatchEvent() {} }; globalThis.CustomEvent = class {};
    try {
        store.saveBoard({ id:'shared', userId:'owner', title:'Không ghi', rooms:[{id:'r'}] });
        await store.retrySync('shared');
        assert.deepEqual(globalThis.__sharedWrites.at(-1), ['shared', { rooms:[{id:'r'}], updatedAt:'server-time' }]);
    } finally { Object.assign(globalThis, old); delete globalThis.__sharedWrites; }
});

test('khách lưu board chia sẻ lên mạng và board riêng chỉ lưu máy', async () => {
    const source = await readFile(new URL('../../medical-record/ward-store.js', import.meta.url), 'utf8');
    const mock = `const db={}; const sessionUser=()=>null; const doc=(_,__,id)=>id; const serverTimestamp=()=> 'server-time'; const updateDoc=(...args)=>globalThis.__guestWrites.push(args);`;
    const code = source.replace(/^import .*;\r?\n/gm, '').replace(/^export \* from .*;\r?\n/gm, '');
    const store = await import(`data:text/javascript;base64,${Buffer.from(mock + code).toString('base64')}`);
    const old = { localStorage: globalThis.localStorage, window: globalThis.window, CustomEvent: globalThis.CustomEvent };
    const data = new Map(); globalThis.__guestWrites = [];
    globalThis.localStorage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
    globalThis.window = { dispatchEvent() {} }; globalThis.CustomEvent = class {};
    try {
        store.saveBoard({ id: 'shared-guest', userId: 'owner', rooms: [{ id: 'r' }] });
        await store.retrySync('shared-guest');
        assert.deepEqual(globalThis.__guestWrites.at(-1), ['shared-guest', { rooms: [{ id: 'r' }], updatedAt: 'server-time' }]);
        store.saveBoard({ id: 'marked-guest', _sharedEdit: true, rooms: [] });
        await store.retrySync('marked-guest');
        assert.deepEqual(globalThis.__guestWrites.at(-1), ['marked-guest', { rooms: [], updatedAt: 'server-time' }]);
        const count = globalThis.__guestWrites.length;
        store.saveBoard({ id: 'local-guest', rooms: [] });
        assert.equal(store.getSyncState('local-guest').state, 'local');
        await store.retrySync('local-guest');
        assert.equal(globalThis.__guestWrites.length, count);
    } finally { Object.assign(globalThis, old); delete globalThis.__guestWrites; }
});

test('ward-sync phản ánh lưu máy, đồng bộ, lỗi và thử lại', async () => {
    const source = await readFile(new URL('../../medical-record/ward-store.js', import.meta.url), 'utf8');
    const mock = `const db = {}; const sessionUser = () => globalThis.__wardTest.user; const doc = (_, __, id) => id; const setDoc = (...args) => globalThis.__wardTest.write(...args); const extractRoomShareDoc = () => null;`;
    const code = source.replace(/^import .*;\r?\n/gm, '').replace(/^export \* from .*;\r?\n/gm, '');
    const store = await import(`data:text/javascript;base64,${Buffer.from(mock + code).toString('base64')}`);
    const original = { localStorage: globalThis.localStorage, window: globalThis.window, CustomEvent: globalThis.CustomEvent };
    const data = new Map(), events = [];
    globalThis.localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
    globalThis.window = { dispatchEvent: event => { if (event.type === 'ward-sync') events.push(event.detail); } };
    globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init.detail; } };
    globalThis.__wardTest = { user: null, write: async () => {} };
    try {
        assert.equal(store.getSyncState('unknown'), null);
        store.saveBoard({ id: 'a', rooms: [] }); assert.equal(events.at(-1).state, 'local');
        assert.deepEqual(store.getSyncState('a'), { state: 'local', lastSyncedAt: null });
        globalThis.__wardTest.user = { uid: 'u' };
        await store.retrySync('a'); assert.deepEqual(events.slice(-2).map(e => e.state), ['saving', 'synced']);
        globalThis.__wardTest.write = async () => { throw new Error('mất mạng'); };
        await assert.rejects(store.retrySync('a')); assert.equal(events.at(-1).state, 'error'); assert.equal(events.at(-1).error.message, 'mất mạng');
        globalThis.__wardTest.write = async () => {};
        await store.retrySync('a'); assert.equal(events.at(-1).state, 'synced');
        assert.equal(store.getSyncState('a').state, 'synced'); assert.ok(Number.isFinite(Date.parse(store.getSyncState('a').lastSyncedAt)));
        let release;
        globalThis.__wardTest.write = () => new Promise(resolve => { release = resolve; });
        const first = store.retrySync('a'); await new Promise(resolve => setTimeout(resolve, 0));
        const second = store.retrySync('a'); release(); await first;
        assert.equal(events.at(-1).state, 'saving');
        await new Promise(resolve => setTimeout(resolve, 0)); release(); await second;
        assert.equal(events.at(-1).state, 'synced');
    } finally { Object.assign(globalThis, original); delete globalThis.__wardTest; }
});

test('thu hồi phòng lỗi được lưu và thử lại sau khi tải lại store', async () => {
    const source = await readFile(new URL('../../medical-record/ward-store.js', import.meta.url), 'utf8');
    const mock = `const db = {}; const sessionUser = () => globalThis.__wardRevoke.user; const doc = (_, __, id) => id; const setDoc = async () => {}; const deleteDoc = id => globalThis.__wardRevoke.remove(id); const extractRoomShareDoc = () => null;`;
    const code = source.replace(/^import .*;\r?\n/gm, '').replace(/^export \* from .*;\r?\n/gm, '');
    const load = suffix => import(`data:text/javascript;base64,${Buffer.from(mock + code + `\n// ${suffix}`).toString('base64')}`);
    const original = { localStorage: globalThis.localStorage, window: globalThis.window, CustomEvent: globalThis.CustomEvent };
    const data = new Map(), events = [], removed = [];
    globalThis.localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
    globalThis.window = { dispatchEvent: event => { if (event.type === 'ward-sync') events.push(event.detail); } };
    globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init.detail; } };
    globalThis.__wardRevoke = { user: null, remove: async id => { removed.push(id); throw new Error('thu hồi lỗi'); } };
    try {
        const store = await load('first');
        store.saveBoard({ id: 'w', rooms: [{ id: 'r', shared: true }] });
        store.saveBoard({ id: 'w', rooms: [] });
        assert.deepEqual(JSON.parse(data.get('benhPhongRevoke_v1')).w, ['r']);
        globalThis.__wardRevoke.user = { uid: 'u' };
        await assert.rejects(store.retrySync('w'), /thu hồi lỗi/);
        assert.equal(store.getSyncState('w').state, 'error');
        assert.equal(store.getSyncState('w').error.message, 'thu hồi lỗi');
        assert.equal(events.at(-1).state, 'error');
        const reloaded = await load('second');
        globalThis.__wardRevoke.remove = async id => { removed.push(id); };
        await reloaded.retrySync('w');
        assert.deepEqual(removed, ['w__room__r', 'w__room__r']);
        assert.deepEqual(JSON.parse(data.get('benhPhongRevoke_v1')), {});
        assert.equal(reloaded.getSyncState('w').state, 'synced'); assert.ok(Number.isFinite(Date.parse(reloaded.getSyncState('w').lastSyncedAt)));
    } finally { Object.assign(globalThis, original); delete globalThis.__wardRevoke; }
});

test('ngày nằm viện theo lịch, qua tháng, năm và năm nhuận', () => {
    const now = new Date(2024, 2, 1, 23, 50);
    assert.deepEqual(calcHospitalDays('2024-03-01', now), { valid: true, days: 0, dayOrdinal: 1, label: 'Hôm nay (Ngày 1)', shortLabel: 'N1' });
    assert.deepEqual(calcHospitalDays('29/02/2024', now), { valid: true, days: 1, dayOrdinal: 2, label: '1 ngày (Ngày thứ 2)', shortLabel: 'N2' });
    assert.equal(calcHospitalDays('2023-12-31', now).days, 61);
    for (const date of ['', '2023-02-29', '31/04/2024', '2024-03-02', '2024-1-1']) assert.equal(calcHospitalDays(date, now).valid, false);
    assert.equal(calcHospitalDays('2024-01-01', new Date(NaN)).days, null);
});
test('lưới mười hai cột và mảnh nội thất không ghi đè giường', () => {
    const room = createRoomObj({ bedCols: 12, beds: [{ col: 0, row: 0 }] });
    assert.equal(room.bedCols, 12); assert.deepEqual(room.decorTiles, []);
    assert.equal(createRoomObj({ bedCols: 1 }).bedCols, 2);
    assert.equal(applyBedTemplate(room, '1row', 8).bedCols, 8);
    assert.equal(applyBedTemplate(room, '2rows', 16).bedCols, 8);
    assert.equal(applyBedTemplate(room, '1row', 20).bedCols, 12);
    assert.deepEqual([createRoomObj({ bedCols: 99, bedRows: 99 }).bedCols, createRoomObj({ bedRows: 99 }).bedRows], [12, 12]);
    assert.deepEqual([createBoardObj({ gridCols: 99 }).gridCols, createBoardObj({ gridRows: 1 }).gridRows], [8, 2]);
    assert.deepEqual([createBoardObj().gridCols, createBoardObj().gridRows], [4, 2]);
    let next = setRoomDecorTile(room, 1, 0, 'desk');
    assert.deepEqual(next.decorTiles, [{ col: 1, row: 0, kind: 'desk' }]);
    assert.deepEqual(room.decorTiles, []);
    next = setRoomDecorTile(next, 1, 0, 'sink');
    assert.deepEqual(next.decorTiles, [{ col: 1, row: 0, kind: 'sink' }]);
    assert.equal(setRoomDecorTile(next, 0, 0, 'door'), next);
    assert.equal(setRoomDecorTile(next, 2, 0, 'invalid'), next);
    assert.equal(setRoomDecorTile(next, -1, 0, 'desk'), next);
    assert.deepEqual(setRoomDecorTile(next, 1, 0, 'erase').decorTiles, []);
    assert.deepEqual(setRoomDecorTile(next, 1, 0, null).decorTiles, []);
    assert.equal(DECOR_KINDS.length, 7); assert.equal(DECOR_KINDS.at(-1).key, 'pillar'); assert.equal(SIM_ROLES.length, 5);
    assert.equal(setRoomDecorTile(createRoomObj({ beds: [{ col: 0, row: 0, w: 2 }] }), 1, 0, 'pillar').decorTiles.length, 0);
});
test('xoay và đổi kích thước giường bất biến', () => {
    const original = createBedObj();
    assert.deepEqual([original.dir, original.w, original.h], ['up', 1, 1]);
    let bed = original;
    for (const dir of ['right', 'down', 'left', 'up']) { bed = rotateBed(bed); assert.equal(bed.dir, dir); }
    bed = cycleBedSize(original); assert.deepEqual([bed.w, bed.h, bed.dir], [2, 1, 'left']);
    bed = cycleBedSize(bed); assert.deepEqual([bed.w, bed.h, bed.dir], [1, 2, 'up']);
    bed = cycleBedSize(bed); assert.deepEqual([bed.w, bed.h], [1, 1]);
    assert.deepEqual([original.w, original.h, original.dir], [1, 1, 'up']);
});
test('mẫu chữ L và bất đối xứng giữ dữ liệu, không chồng lấn', () => {
    const room = createRoomObj({ beds: [createBedObj({ id: 'old', patientName: 'An' })] });
    const l = applyBedTemplate(room, 'l_shape', 15);
    assert.equal(l.beds[0].id, 'old'); assert.equal(l.beds[8].col, 0); assert.equal(l.beds[8].row, 1);
    const mixed = applyBedTemplate(room, 'asym_mixed', 10);
    assert.deepEqual([mixed.bedCols, mixed.bedRows], [3, 6]);
    assert.ok(mixed.beds.slice(0, 4).every(b => b.col === 0 && b.dir === 'up'));
    assert.ok(mixed.beds.slice(4).every(b => b.col === 2 && b.dir === 'left'));
    assert.equal(new Set(mixed.beds.map(b => `${b.col},${b.row}`)).size, 10);
});
test('tạo khoa, phòng và mẫu giường giữ dữ liệu theo thứ tự', () => {
    const board = createBoardObj({ title: 'Nội', firstRoomName: 'A', template: '2rows', bedCount: 5 });
    assert.equal(board.rooms[0].beds.length, 5); assert.equal(board.rooms[0].bedCols, 3);
    assert.equal(board.rooms[0].aisleAfterRow, 0);
    const room = createRoomObj({ w: 9, h: 0, beds: [createBedObj({ id: 'old', patientName: 'An' })] });
    assert.equal(room.w, 2); assert.equal(room.h, 1);
    for (const [key, cols] of [['1row', 5], ['grid2', 2], ['grid3', 3], ['grid4', 4]]) {
        const next = applyBedTemplate(room, key, 5);
        assert.equal(next.bedCols, cols); assert.equal(next.beds[0].id, 'old'); assert.equal(next.beds[0].patientName, 'An');
        assert.equal(next.beds.length, 5); assert.equal(next.aisleAfterRow, null);
    }
    assert.equal(room.beds.length, 1);
});
test('di chuyển phòng đổi chỗ hoặc tìm chỗ trống, không vượt lưới', () => {
    const rooms = [{ id: 'a', col: 0, row: 0, w: 1, h: 1 }, { id: 'b', col: 1, row: 0, w: 1, h: 1 }];
    const swap = packRoomPosition(rooms, 'a', 1, 0, 3);
    assert.deepEqual(swap.map(r => [r.col, r.row]), [[1, 0], [0, 0]]);
    assert.equal(rooms[0].col, 0);
    const wide = [{ ...rooms[0], w: 2 }, { ...rooms[1], col: 2, w: 1 }];
    const moved = packRoomPosition(wide, 'a', 1, 0, 3);
    assert.notDeepEqual([moved[0].col, moved[0].row], [1, 0]);
    assert.deepEqual(packRoomPosition(wide, 'a', 2, 0, 3), wide);
});
test('di chuyển giường đổi chỗ và mở thêm hàng', () => {
    const beds = [{ id: 'a', col: 0, row: 0 }, { id: 'b', col: 1, row: 0 }];
    const swap = packBedPosition(beds, 'a', 1, 0, 2, 1);
    assert.deepEqual(swap.beds.map(b => [b.col, b.row]), [[1, 0], [0, 0]]);
    const moved = packBedPosition(beds, 'a', 0, 3, 2, 1);
    assert.equal(moved.bedRows, 4); assert.equal(moved.beds[0].row, 3);
    assert.deepEqual(packBedPosition(beds, 'a', 2, 0, 2, 1).beds, beds);
});
test('di chuyển giường nhiều ô tránh va chạm và giới hạn 12 hàng', () => {
    const beds = [{ id: 'a', col: 0, row: 0, w: 2, h: 1 }, { id: 'b', col: 2, row: 0, w: 2, h: 1 }];
    assert.deepEqual(packBedPosition(beds, 'a', 2, 0, 4, 1).beds.map(b => b.col), [2, 0]);
    const mixed = [{ id: 'a', col: 0, row: 0, w: 2 }, { id: 'b', col: 2, row: 0 }];
    const result = packBedPosition(mixed, 'a', 1, 0, 3, 1);
    assert.deepEqual([result.beds[0].col, result.beds[0].row, result.bedRows], [0, 0, 1]);
    assert.deepEqual(packBedPosition(mixed, 'a', 0, 12, 3, 1).beds, mixed);
    const tall = [{ id: 'a', col: 0, row: 0, h: 2 }];
    assert.equal(packBedPosition(tall, 'a', 0, 10, 2, 1).bedRows, 12);
    assert.deepEqual(packBedPosition(tall, 'a', 0, 11, 2, 1).beds, tall);
});
test('ánh xạ bệnh án, ưu tiên và chuẩn hóa giới tính', () => {
    const bed = mapRecordToBed({ id: 'ba', hanhChinh: { hoTen: 'An', tuoi: 25, gioiTinh: 'Nữ', ngayVaoVien: '2024-01-01' }, sinhVien: { hoTen: 'Lan' }, chanDoanSoBo: 'A', lyDoVaoVien: 'B', huongDieuTri: 'C' });
    assert.deepEqual({ ...bed, vitals: bed.vitals }, { patientName: 'An', age: 25, gender: 'female', admitDate: '2024-01-01', examiner: 'Lan', diagnosis: 'A', clinicalNote: 'C', linkedRecordId: 'ba', occupied: true, admitReason: 'B', history: '', progressNote: '', monitorPlan: 'C', progressAt: '', vitals: null, progressLog: [] });
    assert.equal(mapRecordToBed({ hanhChinh: { gioiTinh: 'Nam', namSinh: 1960 } }).gender, 'male');
    assert.equal(mapRecordToBed().gender, '');
});
test('snapshot chỉ một phòng, không kế thừa quyền chia sẻ của khoa', () => {
    const board = { id: 'w', title: 'Khoa', isPublic: true, sharedWith: ['x'], rooms: [{ id: 'a', beds: [] }, { id: 'b', beds: [] }] };
    const room = extractRoomShareDoc(board, 'a');
    assert.equal(room.id, 'w__room__a'); assert.equal(room.parentBoardId, 'w'); assert.equal(room.scopeRoomId, 'a');
    assert.deepEqual(room.rooms, [board.rooms[0]]); assert.equal('isPublic' in room, false);
    room.rooms[0].beds.push({}); assert.equal(board.rooms[0].beds.length, 0);
    assert.equal(extractRoomShareDoc(board, 'missing'), null);
});
test('thống kê chỉ tính giường bệnh nhân và lọc phòng', () => {
    const board = { rooms: [{ id: 'a', beds: [{ occupied: true, gender: 'male', status: 'critical' }, { occupied: true, gender: 'female', status: 'watch' }, { occupied: false }] }, { id: 'b', kind: 'sim_room', beds: [{ occupied: true }] }] };
    assert.deepEqual(wardStats(board), { totalBeds: 3, occupiedBeds: 2, emptyBeds: 1, maleCount: 1, femaleCount: 1, criticalCount: 1, watchCount: 1, patientRooms: 1, simRooms: 1 });
    assert.equal(wardStats(board, 'b').totalBeds, 0); assert.equal(wardStats(board, 'b').simRooms, 1);
});
