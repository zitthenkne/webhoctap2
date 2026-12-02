import { mountWardStudio } from './ward-studio.js';
import { listLocal, syncFromCloud } from '../medical-record/record-store.js';
import { listFolders } from '../medical-record/folder-store.js';
import { syncWardNow } from '../medical-record/ward-store.js';
import { onSessionUser, sessionUser } from '../../core/auth-session.js';
import { showToast } from '../../core/utils.js';

const initialBoardId = new URLSearchParams(location.search).get('board') || '';
const studio = mountWardStudio({
    container: document.getElementById('ward-dept-root'), scope: 'dept', initialBoardId,
    getRecords: listLocal, getFolders: listFolders, getActiveFolderId: () => '',
    getUser: sessionUser, onToast: showToast, onRecordCreated: () => studio.refresh(),
    onOpenRoom: (bid, rid, bedId) => {
        location.href = 'ward-room.html?board=' + encodeURIComponent(bid) + '&room=' + encodeURIComponent(rid) + (bedId ? '&bed=' + encodeURIComponent(bedId) : '');
    }
});
onSessionUser(async user => {
    if (!user) return;
    const results = await Promise.allSettled([syncFromCloud(), syncWardNow()]);
    results.forEach(result => { if (result.status === 'rejected') console.warn('[bệnh phòng] đồng bộ lỗi', result.reason); });
    studio.refresh();
});
