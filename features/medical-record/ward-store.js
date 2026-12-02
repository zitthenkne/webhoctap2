import { db } from '../../core/firebase-init.js';
import { sessionUser } from '../../core/auth-session.js';
import { collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, setDoc, updateDoc, where, serverTimestamp } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { extractRoomShareDoc } from './ward-logic.js';
export * from './ward-logic.js';

const KEY = 'benhPhongBoards_v1', DEL = 'benhPhongDel_v1', REVOKE = 'benhPhongRevoke_v1', COL = 'ward_boards';
const shareKeys = ['isPublic', 'publicUntil', 'publicEdit', 'sharedWith', 'editors', 'sharedBy'];
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const changed = detail => { try { window.dispatchEvent(new CustomEvent('benhphong:change', { detail })); } catch { /* không có cửa sổ */ } };
const ref = id => doc(db, COL, String(id));
const uid = () => sessionUser()?.uid;
const background = promise => promise.catch(e => console.warn('[benh-phong] đồng bộ lỗi:', e));
const syncVersions = new Map();
const syncStates = new Map();
export function getSyncState(id) { return syncStates.get(String(id)) || null; }
const syncEvent = detail => { const { id, ...state } = detail; state.lastSyncedAt = state.state === 'synced' ? new Date().toISOString() : (syncStates.get(String(id))?.lastSyncedAt || null); syncStates.set(String(id), state); try { window.dispatchEvent(new CustomEvent('ward-sync', { detail: { id, ...state } })); } catch { /* không có cửa sổ */ } };
function syncBoard(board, removed = []) {
    const id = board.id, key = String(id), version = (syncVersions.get(key) || 0) + 1;
    syncVersions.set(key, version);
    const sharedEdit = board._sharedEdit || (board.userId && board.userId !== uid());
    if (!uid() && !sharedEdit) { syncEvent({ id, state: 'local' }); return Promise.resolve(); }
    syncEvent({ id, state: 'saving' });
    return (sharedEdit ? pushSharedBoardContent(board) : pushBoardNow(board, removed)).then(() => {
        if (syncVersions.get(key) === version) syncEvent({ id, state: 'synced' });
    }, error => {
        if (syncVersions.get(key) === version) syncEvent({ id, state: 'error', error });
        throw error;
    });
}
export function retrySync(id) {
    const board = getBoard(id);
    if (!board) {
        const t = read(DEL, {})[id];
        return t ? syncDeletion(id, t) : Promise.reject(new Error('Không tìm thấy khoa'));
    }
    return syncBoard(board);
}
const allLocal = () => { const items = read(KEY, []); return Array.isArray(items) ? items : []; };
const shareId = (id, roomId) => `${id}__room__${roomId}`;
const sharedRoomIds = board => {
    const marked = board?.sharedRooms;
    return Array.isArray(marked) ? marked.map(String) : Object.keys(marked || {}).filter(id => marked[id]);
};
const knownRoomIds = board => new Set([
    ...sharedRoomIds(board),
    ...(board?.rooms || []).filter(room => room.shared).map(room => String(room.id)),
    ...allLocal().filter(b => b?.scopeRoomId != null && String(b.parentBoardId) === String(board?.id)).map(b => String(b.scopeRoomId))
]);
async function revokeRooms(id, roomIds) {
    rememberRevocations(id, roomIds);
    for (const roomId of (read(REVOKE, {})[String(id)] || [])) {
        await deleteDoc(ref(shareId(id, roomId)));
        const pending = read(REVOKE, {});
        pending[String(id)] = (pending[String(id)] || []).filter(value => value !== roomId);
        if (!pending[String(id)].length) delete pending[String(id)];
        write(REVOKE, pending);
    }
}
function rememberRevocations(id, roomIds) {
    if (!roomIds.length) return;
    const pending = read(REVOKE, {}), key = String(id);
    pending[key] = [...new Set([...(pending[key] || []), ...roomIds.map(String)])];
    write(REVOKE, pending);
}

