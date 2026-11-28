// File: features/quiz/quiz-offline-store.js
// Lưu trữ bộ đề để LÀM OFFLINE (không cần mạng).
// - Dữ liệu nặng (cả mảng `questions`) lưu trong IndexedDB.
// - Một chỉ mục id nhẹ lưu trong localStorage để giao diện biết NGAY bộ nào đã tải
//   mà không phải chờ truy vấn bất đồng bộ khi render thư viện.

import { fastImgUrl } from './img-proxy.js';
import { zimgIdsIn, zimgUrl, idFromUrl, loadZimg, ZIMG_CACHE } from '../../core/zimg.js';
import { currentOwner, deviceMode, isMyDevice } from '../../core/scope.js';

const DB_NAME = 'zitthenkne-offline';
const STORE = 'quizzes';
const IDS_KEY = 'zitthenkne_offline_quiz_ids';
// Ảnh của bộ đề lưu offline nằm kho RIÊNG: service worker không dọn theo hạn IMG_MAX của kho ảnh chạy lúc (mở nhiều
// bộ → ảnh bộ cũ bị đá khỏi kho trong khi bản đề vẫn còn). Kho này tự dọn khi bộ đề bị xóa (pruneQuizImages).
const QUIZ_IMG_CACHE = 'zitthenkne-quiz-img';

let _dbPromise = null;

function openDB() {
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) {
            reject(new Error('Trình duyệt không hỗ trợ IndexedDB'));
            return;
        }
        // Mở KHÔNG kèm số phiên bản (lấy bản hiện có) rồi kiểm kho. Trước đây mở cứng phiên bản 1: nếu offline.html (bản cũ) hay chỗ khác tạo ra
        // DB tên này MÀ CHƯA CÓ KHO thì không còn lần "nâng cấp" nào để dựng kho → mọi lần lưu bộ đề offline đều lỗi NotFoundError, vĩnh viễn.
        const make = (version) => {
            const req = version ? indexedDB.open(DB_NAME, version) : indexedDB.open(DB_NAME);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE)) {
                    db.createObjectStore(STORE, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => {
                const db = req.result;
                if (db.objectStoreNames.contains(STORE)) return resolve(db);
                const next = db.version + 1;      // tự chữa: DB thiếu kho → nâng phiên bản để dựng kho
                db.close();
                make(next);
            };
            req.onerror = () => reject(req.error);
        };
        make(0);
    });
    return _dbPromise;
}

function txStore(mode) {
    return openDB().then((db) => db.transaction(STORE, mode).objectStore(STORE));
}

// ---- Chỉ mục id (localStorage) — đọc đồng bộ, dùng khi render ----
function readIds() {
    try {
        const raw = localStorage.getItem(IDS_KEY);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
    } catch (e) {
        return [];
    }
}

function writeIds(ids) {
    try {
        localStorage.setItem(IDS_KEY, JSON.stringify([...new Set(ids)]));
    } catch (e) { /* hết dung lượng cũng không sao, IndexedDB là nguồn chính */ }
}

