/**
 * features/video-hoc/video-store.js
 * Tầng lưu trữ & đồng bộ Firebase Firestore cho Video Học + Telemetry NCKH (dùng chung core/firebase-init.js của webhoctap2).
 */
import { anonymizeUid, gopHoc, gopTienDo } from './video-feed-core.js';

/** Firebase nạp song song với trang: phim đầu tiên chiếu từ dữ liệu trong máy, không phải chờ */
const nap = Promise.all([
    import('../../core/firebase-init.js'),
    import('https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js'),
]).then(([init, sdk]) => ({ ...sdk, db: init.db, auth: init.auth }));
nap.catch(() => {}); // không mạng, chưa lưu Firebase: từng hàm bên dưới tự lùi về dữ liệu trong máy

/** Firebase đã xác nhận đúng người này đang đăng nhập; null = khách, đã đổi người hoặc chưa nạp được */
async function dangNhap(uid) {
    try {
        const fb = await nap;
        await fb.auth.authStateReady();
        return uid && fb.auth.currentUser?.uid === uid ? fb : null;
    } catch (_) {
        return null;
    }
}

const ADMIN_EMAILS = ['vietthanhne@gmail.com'];
const ADMIN_UIDS = ['qZ5dzmJzrjdpN9l4n9x5UGPwHE43'];
const LOCAL_PROG_PREFIX = 'zitthenk_video_prog_v1::';
const LOCAL_FOLLOW_PREFIX = 'vh_follow_v1::';
const HOC = { ret: 'vh_retention_v1', game: 'vh_game_v1', taste: 'vh_taste_v1' }; // phần học đồng bộ theo tài khoản, mỗi người một ngăn trong máy
const LOCAL_VIDEOS_CACHE = 'zitthenk_study_videos_cache_v1';

export function isVideoAdmin(user) {
    if (!user) return false;
    if (ADMIN_UIDS.includes(user.uid)) return true;
    const email = String(user.email || '').toLowerCase();
    return ADMIN_EMAILS.includes(email) || user.admin === true;
}

export function progressDocId(uid, videoId) {
    return `${uid}__${videoId}`;
}

function readLocalJson(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
        return fallback;
    }
}

function writeLocalJson(key, val) {
    try {
        localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
        /* ignore quota errors */
    }
}

/** Tải danh sách video học từ Firestore `study_videos` (có cache cục bộ để mở tức thì) */
export async function loadStudyVideos(user) {
    const map = new Map();
    const admin = isVideoAdmin(user);

    try {
        const { db, collection, getDocs, query, where } = await nap;
        if (admin) {
            const snap = await getDocs(collection(db, 'study_videos'));
            snap.forEach((d) => map.set(d.id, { id: d.id, ...d.data() }));
        } else {
            const tasks = [getDocs(query(collection(db, 'study_videos'), where('isPublic', '==', true)))];
            if (user?.uid) {
                tasks.push(getDocs(query(collection(db, 'study_videos'), where('userId', '==', user.uid))));
            }
            const snaps = await Promise.all(tasks);
            for (const snap of snaps) {
                snap.forEach((d) => map.set(d.id, { id: d.id, ...d.data() }));
            }
        }
        const list = Array.from(map.values());
        if (!list.length) throw new Error('danh sách rỗng'); // mất mạng thì Firestore trả rỗng chứ không báo lỗi: đừng ghi đè bản trong máy
        writeLocalJson(LOCAL_VIDEOS_CACHE, list);
        return list;
    } catch (err) {
        console.warn('[video-store] Không tải được study_videos từ mạng, dùng cache:', err);
        return readLocalJson(LOCAL_VIDEOS_CACHE, []);
    }
}

/** Bản lưu trong máy để hiện ngay khi mở, trước khi mạng trả lời (chỉ video công khai hoặc của chính người này) */
export function readCachedVideos(user) {
    return {
        videos: readLocalJson(LOCAL_VIDEOS_CACHE, []).filter((v) => v.isPublic === true || (user?.uid && v.userId === user.uid)),
        progress: readLocalJson(LOCAL_PROG_PREFIX + (user?.uid || 'guest'), {}),
    };
}

/** Mục đang theo dõi { paths, at }: lưu trong máy theo người, đồng bộ qua users/{uid}. Mới đăng nhập thì mang theo lựa chọn lúc còn là khách */
export function readFollows(uid) {
    const saved = readLocalJson(LOCAL_FOLLOW_PREFIX + (uid || 'guest'), null) || readLocalJson(LOCAL_FOLLOW_PREFIX + 'guest', null);
    return Array.isArray(saved?.paths) ? saved : { paths: [], at: 0 };
}