export function listBoards() { return allLocal().filter(b => b && b.scopeRoomId == null && !b._deleted); }
export function getBoard(id) { return allLocal().find(b => String(b?.id) === String(id) && !b._deleted) || null; }
function cacheBoard(board) {
    const all = allLocal(), index = all.findIndex(b => String(b.id) === String(board.id));
    if (index < 0) all.push(board); else all[index] = board;
    write(KEY, all);
}
export function saveBoard(board) {
    if (!board?.id) throw new Error('Thiếu id khoa');
    const old = getBoard(board.id), del = read(DEL, {});
    const next = { ...old, ...board, _t: Math.max(Date.now(), (Number(old?._t) || 0) + 1, (Number(del[board.id]) || 0) + 1) };
    const remaining = new Set((next.rooms || []).map(room => String(room.id)));
    const removed = next.scopeRoomId == null ? [...knownRoomIds(old), ...sharedRoomIds(next)].filter(id => !remaining.has(id)) : [];
    if (old?.sharedRooms || next.sharedRooms) next.sharedRooms = Object.fromEntries([...sharedRoomIds(old), ...sharedRoomIds(next)].filter(id => remaining.has(id)).map(id => [id, true]));
    if (removed.length) write(KEY, allLocal().filter(b => !removed.includes(String(b?.scopeRoomId)) || String(b?.parentBoardId) !== String(next.id)));
    rememberRevocations(next.id, removed);
    delete del[board.id]; write(DEL, del); cacheBoard(next); changed({ id: next.id });
    background(syncBoard(next, [...new Set(removed)]));
    return next;
}
export function deleteBoard(id) {
    const old = getBoard(id), del = read(DEL, {}), t = Math.max(Date.now(), (Number(old?._t) || 0) + 1, (Number(del[id]) || 0) + 1);
    const rooms = old?.scopeRoomId == null ? [...knownRoomIds(old)] : [];
    rememberRevocations(id, rooms);
    del[id] = t; write(DEL, del); write(KEY, allLocal().filter(b => String(b.id) !== String(id) && !(b?.scopeRoomId != null && String(b.parentBoardId) === String(id))));
    changed({ id, deleted: true });
    background(syncDeletion(id, t));
}
function syncDeletion(id, t) {
    const key = String(id), version = (syncVersions.get(key) || 0) + 1;
    syncVersions.set(key, version);
    if (!uid()) { syncEvent({ id, state: 'local' }); return Promise.resolve(); }
    syncEvent({ id, state: 'saving' });
    return enqueue(key, async () => { await revokeRooms(id, []); await writeTombstone(id, t); }).then(() => {
        if (syncVersions.get(key) === version) syncEvent({ id, state: 'synced' });
    }, error => {
        if (syncVersions.get(key) === version) syncEvent({ id, state: 'error', error });
        throw error;
    });
}
async function writeTombstone(id, t) {
    await setDoc(ref(id), { id: String(id), userId: uid(), _t: t, _deleted: true }, { merge: true });
}
// Đặt chuỗi ghi theo id để bản cũ không hoàn tất sau bản mới trong cùng tab.
const pending = new Map();
export function pendingCount() { return new Set([...pending.keys(), ...[...syncStates].filter(([, value]) => value.state !== 'synced').map(([id]) => id)]).size; }