// ---- QUYỀN "LÀM OFFLINE" (core/features.js — admin bật / tắt theo tài khoản, mặc định TẮT) ----
// Chưa được mở (kể cả khách chưa đăng nhập) thì KHÔNG tải đề về máy: không lưu, không đọc lại bản cũ, bản đã tải trước đó bị xoá
// → mọi lượt làm đều phải có mạng, máy chủ (quiz_runs / quiz_guest) theo dõi được ai đang làm, máy nào đang làm.
// Bản đồng bộ đọc quyền đã lưu lần trước (core/features.js ghi 'myFeatures') — dùng cho nhãn giao diện; bản async hỏi token thật.
const ADMIN_EMAIL = 'vietthanhne@gmail.com';     // khớp ADMIN_EMAILS (core/device-limit.js) — admin luôn được
// Máy dùng chung (core/scope.js): không bao giờ lưu đề về máy — kể cả tài khoản đã được mở "Làm offline"
// MÁY CỦA TÔI (2026-11-10): đã đăng nhập VÀ máy chủ đã nhận máy này là máy của tài khoản (core/device-limit.js isMyDevice) → được làm offline,
// không cần admin mở riêng. Quyền admin "Làm offline" vẫn còn tác dụng cho máy chưa được nhận (vd đăng nhập mật khẩu chưa qua danh sách máy).
const lastUser = () => { try { return JSON.parse(localStorage.getItem('lastAuthUser') || 'null'); } catch (e) { return null; } };
export function offlineAllowedSync() {
    if (deviceMode() === 'shared') return false;
    try {
        const last = lastUser();
        if (!last?.uid) return false;
        if (isMyDevice(last.uid)) return true;
        if (String(last.email || '').toLowerCase() === ADMIN_EMAIL) return true;
        const c = JSON.parse(localStorage.getItem('myFeatures') || 'null');
        return c?.uid === last.uid && c.f?.offline === true;
    } catch (e) { return false; }
}
export async function offlineAllowed() {
    if (deviceMode() === 'shared') return false;
    const last = lastUser();
    if (last?.uid && isMyDevice(last.uid)) return true;
    try { return await (await import('../../core/features.js')).canUse('offline'); }
    catch (e) { return offlineAllowedSync(); }
}
const lockedError = () => Object.assign(new Error('Tài khoản của bạn chưa được admin mở "Làm offline" nên không tải đề về máy được.'), { code: 'offline-locked' });

// ---- ĐỀ CỦA NGƯỜI KHÁC KHÔNG TỰ LÀM OFFLINE ĐƯỢC (2026-11-10) ----
// Chỉ CHỦ bộ đề được tải đề về máy. Đề được chia sẻ (riêng, link công khai, link 1 thiết bị) chỉ khi chủ bật "Cho tải về làm offline"
// (allowOffline — hộp Chia sẻ, share-access.js): khi đó mới có nút Tải offline và máy mới tự lưu. Chủ tắt lại → bản đã tải tự xóa ở lần mở sau
// (metadata mới về qua quiz-fresh.js checkLocal). Vẫn cần quyền "Làm offline" của tài khoản (offlineAllowed) như trước.
export function quizOfflineOk(data) {
    return !!data && (data.allowOffline === true || (!!data.userId && data.userId === currentOwner()));
}
const notOwnerError = () => Object.assign(new Error('Bộ đề này của người khác — chủ bộ đề chưa cho tải về làm offline.'), { code: 'offline-not-owner' });

// ---- Bản đệm RIÊNG theo danh tính (core/scope.js): mỗi bản đề mang `_owner`; người khác trên cùng máy không đọc được ----
// Bản lưu đời cũ chưa có `_owner`: chỉ nhận cho người đang có id đó trong danh sách đề đã tải của mình (danh sách này cũng theo danh tính).
const ownsRecord = (rec) => !!rec && (rec._owner ? rec._owner === currentOwner() : readIds().includes(rec.id));
/** Xóa MỌI bản đề offline của mọi người (chuyển sang máy dùng chung). */
export async function wipeAllOffline() { wiped = false; await wipeOffline(); }

let wiped = false;
/** Không có quyền mà máy còn đề đã tải (tài khoản khác từng tải / quyền vừa bị tắt) → xoá sạch kho đề offline + ảnh đi kèm. */
async function wipeOffline() {
    if (wiped) return;
    wiped = true;
    try {
        const store = await txStore('readwrite');
        await new Promise((resolve, reject) => { const r = store.clear(); r.onsuccess = resolve; r.onerror = () => reject(r.error); });
        writeIds([]);
        await pruneQuizImages();
    } catch (e) { wiped = false; }
}
async function gate() {
    const ok = await offlineAllowed();
    if (!ok && (readIds().length || deviceMode() === 'shared')) wipeOffline();
    return ok;
}

/** Kiểm tra nhanh (đồng bộ) một bộ đề đã được tải offline hay chưa. */
export function isOfflineSavedSync(id) {
    return offlineAllowedSync() && readIds().includes(id);
}

/** Trả về Set tất cả id bộ đề đã tải offline (đồng bộ). */
export function getOfflineIdsSync() {
    return offlineAllowedSync() ? new Set(readIds()) : new Set();
}