export async function loadFollows(uid) {
    const local = readFollows(uid);
    if (!uid) return local;
    try {
        const { db, doc, getDoc } = await nap;
        const remote = (await getDoc(doc(db, 'users', uid))).data()?.videoFollows;
        if (Array.isArray(remote?.paths) && remote.at > local.at) {
            writeLocalJson(LOCAL_FOLLOW_PREFIX + uid, remote);
            return remote;
        }
        if (local.at > (remote?.at || 0)) saveFollows(uid, local.paths); // chọn lúc là khách hoặc lúc mất mạng
    } catch (err) {
        console.warn('[video-store] Dùng mục theo dõi trong máy:', err);
    }
    return local;
}

export function saveFollows(uid, paths) {
    const val = { paths: paths.slice(0, 200), at: Date.now() };
    writeLocalJson(LOCAL_FOLLOW_PREFIX + (uid || 'guest'), val);
    if (uid) {
        dangNhap(uid).then((fb) => fb?.setDoc(fb.doc(fb.db, 'users', uid), { videoFollows: val }, { merge: true })).catch((err) => console.warn('[video-store] Chưa đồng bộ được mục theo dõi:', err));
    }
}

/** Phần học của một người: ret = chuỗi ngày, XP, tim; game = rương, bạn đồng hành; taste = sở thích theo bài, tập đã thấy, chế độ học */
export const docHoc = (phan, uid) => readLocalJson(`${HOC[phan]}::${uid || 'guest'}`, null) || (uid ? null : readLocalJson(HOC[phan], null)); // bản cũ không ghi tên người
export const luuHoc = (phan, uid, val) => writeLocalJson(`${HOC[phan]}::${uid || 'guest'}`, val);

/** Đăng nhập trên máy của mình: những gì đã học lúc là khách theo vào tài khoản. Máy dùng chung thì không, có thể là của người khác */
export function nhanCuaKhach(uid) {
    if (!uid || localStorage.getItem('deviceMode') === 'shared') return;
    const prog = readLocalJson(LOCAL_PROG_PREFIX + 'guest', null);
    if (prog) {
        const cua = readLocalJson(LOCAL_PROG_PREFIX + uid, {});
        for (const id in prog) cua[id] = { ...gopTienDo(cua[id], prog[id]), userId: uid, anonId: anonymizeUid(uid) };
        writeLocalJson(LOCAL_PROG_PREFIX + uid, cua);
        localStorage.removeItem(LOCAL_PROG_PREFIX + 'guest');
    }
    const khach = { ret: docHoc('ret'), game: docHoc('game'), taste: docHoc('taste') };
    if (!khach.ret && !khach.game && !khach.taste) return;
    const gop = gopHoc({ ret: docHoc('ret', uid) || {}, game: docHoc('game', uid), taste: docHoc('taste', uid) }, khach);
    for (const phan in HOC) {
        luuHoc(phan, uid, gop[phan]);
        localStorage.removeItem(`${HOC[phan]}::guest`);
    }
    localStorage.removeItem(HOC.ret);
}

const chuan = (x) => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
/** Gộp phần học trong máy với bản ở tài khoản (users/{uid}.videoHoc), có khác thì ghi lên. null = chưa đồng bộ được, lần mở sau gộp lại */
export async function dongBoHoc(uid, may) {
    try {
        const fb = await dangNhap(uid);
        if (!fb) return null;
        const ref = fb.doc(fb.db, 'users', uid);
        const xa = (await fb.getDoc(ref)).data()?.videoHoc || {};
        const gop = JSON.parse(JSON.stringify(gopHoc(may, xa))); // Firestore không nhận undefined
        if (chuan(gop) !== chuan(xa)) await fb.setDoc(ref, { videoHoc: gop }, { merge: true });
        return gop;
    } catch (err) {
        console.warn('[video-store] Chưa đồng bộ được chuỗi ngày, rương:', err);
        return null;
    }
}