const DISCHARGES = 'benhPhongDischarges_v1';
export function recordDischarge(boardId, roomId, bed) {
    const all = read(DISCHARGES, {}), key = String(boardId);
    const entry = { id: `discharge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`, roomId, bed: structuredClone(bed), dischargedAt: new Date().toISOString() };
    all[key] = [...(all[key] || []), entry]; write(DISCHARGES, all); return entry;
}
export function listDischarges(boardId, { days = 7 } = {}) {
    const cutoff = Date.now() - Math.max(0, Number(days) || 0) * 86400000;
    return (read(DISCHARGES, {})[String(boardId)] || []).filter(entry => Date.parse(entry.dischargedAt) >= cutoff).sort((a, b) => b.dischargedAt.localeCompare(a.dischargedAt));
}
export function dischargesToday(boardId, roomId) {
    const now = new Date();
    return (read(DISCHARGES, {})[String(boardId)] || []).filter(entry => {
        const date = new Date(entry.dischargedAt);
        return String(entry.roomId) === String(roomId) && Number.isFinite(date.getTime()) && date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    }).length;
}
export function removeDischarge(boardId, id) {
    const all = read(DISCHARGES, {}), key = String(boardId);
    all[key] = (all[key] || []).filter(entry => entry.id !== id); write(DISCHARGES, all);
}
function enqueue(id, fn) {
    const task = (pending.get(id) || Promise.resolve()).catch(() => {}).then(fn);
    pending.set(id, task); task.finally(() => { if (pending.get(id) === task) pending.delete(id); }).catch(() => {});
    return task;
}
export function pushBoardNow(board, removedRooms = []) {
    if (!uid()) return Promise.reject(new Error('Chưa đăng nhập'));
    const userId = uid(), snapshot = structuredClone(board);
    return enqueue(String(board.id), async () => {
        await revokeRooms(snapshot.id, removedRooms);
        if (snapshot.userId && snapshot.userId !== userId) {
            const data = { rooms: snapshot.rooms, gridCols: snapshot.gridCols, title: snapshot.title, departmentName: snapshot.departmentName, hospitalName: snapshot.hospitalName, updatedAt: new Date().toISOString() };
            await updateDoc(ref(snapshot.id), Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)));
            return;
        }
        const data = { ...snapshot, userId, _deleted: false };
        delete data._shared;
        // Quyền chia sẻ chỉ thay đổi qua updateBoardShare, không ghi đè bằng cache cũ.
        shareKeys.forEach(k => delete data[k]);
        await setDoc(ref(snapshot.id), data, { merge: true });
        if (snapshot.scopeRoomId != null) return;
        for (const room of snapshot.rooms || []) {
            const rid = shareId(snapshot.id, room.id);
            if (room.shared || getBoard(rid) || sharedRoomIds(snapshot).includes(String(room.id))) await writeRoom(snapshot, room.id, userId);
        }
    });
}
export function pushSharedBoardContent(board) {
    const rooms = structuredClone(board.rooms);
    return enqueue(String(board.id), () => updateDoc(ref(board.id), { rooms, updatedAt: serverTimestamp() }));
}
async function writeRoom(parent, roomId, userId) {
    const roomDoc = extractRoomShareDoc(parent, roomId);
    if (!roomDoc) throw new Error('Không tìm thấy phòng');
    await setDoc(ref(roomDoc.id), { ...roomDoc, userId, _deleted: false }, { merge: true });
    const old = getBoard(roomDoc.id);
    const cached = { ...old, ...roomDoc, userId };
    cacheBoard(cached);
    return cached;
}
export async function ensureRoomShareBoard(parentBoard, roomId) {
    const userId = uid(); if (!userId) throw new Error('Chưa đăng nhập');
    parentBoard = getBoard(parentBoard.id);
    if (!parentBoard) throw new Error('Không tìm thấy khoa');
    if (!extractRoomShareDoc(parentBoard, roomId)) throw new Error('Không tìm thấy phòng');
    const sharedRooms = { ...Object.fromEntries(sharedRoomIds(getBoard(parentBoard.id)).map(id => [id, true])), ...Object.fromEntries(sharedRoomIds(parentBoard).map(id => [id, true])), [String(roomId)]: true };
    parentBoard.sharedRooms = sharedRooms;
    const next = saveBoard(parentBoard);
    await pushBoardNow(next);
    return getBoard(shareId(parentBoard.id, roomId));
}
export async function updateBoardShare(boardId, patch) {
    const data = {};
    for (const key of shareKeys) if (Object.hasOwn(patch, key)) data[key] = patch[key];
    data.updatedAt = patch.updatedAt ?? new Date().toISOString();
    await setDoc(ref(boardId), data, { merge: true });
    const old = getBoard(boardId);
    if (old) cacheBoard({ ...old, ...data });
    changed({ id: boardId, share: true });
    return old ? { ...old, ...data } : data;
}
export async function fetchBoardById(id) {
    const snap = await getDoc(ref(id));
    return snap.exists() && !snap.data()._deleted ? { ...snap.data(), id: snap.id } : null;
}
export async function loadSharedBoard(id) {
    const board = await fetchBoardById(id);
    if (board) { cacheBoard(board); changed({ id: board.id }); }
    return board;
}
export function watchBoard(id, onData, onError) {
    return onSnapshot(ref(id), snap => onData(snap.exists() && !snap.data()._deleted ? { ...snap.data(), id: snap.id } : null), onError);
}
export async function syncWardNow() {
    const userId = uid(); if (!userId) return listBoards();
    const result = await getDocs(query(collection(db, COL), where('userId', '==', userId)));
    const local = new Map(allLocal().map(b => [String(b.id), b])), del = read(DEL, {}), cloud = new Map();
    result.forEach(s => cloud.set(s.id, { ...s.data(), id: s.id }));
    const user = sessionUser();
    if (user?.emailVerified && user.email) {
        try {
            const shared = await getDocs(query(collection(db, COL), where('sharedWith', 'array-contains', user.email.toLowerCase())));
            shared.forEach(s => { const data = s.data(); if (data.scopeRoomId == null && !data._deleted && data.userId !== userId) cloud.set(s.id, { ...data, id: s.id, _shared: true }); });
        } catch (e) { console.warn('[benh-phong] tải khoa chia sẻ lỗi:', e); }
    }
    // Ghi nhận bản chia sẻ phòng trước khi đẩy khoa, kể cả ở thiết bị mới.
    for (const [id, remote] of cloud) if (remote.scopeRoomId != null && !remote._deleted && !local.has(id) && !del[id]) {
        local.set(id, remote); cacheBoard(remote);
    }
    for (const [id, remote] of cloud) {
        if (remote._shared) { local.set(id, remote); continue; }
        const current = local.get(id), rt = Number(remote._t) || 0, lt = Number(current?._t) || 0, dt = Number(del[id]) || 0;
        if (remote._deleted) {
            if (rt >= lt && rt >= dt) { del[id] = rt; local.delete(id); }
            else if (current && lt > rt) await pushBoardNow(current);
            else if (dt > rt) await writeTombstone(id, dt);
        } else if (dt && dt >= rt && dt >= lt) { local.delete(id); await writeTombstone(id, dt); }
        else if (!current || rt > lt) { local.set(id, remote); if (rt > dt) delete del[id]; }
        else if (lt > rt) await pushBoardNow(current);
        else if (current) local.set(id, { ...current, ...Object.fromEntries(shareKeys.filter(k => k in remote).map(k => [k, remote[k]])) });
    }
    for (const [id, t] of Object.entries(del)) if (!cloud.has(id)) await writeTombstone(id, t);
    for (const [id, board] of local) if (!cloud.has(id) && !del[id] && board.scopeRoomId == null && (!board.userId || board.userId === userId)) await pushBoardNow(board);
    // writeRoom có thể đã làm mới snapshot trong khi đẩy khoa.
    for (const b of allLocal()) if (b.scopeRoomId != null && !del[b.id] && (!local.has(String(b.id)) || (Number(b._t) || 0) > (Number(local.get(String(b.id))._t) || 0))) local.set(String(b.id), b);
    write(DEL, del); write(KEY, [...local.values()]); changed({ sync: true });
    return listBoards();
}