/**
 * Trích xuất toàn bộ URL hình ảnh từ một bộ câu hỏi: ![...](url) hoặc <img src> nằm ở BẤT KỲ trường chữ nào
 * (câu hỏi, phương án, giải thích, giải thích từng phương án, ghi chú, mở rộng, ca lâm sàng, tự luận…) + trường image.
 */
export function extractQuizImageUrls(questions) {
    if (!Array.isArray(questions)) return [];
    const urls = new Set();
    const mdImgRegex = /!\[.*?\]\((https?:\/\/[^\s\)]+)\)/g;
    const htmlImgRegex = /<img[^>]+src=["'](https?:\/\/[^"'\s>]+)["']/gi;
    // Đi qua mọi chuỗi trong câu hỏi: liệt kê tay từng trường từng bỏ sót ảnh ở ghi chú / ca lâm sàng.
    const strings = (v, out, depth = 0) => {
        if (typeof v === 'string') out.push(v);
        else if (v && typeof v === 'object' && depth < 4) Object.values(v).forEach((x) => strings(x, out, depth + 1));
        return out;
    };

    questions.forEach((q) => {
        if (!q) return;
        if (q.image && typeof q.image === 'string' && q.image.startsWith('http')) {
            urls.add(q.image.trim());
        }
        const fullText = strings(q, []).join(' ');

        let m;
        while ((m = mdImgRegex.exec(fullText)) !== null) {
            urls.add(m[1].trim());
        }
        while ((m = htmlImgRegex.exec(fullText)) !== null) {
            urls.add(m[1].trim());
        }
        zimgIdsIn(fullText).forEach((id) => urls.add(zimgUrl(id)));      // ![](zimg:<id>) — ảnh lưu thẳng trong Firestore
    });

    return Array.from(urls);
}

/**
 * Tải 1 ảnh vào kho cache. Thử CORS trước; host không có CORS thì thử no-cors (ảnh đục).
 * Mỗi lần thử có hạn riêng 60 giây (proxy lần đầu kéo ảnh từ catbox có khi mất ~40 giây) (gồm cả đọc hết thân ảnh).
 * Trả true = đã cất; 'net' = lỗi mạng (đáng thử lại); false = hỏng thật / quá giờ (thử lại vô ích).
 */
async function fetchToCache(cache, url) {
    let out = false;
    for (const mode of ['cors', 'no-cors']) {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 60000);
        try {
            const res = await fetch(url, { mode, credentials: 'omit', signal: ctl.signal });
            if (!res.ok && res.type !== 'opaque') return false;   // lỗi HTTP thật (404…): đừng cất trang lỗi
            if (cache) await cache.put(url, res);
            return true;
        } catch (e) {
            if (ctl.signal.aborted) return false;                 // quá giờ: khỏi thử lại
            if (e && e.name === 'QuotaExceededError') throw e;    // máy hết chỗ: báo lên, đừng đếm như ảnh lỗi
            out = 'net';
        } finally {
            clearTimeout(timer);
        }
    }
    return out;
}

// Mở một bộ đề chạy HAI lượt tải ảnh gần như cùng lúc (từ bản trong máy, rồi từ bản vừa hỏi Firestore): lượt sau thấy
// ảnh chưa vào kho nên tải lại y hệt -> gấp đôi băng thông đúng lúc người dùng đang chờ ảnh câu đầu. Gộp theo URL.
const _imgInflight = new Map();
function fetchToCacheOnce(cache, url) {
    if (_imgInflight.has(url)) return _imgInflight.get(url);
    const p = fetchToCache(cache, url).finally(() => _imgInflight.delete(url));
    _imgInflight.set(url, p);
    return p;
}

/**
 * Tải và lưu trước hình ảnh vào CacheStorage (kho QUIZ_IMG_CACHE).
 * Nhờ đó Service Worker và trình duyệt có thể phục vụ ảnh ngay cả khi ngoại tuyến hoàn toàn.
 * Trả { total, cached, failed } — failed là số ảnh thật sự chưa tải được (gọi lại sẽ chỉ tải nốt những ảnh này).
 */