/** Tải toàn bộ tiến độ xem & lịch đường cong lãng quên của người dùng hiện tại */
export async function loadUserProgress(uid) {
    const localKey = LOCAL_PROG_PREFIX + (uid || 'guest');
    const localMap = readLocalJson(localKey, {});
    if (!uid) return localMap;

    try {
        const { db, collection, getDocs, query, where } = await nap;
        const q = query(collection(db, 'study_video_progress'), where('userId', '==', uid));
        const snap = await getDocs(q);
        const merged = { ...localMap };
        const chuaLen = new Set(Object.keys(localMap)); // xem lúc là khách hoặc lúc mất mạng
        snap.forEach((d) => {
            const data = d.data();
            const vid = data.videoId || d.id.split('__')[1];
            if (!vid) return;
            const prev = merged[vid];
            if (!prev || (data.lastWatchedAt || 0) >= (prev.lastWatchedAt || 0)) {
                merged[vid] = data;
                chuaLen.delete(vid);
            }
        });
        writeLocalJson(localKey, merged);
        for (const vid of chuaLen) ghiTienDo(uid, { ...merged[vid], videoId: vid });
        return merged;
    } catch (err) {
        console.warn('[video-store] Dùng tiến độ cục bộ do lỗi đồng bộ:', err);
        return localMap;
    }
}

/** Lưu tiến độ xem + lịch đường cong lãng quên (lưu ngay localStorage + đồng bộ Firebase) */
export async function saveVideoProgress(uid, progressObj) {
    const localKey = LOCAL_PROG_PREFIX + (uid || 'guest');
    const localMap = readLocalJson(localKey, {});
    const enriched = {
        ...progressObj,
        userId: uid || 'guest',
        anonId: anonymizeUid(uid || 'guest'),
    };
    localMap[progressObj.videoId] = enriched;
    writeLocalJson(localKey, localMap);
    return ghiTienDo(uid, enriched);
}

async function ghiTienDo(uid, progressObj) {
    const fb = await dangNhap(uid);
    if (!fb) return { synced: false };
    const { db, doc, serverTimestamp, setDoc } = fb;

    const payload = {
        userId: uid,
        anonId: anonymizeUid(uid),
        videoId: String(progressObj.videoId),
        lessonId: String(progressObj.lessonId || ''),
        arm: progressObj.arm === 'control' ? 'control' : 'intervention',
        maxWatchedRatio: Math.max(0, Math.min(1, Number(progressObj.maxWatchedRatio) || 0)),
        lastPositionSec: Math.max(0, Math.min(7200, Number(progressObj.lastPositionSec) || 0)),
        completed: !!progressObj.completed,
        needsReturn: !!progressObj.needsReturn,
        completedCount: Math.max(0, Math.floor(Number(progressObj.completedCount) || 0)),
        skippedEarlyCount: Math.max(0, Math.floor(Number(progressObj.skippedEarlyCount) || 0)),
        requeueCompletedCount: Math.max(0, Math.floor(Number(progressObj.requeueCompletedCount) || 0)),
        srsStage: Math.max(0, Math.floor(Number(progressObj.srsStage) || 0)),
        intervalDays: Math.max(0, Number(progressObj.intervalDays) || 0),
        dueAt: typeof progressObj.dueAt === 'number' ? progressObj.dueAt : null,
        lastRating: ['again', 'hard', 'good', 'easy'].includes(progressObj.lastRating) ? progressObj.lastRating : null,
        hold2xMs: Math.max(0, Math.min(86_400_000, Math.round(Number(progressObj.hold2xMs) || 0))),
        hold2xCount: Math.max(0, Math.floor(Number(progressObj.hold2xCount) || 0)),
        totalWatchSec: Math.max(0, Math.round((Number(progressObj.totalWatchSec) || 0) * 10) / 10),
        microQuizAttempts: Math.max(0, Math.floor(Number(progressObj.microQuizAttempts) || 0)),
        microQuizCorrect: Math.max(0, Math.floor(Number(progressObj.microQuizCorrect) || 0)),
        quizSolved: (progressObj.quizSolved || []).slice(0, 50).map(String),
        quizAsked: (progressObj.quizAsked || []).slice(-50).map(String),
        seenSegs: String(progressObj.seenSegs || '').slice(0, 1000),
        lastWatchedAt: Number(progressObj.lastWatchedAt) || Date.now(),
        updatedAt: serverTimestamp(),
    };

    try {
        await setDoc(doc(db, 'study_video_progress', progressDocId(uid, progressObj.videoId)), payload, { merge: true });
        return { synced: true };
    } catch (err) {
        console.warn('[video-store] Lỗi ghi study_video_progress lên Firestore:', err);
        return { synced: false, error: err };
    }
}

