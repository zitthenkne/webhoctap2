import { mountWardStudio } from './ward-studio.js';
import { listLocal, syncFromCloud } from '../medical-record/record-store.js';
import { listFolders } from '../medical-record/folder-store.js';
import { syncWardNow } from '../medical-record/ward-store.js';
import { onSessionUser, sessionUser } from '../../core/auth-session.js';
import { showToast } from '../../core/utils.js';

const params = new URLSearchParams(location.search);
const initialBoardId = params.get('board') || '';
const initialRoomId = params.get('room') || '';
const initialBedId = params.get('bed') || '';
if (initialBoardId) document.getElementById('ward-dept-link').href = 'ward-dept.html?board=' + encodeURIComponent(initialBoardId);
const studio = mountWardStudio({
    container: document.getElementById('ward-room-root'), scope: 'room', initialBoardId, initialRoomId, initialBedId,
    getRecords: listLocal, getFolders: listFolders, getActiveFolderId: () => '',
    getUser: sessionUser, onToast: showToast, onRecordCreated: () => studio.refresh(),
    onOpenDept: bid => { location.href = 'ward-dept.html' + (bid ? '?board=' + encodeURIComponent(bid) : ''); }
});
onSessionUser(async user => {
    if (!user) return;
    const results = await Promise.allSettled([syncFromCloud(), syncWardNow()]);
    results.forEach(result => { if (result.status === 'rejected') console.warn('[bệnh phòng] đồng bộ lỗi', result.reason); });
    studio.refresh();
});