export async function cacheQuizImages(questions, { onProgress } = {}) {
    // Cùng URL mà trang sẽ thật sự gọi (ảnh catbox đi qua proxy) — không thì kho offline lưu nhầm link gốc chậm.
    const urls = extractQuizImageUrls(questions).map(fastImgUrl);
    if (!urls.length) return { total: 0, cached: 0, failed: 0 };

    let cache = null, zcache = null;
    try {
        if ('caches' in window) {
            cache = await caches.open(QUIZ_IMG_CACHE);
            zcache = await caches.open(ZIMG_CACHE);
        }
    } catch (e) {
        console.warn('CacheStorage không khả dụng:', e);
    }

    let done = 0;
    let failed = 0;
    const poolLimit = 6;
    const retry = [];       // lỗi mạng chập chờn: thử lại MỘT lần sau lượt chính (lúc đó băng thông đã rảnh)

    // Một ảnh → true (đã có / vừa cất) | 'net' | false
    async function one(url) {
        const zid = idFromUrl(url);
        // ảnh Firestore: đã có trong kho thì thôi (khỏi đọc cả ảnh ra chỉ để biết là có); chưa có thì lấy qua REST rồi cất (core/zimg.js)
        if (zid) {
            if (zcache && await zcache.match(url)) return true;
            try { await loadZimg(zid); return true; } catch (e) { return /404|rỗng|không hợp lệ/.test(e && e.message) ? false : 'net'; }
        }
        if (cache && await cache.match(url)) return true;
        return fetchToCacheOnce(cache, url);
    }

    async function run(list, isRetry) {
        const queue = [...list];
        const worker = async () => {
            while (queue.length > 0) {
                const url = queue.shift();
                let r = false;
                try { r = await one(url); }
                catch (err) {
                    if (err && err.name === 'QuotaExceededError') throw err;
                    console.warn('Không tải được ảnh offline:', url, err);
                }
                if (r === 'net' && !isRetry) { retry.push(url); continue; }
                if (r !== true) failed++;
                done++;
                if (onProgress) onProgress(done, urls.length, url);
            }
        };
        await Promise.all(Array.from({ length: Math.min(poolLimit, queue.length) }, worker));
    }

    await run(urls, false);
    if (retry.length) await run(retry, true);

    return { total: urls.length, cached: urls.length - failed, failed };
}

/**
 * Lưu một bộ đề để làm offline. `data` là toàn bộ dữ liệu doc quiz_sets (kèm `questions`).
 * Tự động tải trước toàn bộ hình ảnh vào CacheStorage để làm được khi mất mạng.
 * Trả về Promise.
 */
export async function saveOfflineQuiz(id, data, { auto = false, cacheImages = true, onProgress } = {}) {
    if (!await gate()) throw lockedError();
    if (!quizOfflineOk(data)) throw notOwnerError();
    const record = {
        ...data,
        id,
        _owner: currentOwner(),
        _offlineSavedAt: Date.now(),
        _fullAt: Date.now(),   // lần TẢI ĐỦ gần nhất (touchOfflineQuiz chỉ làm mới _offlineSavedAt) — hạn cứng 24h không tin dấu updatedAt
        _auto: auto,   // true = tự lưu khi mở bài (có thể bị dọn), false = người dùng tải tay
    };
    await new Promise((resolve, reject) => {
        txStore('readwrite').then((store) => {
            const req = store.put(record);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        }).catch(reject);
    });
    const ids = readIds();
    ids.push(id);
    writeIds(ids);
    if (!auto) askPersist();

    // Tải và lưu trước toàn bộ hình ảnh vào CacheStorage
    if (cacheImages && Array.isArray(data.questions) && data.questions.length > 0) {
        try {
            const r = await cacheQuizImages(data.questions, { onProgress });
            record.imgFailed = r.failed;
            record.imgTotal = r.total;
        } catch (imgErr) {
            if (imgErr && imgErr.name === 'QuotaExceededError') throw imgErr;
            console.warn('Lỗi khi nạp ảnh offline:', imgErr);
        }
    }

    return record;
}