/** Ghi 1 sự kiện telemetry bất biến vào `study_video_events` phục vụ phân tích NCKH */
export async function logResearchEvent(uid, evt) {
    if (!uid || !evt?.videoId || !evt?.eventType) return;
    const clientTs = Date.now();
    const fb = await dangNhap(uid);
    if (!fb) return;
    const { addDoc, collection, db, serverTimestamp } = fb;
    const payload = {
        userId: uid,
        anonId: anonymizeUid(uid),
        arm: evt.arm === 'control' ? 'control' : 'intervention',
        videoId: String(evt.videoId).slice(0, 120),
        lessonId: String(evt.lessonId || '').slice(0, 120),
        eventType: evt.eventType,
        watchedRatio: Math.max(0, Math.min(1, Number(evt.watchedRatio) || 0)),
        positionSec: Math.max(0, Math.min(7200, Math.round((Number(evt.positionSec) || 0) * 10) / 10)),
        playbackRate: Math.max(0.25, Math.min(4, Number(evt.playbackRate) || 1)),
        isReview: !!evt.isReview,
        isRequeue: !!evt.isRequeue,
        quizCorrect: typeof evt.quizCorrect === 'boolean' ? evt.quizCorrect : null,
        rating: ['again', 'hard', 'good', 'easy'].includes(evt.rating) ? evt.rating : null,
        durationMs: Math.max(0, Math.min(3_600_000, Math.round(Number(evt.durationMs) || 0))),
        clientTs,
        at: serverTimestamp(),
    };
    try {
        await addDoc(collection(db, 'study_video_events'), payload);
    } catch (err) {
        console.warn('[video-store] Không ghi được telemetry event:', err);
    }
}

/** Thêm hoặc cập nhật 1 video học vào `study_videos` (Admin / Owner) */
export async function saveStudyVideo(uid, videoId, fields) {
    const { db, doc, serverTimestamp, setDoc } = await nap;
    const id = String(videoId || `vid_${Date.now()}`).replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 100);
    const payload = {
        userId: uid,
        title: String(fields.title || '').trim().slice(0, 200),
        subject: String(fields.subject || 'Y khoa Y4').trim().slice(0, 100),
        subjectOrder: Math.max(0, Math.floor(Number(fields.subjectOrder) || 1)),
        lessonId: String(fields.lessonId || 'bai-chung').trim().slice(0, 120),
        lessonTitle: String(fields.lessonTitle || 'Bài học chung').trim().slice(0, 200),
        lessonOrder: Math.max(0, Math.floor(Number(fields.lessonOrder) || 1)),
        episodeOrder: Math.max(1, Math.floor(Number(fields.episodeOrder) || 1)),
        episodeTotal: Math.max(1, Math.floor(Number(fields.episodeTotal) || 1)),
        summary: String(fields.summary || '').trim().slice(0, 500),
        videoUrl: String(fields.videoUrl || '').trim().slice(0, 2048),
        posterUrl: String(fields.posterUrl || '').trim().slice(0, 2048),
        durationSec: Math.max(0, Math.min(3600, Number(fields.durationSec) || 60)),
        claims: Array.isArray(fields.claims) ? fields.claims.slice(0, 50).map(String) : [],
        companionRef: String(fields.companionRef || '').trim().slice(0, 200),
        microQuiz: fields.microQuiz || null,
        isPublic: fields.isPublic !== false,
        updatedAt: serverTimestamp(),
    };
    if (!fields._isUpdate) payload.createdAt = serverTimestamp();
    await setDoc(doc(db, 'study_videos', id), payload, { merge: true });
    return { id, ...payload };
}

export async function deleteStudyVideo(videoId) {
    const { db, deleteDoc, doc } = await nap;
    await deleteDoc(doc(db, 'study_videos', videoId));
}

/** Dành cho Admin/NCKH: đọc toàn bộ tiến độ & sự kiện để tính KPI + xuất CSV SPSS/R */
export async function loadAllResearchData() {
    const { db, collection, getDocs } = await nap;
    const [progSnap, evtSnap] = await Promise.all([
        getDocs(collection(db, 'study_video_progress')),
        getDocs(collection(db, 'study_video_events')),
    ]);
    const progressRows = [];
    progSnap.forEach((d) => progressRows.push({ id: d.id, ...d.data() }));
    const eventRows = [];
    evtSnap.forEach((d) => eventRows.push({ id: d.id, ...d.data() }));
    return { progressRows, eventRows };
}
