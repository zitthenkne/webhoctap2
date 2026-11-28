// File: features/quiz/offline-sync.js
// Giữ các bộ đề đã tải về máy luôn ĐỦ & MỚI NHẤT.
// - syncOneOffline: một bộ — chưa có thì tải; có rồi thì hỏi dấu ~1 KB (quiz-fresh.js checkLocal): y nguyên → không tải lại (chỉ tải nốt ảnh thiếu),
//   nội dung đổi → tải lại cả bộ.
// - initOfflineAutoRefresh: tự chạy lượt kiểm tra ngầm khi mở trang (≥ 30 phút từ lần trước) và mỗi lần có mạng lại.

import { db } from '../../core/firebase-init.js';
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { showToast } from '../../core/utils.js';
import { fetchQuizFull, checkLocal } from './quiz-fresh.js';
import { getOfflineQuiz, patchOfflineQuiz, saveOfflineQuiz, cacheQuizImages, getOfflineIdsSync, isOfflineSavedSync, offlineAllowedSync } from './quiz-offline-store.js';

/** Đang chạy lượt tải tay hàng loạt (library-cards.js) → lượt ngầm nhường. */
export const syncState = { bulk: false };

// Bản ĐỦ từ máy chủ (null = không có). REST fetchQuizFull thay getDoc: SDK tưởng mình offline thì trả bản cache cũ → cất về máy
// thiếu câu / ảnh mới thêm. Kèm dấu máy chủ (_srvStamp) để lần mở sau chỉ hỏi dấu, khỏi tải lại cả bộ. Bộ kiểu cũ tách ruột → quiz_payloads.
export async function fetchQuizForOffline(quizId) {
    const full = await fetchQuizFull(quizId);
    if (!full) return null;
    const quizData = { ...full.data, id: quizId };
    if (full.stamp) quizData._srvStamp = full.stamp;
    if (!Array.isArray(quizData.questions) || quizData.questions.length === 0) {
        try {
            const p = await getDoc(doc(db, 'quiz_payloads', quizId));
            if (p.exists() && Array.isArray(p.data().questions)) quizData.questions = p.data().questions;
        } catch (pErr) {
            console.warn('Không tải được payload questions từ quiz_payloads:', pErr);
        }
    }
    return quizData;
}

/**
 * Đưa MỘT bộ đề trên máy về trạng thái "đủ & mới nhất".
 * keepAuto=false (tải tay): bộ TỰ lưu (_auto, có thể bị dọn khi vượt AUTO_LIMIT) thành bộ tải tay để không mất. Lượt ngầm giữ nguyên nhãn.
 * → { kind: 'added'|'updated'|'same'|'gone'|'failed', imgFailed }
 */
export async function syncOneOffline(id, { onProgress, keepAuto = false } = {}) {
    const local = isOfflineSavedSync(id) ? await getOfflineQuiz(id) : null;
    if (local) {
        const r = await checkLocal(id, local);
        if (r.verdict === 'denied' || r.verdict === 'missing') return { kind: 'gone' };
        if (r.verdict === 'error') return { kind: 'failed' };
        if (r.verdict === 'same' || r.verdict === 'meta') {
            const rec = r.data || local;
            if (rec._auto && !keepAuto) await patchOfflineQuiz(id, { _auto: false });
            const img = await cacheQuizImages(rec.questions, { onProgress });     // ảnh đã có chỉ dò kho, không tải lại
            return { kind: 'same', imgFailed: img.failed };
        }
    }
    const data = await fetchQuizForOffline(id);
    if (!data) return { kind: 'gone' };
    const saved = await saveOfflineQuiz(id, data, { auto: keepAuto && !!local?._auto, onProgress });
    return { kind: local ? 'updated' : 'added', imgFailed: saved.imgFailed || 0 };
}

/** Chạy fn trên từng phần tử, tối đa n việc cùng lúc. */
export async function pool(items, n, fn) {
    const q = [...items];
    await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await fn(q.shift()); }));
}

// ---- Lượt kiểm tra ngầm ----
const LAST_KEY = 'zitthenkne_offline_refresh_at';     // localStorage: mọi tab / trang dùng chung một mốc
const LOAD_GAP = 30 * 60 * 1000;                       // mở trang: chỉ chạy nếu lần trước đã quá 30 phút
const ONLINE_GAP = 60 * 1000;                          // có mạng lại: chạy luôn, trừ khi tab khác vừa chạy < 1 phút
let running = false;

async function refreshOfflineQuizzes(gap, skip) {
    if (running || syncState.bulk || navigator.onLine === false || !offlineAllowedSync()) return;
    const last = Number(localStorage.getItem(LAST_KEY)) || 0;
    if (Date.now() - last < gap) return;
    running = true;
    try {
        localStorage.setItem(LAST_KEY, String(Date.now()));
        const ids = [...getOfflineIdsSync()].filter(id => id !== skip);
        let updated = 0;
        await pool(ids, 2, async (id) => {
            if (navigator.onLine === false || syncState.bulk) return;
            try { if ((await syncOneOffline(id, { keepAuto: true })).kind === 'updated') updated++; }
            catch (e) { console.warn('Cập nhật bản offline lỗi:', id, e); }
        });
        if (updated) showToast(`Đã cập nhật bản mới cho ${updated} bộ đề offline.`, 'info', 4000);
    } catch (e) { /* lượt sau thử lại */ }
    finally { running = false; }
}

/** Gọi một lần mỗi trang. `skip` = bộ đề trang đang mở (trang làm bài tự kiểm tra bộ của nó). */
export function initOfflineAutoRefresh({ skip } = {}) {
    setTimeout(() => refreshOfflineQuizzes(LOAD_GAP, skip), 8000);       // đợi trang tải xong, khỏi tranh mạng với nội dung chính
    window.addEventListener('online', () => setTimeout(() => refreshOfflineQuizzes(ONLINE_GAP, skip), 3000));
}