// Xin trình duyệt giữ kho offline lâu dài: không có thì Safari / Chrome tự dọn khi máy chật hoặc lâu không mở → tưởng đã tải mà mất. Hỏi một lần mỗi trang.
let _persistAsked = false;
function askPersist() {
    if (_persistAsked) return;
    _persistAsked = true;
    try { navigator.storage?.persist?.().catch(() => {}); } catch (e) { /* trình duyệt cũ */ }
}

/** Lỗi tải offline → câu ngắn cho người dùng. */
export function offlineErrorText(e) {
    if (e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''))) return 'Máy hết dung lượng — xóa bớt bản offline cũ rồi tải lại.';
    if (e && (e.code === 'offline-locked' || e.code === 'offline-not-owner')) return e.message;
    if (e && e.code === 'permission-denied') return 'Không còn quyền xem bộ đề này.';
    if (navigator.onLine === false) return 'Mất mạng giữa chừng — có mạng lại thì tải tiếp.';
    return 'Mạng chập chờn — bấm tải lại để tải nốt.';
}

/** Máy sắp đầy kho (≥ 90%) → câu nhắc, không thì ''. */
export async function storageNote() {
    try {
        const { usage, quota } = await navigator.storage.estimate();
        if (quota && usage / quota >= 0.9) return ` Bộ nhớ trình duyệt đã dùng ${Math.round(usage / quota * 100)}%.`;
    } catch (e) { /* không hỗ trợ */ }
    return '';
}

/** Lấy bộ đề đã lưu offline theo id. Trả về dữ liệu doc (hoặc null nếu chưa có). */
export async function getOfflineQuiz(id) {
    try {
        if (!await gate()) return null;
        const rec = await new Promise((resolve, reject) => {
            txStore('readonly').then((store) => {
                const req = store.get(id);
                req.onsuccess = () => resolve(ownsRecord(req.result) ? req.result : null);
                req.onerror = () => reject(req.error);
            }).catch(reject);
        });
        // Đề người khác mà chủ không (còn) cho offline — kể cả bản tải từ trước khi có luật này → xóa, không dùng
        if (rec && !quizOfflineOk(rec)) { deleteOfflineQuiz(id).catch(() => {}); return null; }
        return rec;
    } catch (e) {
        return null;
    }
}

/** Đã hỏi máy chủ và bản trong máy vẫn đúng → làm mới mốc "tươi" (_offlineSavedAt) mà KHÔNG ghi lại cả bộ câu hỏi / dò lại ảnh. */
export async function touchOfflineQuiz(id) {
    try {
        const rec = await getOfflineQuiz(id);
        if (!rec) return;
        rec._offlineSavedAt = Date.now();
        await new Promise((resolve, reject) => {
            txStore('readwrite').then((store) => {
                const req = store.put(rec);
                req.onsuccess = () => resolve();
                req.onerror = () => reject(req.error);
            }).catch(reject);
        });
    } catch (e) { /* không ghi được thì lần sau hỏi lại, không sao */ }
}

/** Gắn dấu thời gian máy chủ (`updateTime` của doc quiz_sets) cho bản trong máy — chỉ khi bản trong máy ĐÚNG là bản vừa tải/ghi lên. */
export async function setOfflineStamp(id, stamp) {
    if (!stamp) return;
    try {
        const rec = await getOfflineQuiz(id);
        if (!rec) return;
        rec._srvStamp = stamp;
        await new Promise((resolve, reject) => {
            txStore('readwrite').then((store) => {
                const req = store.put(rec);
                req.onsuccess = () => resolve();
                req.onerror = () => reject(req.error);
            }).catch(reject);
        });
    } catch (e) { /* không ghi được thì lần sau tải lại, không sao */ }
}

/** Vá vài trường (metadata vừa đổi trên máy chủ, câu hỏi giữ nguyên — quiz-fresh.js checkLocal) mà không ghi lại ảnh. `drop` = trường đã bị gỡ. */
export async function patchOfflineQuiz(id, patch, drop = []) {
    const rec = await getOfflineQuiz(id);
    if (!rec) return;
    Object.assign(rec, patch, { _offlineSavedAt: Date.now() });
    drop.forEach((k) => { delete rec[k]; });
    await new Promise((resolve, reject) => {
        txStore('readwrite').then((store) => {
            const req = store.put(rec);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        }).catch(reject);
    });
}

/** Xóa bản offline của một bộ đề. */
export async function deleteOfflineQuiz(id, { prune = true } = {}) {
    await new Promise((resolve, reject) => {
        txStore('readwrite').then((store) => {
            const req = store.delete(id);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        }).catch(reject);
    });
    writeIds(readIds().filter((x) => x !== id));
    if (prune) await pruneQuizImages();
}

/** Bỏ khỏi kho ảnh những ảnh không còn bộ đề offline nào dùng (ảnh dùng chung giữa các bộ được giữ lại).
 *  Dọn cả kho zimg (ảnh Firestore): trước đây kho này chỉ thêm không bớt — mỗi bộ từng mở để lại ảnh trong máy mãi. */
async function pruneQuizImages() {
    try {
        const all = await listOfflineQuizzes({ everyone: true });     // ảnh còn bộ đề của NGƯỜI KHÁC trên máy dùng thì giữ
        if (!all.length && readIds().length) return;      // đọc IndexedDB lỗi (trả rỗng) — đừng vì thế mà xóa sạch kho ảnh
        const keep = new Set();
        for (const q of all) {
            extractQuizImageUrls(q.questions).forEach((u) => keep.add(new URL(fastImgUrl(u)).href));
        }
        for (const name of [QUIZ_IMG_CACHE, ZIMG_CACHE]) {
            const cache = await caches.open(name);
            for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
        }
    } catch (e) { /* dọn không được thì thôi, ảnh thừa không hại */ }
}

/**
 * Chờ `promise` tối đa `ms`; quá hạn thì trả `undefined` (promise vẫn chạy tiếp ở nền), lỗi thì ném như thường.
 * Dành cho mạng chập chờn: máy vẫn báo "có mạng" nhưng không tới được máy chủ — Firestore phải chờ
 * ~10 giây mới chịu lùi về cache, trong khi bản tải về máy mở được ngay.
 */
export const SLOW_NET_MS = 4000;
export function within(promise, ms = SLOW_NET_MS) {
    return Promise.race([promise, new Promise((r) => setTimeout(r, ms))]);
}

// Số bộ đề TỰ lưu giữ lại (bộ người dùng tải tay không tính, không bị dọn).
const AUTO_LIMIT = 40;

/**
 * Gọi mỗi lần mở bài khi ONLINE: lưu luôn bộ đề xuống máy để lần sau mất mạng vẫn
 * làm được mà không phải bấm tải. Bộ đã tải tay thì chỉ cập nhật, giữ nguyên nhãn.
 */
export async function autoCacheQuiz(id, data) {
    try {
        if (!await gate()) return;
        const existing = await getOfflineQuiz(id);
        const auto = existing ? !!existing._auto : true;
        await saveOfflineQuiz(id, data, { auto });
        await pruneAutoCached();
    } catch (e) { /* hết dung lượng / lỗi IDB: bỏ qua, không chặn làm bài */ }
}

/** Dọn bớt các bộ TỰ lưu cũ nhất khi vượt AUTO_LIMIT. */
async function pruneAutoCached() {
    const all = await listOfflineQuizzes();
    const autos = all.filter((q) => q._auto).sort((a, b) => (b._offlineSavedAt || 0) - (a._offlineSavedAt || 0));
    for (const q of autos.slice(AUTO_LIMIT)) await deleteOfflineQuiz(q.id, { prune: false });
    if (autos.length > AUTO_LIMIT) await pruneQuizImages();
}

/** Danh sách metadata các bộ đề đã tải offline (để màn hình quản lý nếu cần). */
export async function listOfflineQuizzes({ everyone = false } = {}) {
    try {
        return await new Promise((resolve, reject) => {
            txStore('readonly').then((store) => {
                const req = store.getAll();
                req.onsuccess = () => resolve((req.result || []).filter(r => everyone || ownsRecord(r)));
                req.onerror = () => reject(req.error);
            }).catch(reject);
        });
    } catch (e) {
        return [];
    }
}
