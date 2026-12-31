/**
 * features/video-hoc/video-hoc.js
 * Trình điều khiển màn hình Lướt Video Học kiểu TikTok + bản đồ bài học.
 */
import { KHO_QUAI, QUAI, theGioiOf, duongDi } from './the-gioi.js';
import {
    COMPLETION_THRESHOLD,
    applyQuizAnswer,
    assignRctArm,
    buildSmartFeed,
    computeNextForgettingSchedule,
    countSolved,
    createWatchTracker,
    currentStreak,
    evaluateVideoExit,
    extendFeed,
    getQuestionBank,
    gopHoc,
    insertRequeueCard,
    isReviewDue,
    sortVideosCurriculum,
    starsOf,
    stickerIndex,
    tickStreak,
} from './video-feed-core.js';
import { BORED_AT, COOL_MS, bumpTaste, followedVideos, isFollowed, planFeed, readExit, toggleFollow } from './feed-rank.js';
import {
    docHoc,
    dongBoHoc,
    isVideoAdmin,
    loadFollows,
    loadStudyVideos,
    luuHoc,
    nhanCuaKhach,
    readCachedVideos,
    readFollows,
    loadUserProgress,
    logResearchEvent,
    saveFollows,
    saveStudyVideo,
    saveVideoProgress,
} from './video-store.js';
import { initSound, music, setSound, sfx, soundOn, syncMusic } from './am-thanh.js';
import { baoKhung, coGon, khoSong, layPhim, mangKhoe, phimTrongMay, resolveMediaUrl } from './phim-kho.js';
import { BAI_GOP, KHUNG, applyRoute } from './lo-trinh.js';

const SPEED_STEPS = [1, 1.25, 1.5, 2];
const HOLD_THRESHOLD_MS = 260;
const DOUBLE_TAP_MS = 240;
const SKIP_SEC = 5;
const SKIP_RUN_MS = 650; // đang nhảy đoạn: chạm thêm trong khoảng này là nhảy tiếp 5 giây nữa
const LOCK_2X_PX = 56;
const EDGE_PX = 24; // sát mép là cử chỉ lùi trang của điện thoại, không phải kéo để tua
const SEEK_WAIT_MS = 250; // cú tua trước còn chờ mạng quá chừng này thì bỏ nó, tua theo cú mới nhất
const DAILY_GOAL = 5;
const MODE_KEY = 'vh_mode_v1'; // 'hoc' = chỉ học bài: phim nối phim, không hỏi
const LIB_KEY = 'vh_lib_v1'; // năm và môn đang mở ở tab Theo bài
const COVER_DIR = '../../assets/bia-video/'; // sinh bởi scripts/lam-bia-video.mjs
const STICKER_DIR = '../../assets/ban-suu-tam/';
const STICKERS = [
    ['bach-cau-duoi-khuan', 'Bạch cầu đuổi khuẩn'],
    ['be-bo', 'Bé bò'],
    ['be-cuoi', 'Bé cười'],
    ['be-gai-nhay-mung', 'Bé gái nhảy mừng'],
    ['be-ngu', 'Bé ngủ'],
    ['be-trai-5-tuoi-khoe', 'Bé trai 5 tuổi'],
    ['cu-doc-sach', 'Cú đọc sách'],
    ['gan-tui-mat', 'Gan và túi mật'],
    ['gau-bac-si-vay', 'Gấu bác sĩ'],
    ['hong-cau-cho-oxy', 'Hồng cầu chở oxy'],
    ['meo-vay', 'Mèo vẫy tay'],
    ['nao-suy-nghi', 'Bộ não'],
    ['phoi-hit-tho', 'Phổi hít thở'],
    ['ruot-nhu-dong', 'Ruột'],
    ['than-khoe', 'Thận khỏe'],
    ['tho-nhay-mung', 'Thỏ nhảy mừng'],
    ['tim-khoe', 'Tim khỏe'],
    ['vi-khuan-xau', 'Vi khuẩn bị bắt'],
    ['virus-lo-lung', 'Virus bị bắt'],
];

function todayKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function loadRetentionState(raw) {
    const today = todayKey();
    const list = (x) => (Array.isArray(x) ? x : []);
    return {
        lastDate: today,
        lastStudy: raw?.lastStudy ?? raw?.lastDate ?? null,
        freezeAt: raw?.freezeAt || null,
        streakDays: Number(raw?.streakDays) || 0,
        todayDoneIds: raw?.lastDate === today ? list(raw.todayDoneIds) : [],
        xp: Number(raw?.xp) || 0,
        likedIds: list(raw?.likedIds),
        likeAt: raw?.likeAt || {},
    };
}

/** Cất trong máy ngay, vài giây sau gộp lên tài khoản: học ở máy nào cũng còn chuỗi ngày, XP, tim, rương */
function cat(phan, val) {
    luuHoc(phan, state.user?.uid, val);
    clearTimeout(state.dongBoTimer);
    if (state.user) state.dongBoTimer = setTimeout(dongBo, 5000);
}
async function dongBo() {
    const uid = state.user?.uid;
    clearTimeout(state.dongBoTimer);
    state.dongBoTimer = null;
    if (!uid) return;
    const may = () => ({ ret: state.retention, game: game(), taste: state.taste });
    const xa = await dongBoHoc(uid, may());
    if (!xa || state.user?.uid !== uid) return;
    const gop = gopHoc(may(), xa); // trong lúc chờ mạng có thể vừa học thêm
    state.retention = loadRetentionState(gop.ret);
    state.taste = gop.taste;
    for (const phan in gop) luuHoc(phan, uid, gop[phan]);
    state.slideRefs.forEach(paintLike);
    syncRetentionUI();
}
const saveRetentionState = (ret) => cat('ret', ret);

const state = {
    user: null,
    isAdmin: false,
    arm: 'intervention',
    videos: [],
    videosById: {},
    progressMap: {},
    feed: [],
    activeTab: 'feed',
    activeSlotIdx: -1,
    muted: false,
    autoplayMutedFallback: false,
    baseSpeed: 1,
    mode: localStorage.getItem(MODE_KEY) === 'hoc' ? 'hoc' : 'on',
    lessonFilter: null,
    lib: null, // { nam, mon } đang mở ở tab Theo bài
    libOpen: null, // mã bài đang mở trang riêng, 'due' = danh sách cần ôn hôm nay
    libQuery: '',
    follows: [], // đường dẫn đang theo dõi, xem feed-rank.js
    taste: { taste: {}, known: null },
    fresh: new Set(), // tập đăng sau lần ghé trước, chưa xem
    cooled: {}, // mã bài -> { until, chapter }: đang chán, tạm cất
    bored: {}, // mã bài -> số lần bỏ ngang kể từ lần cuối xem hết/thả tim/làm câu hỏi của bài đó
    feedDirty: false, // đổi mục theo dõi ở tab Theo bài: về Lướt học thì xếp lại luồng
    retention: loadRetentionState(null),
    sessionCombo: 0,
    run: 0, // số câu đúng liên tiếp
    quizzes: new Map(), // videoId -> { picked: { mã câu: đáp án đã chọn }, redo, gift }: lướt đi đâu quay lại vẫn còn
    quizRef: null, // tập đang mở bảng câu hỏi
    cheer: null, // vừa xong chặng hoặc đủ mục tiêu ngày: chờ hết phim mới ăn mừng
    touched: false, // đã đụng vào luồng: không dựng lại từ đầu khi mạng trả dữ liệu về
    trackers: new Map(), // slotKey -> WatchTracker
    slideRefs: new Map(), // slotKey -> { slide, video, ... }
    observer: null,
    toastTimer: null,
    keyHold: null, // đang đè phím →: { ref, timer, on }
};

const $ = (sel) => document.querySelector(sel);
const scroller = $('#vh-scroller');
const feedView = $('#view-feed');
const sheet = $('#vh-sheet');
const quizEl = $('#vh-quiz');
const quizList = $('.js-quiz-list');
/** Màn ngang đủ rộng: câu hỏi nằm cột bên phải, phim vẫn chạy bình thường */
const SIDE = matchMedia('(min-width: 700px) and (min-aspect-ratio: 1/1)');
/** Người dùng xin bớt chuyển động thì bỏ các đoạn nhún, nhảy viết bằng JS */
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const cardOpen = (ref) => !!ref && state.quizRef === ref;
const coveredByQuiz = (ref) => cardOpen(ref) && !SIDE.matches;
const toastEl = $('#vh-toast');
const syncLabel = $('#vh-sync-label');
const dueBadge = $('#vh-due-badge');
const addVideoBtn = $('#vh-btn-add-video');

/** Đang có câu hỏi không: nhóm chứng của nghiên cứu và chế độ "Chỉ học bài" thì không */
const quizOn = () => state.arm === 'intervention' && state.mode !== 'hoc';
/** Người tham gia nghiên cứu (link có ?arm=) phải giữ đúng nhánh: không nhận chế độ đã lưu, không có nút đổi */
const ARM_LOCKED = new URLSearchParams(location.search).has('arm');
if (ARM_LOCKED) state.mode = 'on';
/** "Chỉ học bài" đi đúng lộ trình từng tập, không chen thẻ ôn hay thẻ nhắc */
const feedArm = () => (quizOn() ? 'intervention' : 'control');
/** Phim được lên luồng: mục đang theo dõi. Người trong nghiên cứu luôn thấy đủ, đúng thứ tự gốc */
const pool = () => (ARM_LOCKED ? state.videos : followedVideos(state.videos, state.follows));
const isCool = (id) => (state.cooled[id]?.until || 0) > Date.now();
const plan = (feed, count) => planFeed({
    videos: pool(), progressMap: state.progressMap, feed, taste: state.taste.taste,
    cooled: state.cooled, fresh: state.fresh, quiet: !quizOn(), count,
});
function likeLesson(v, delta) {
    state.taste.taste[v.lessonId] = bumpTaste(state.taste.taste[v.lessonId], delta, Date.now());
    cat('taste', state.taste);
}

function esc(s) {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function fmtTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Ảnh bìa có tên bài; tập mới chưa vẽ bìa thì lùi về ảnh gốc của phim */
const coverUrl = (v) => `${COVER_DIR}${encodeURIComponent(v.id)}.webp`;
document.addEventListener('error', (e) => {
    const { fallback } = e.target.dataset || {};
    if (e.target.tagName !== 'IMG' || fallback === undefined) return;
    delete e.target.dataset.fallback;
    if (fallback) e.target.src = fallback;
    else e.target.remove();
}, true);

function showToast(msg, ms = 3000) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toastEl.classList.remove('is-show'), ms);
}

function updateSyncBadge(text) {
    syncLabel.textContent = text;
}

function updateDueBadge() {
    const now = Date.now();
    let count = 0;
    for (const v of pool()) {
        if (isReviewDue(state.progressMap[v.id], now)) count++; // chỉ đếm tập tới hẹn ôn, tập chưa xem không phải việc nợ
    }
    dueBadge.textContent = String(count);
    dueBadge.style.display = count > 0 ? 'inline-flex' : 'none';
}

function syncRetentionUI() {
    const r = state.retention;
    const doneToday = r.todayDoneIds.length;
    const elNum = $('#vh-streak-num');
    const elGoal = $('#vh-goal-pill');
    const streak = currentStreak(r, todayKey());
    if (elNum) elNum.textContent = String(streak);
    if (elGoal) elGoal.textContent = `${doneToday}/${DAILY_GOAL}`;
}

/** Chỉ gọi khi học thật: xem đủ một tập hoặc giải đúng một câu, nên chuỗi ngày cũng chỉ tính ở đây */
function awardXp(stageEl, amount, label, videoIdForGoal = null) {
    const today = todayKey();
    if (state.retention.lastDate !== today) Object.assign(state.retention, { lastDate: today, todayDoneIds: [] });
    const firstToday = state.retention.lastStudy !== today;
    state.retention = tickStreak(state.retention, today);
    if (firstToday && state.retention.streakDays > 1) showToast(`Chuỗi ${state.retention.streakDays} ngày học liên tiếp`, 2600);
    state.retention.xp += amount;
    if (videoIdForGoal && !state.retention.todayDoneIds.includes(videoIdForGoal)) {
        state.retention.todayDoneIds.push(videoIdForGoal);
    }
    saveRetentionState(state.retention);
    syncRetentionUI();
    if (stageEl) {
        const pop = document.createElement('div');
        pop.className = 'vh-xp-burst';
        pop.textContent = `+${amount} XP${label ? ` · ${label}` : ''}`;
        stageEl.appendChild(pop);
        setTimeout(() => pop.remove(), 1550);
    }
}

function spawnHeartPop(stageEl, clientX, clientY) {
    const rect = stageEl.getBoundingClientRect();
    const x = clientX ? clientX - rect.left : rect.width / 2;
    const y = clientY ? clientY - rect.top : rect.height / 2;
    const el = document.createElement('div');
    el.className = 'vh-heart-pop';
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.innerHTML = `<i class="fas fa-heart" aria-hidden="true"></i>${[0, 1, 2, 3, 4, 5].map((i) => `<b style="--a:${i * 60 - 20}deg"></b>`).join('')}`;
    stageEl.appendChild(el);
    setTimeout(() => el.remove(), 780);
}

function paintLike({ slide, slot }) {
    const btn = slide.querySelector('.js-like');
    if (!btn) return;
    const on = state.retention.likedIds.includes(slot.video.id);
    btn.classList.toggle('is-liked', on);
    btn.querySelector('.js-like-lbl').textContent = on ? 'Đã thấm' : 'Thấm';
}

function toggleLikeVideo(video, slideEl, forceOn = false, tapPos = null) {
    const stageEl = slideEl.querySelector('.vh-stage');
    const isLiked = state.retention.likedIds.includes(video.id);
    const nextLiked = forceOn ? true : !isLiked;
    if (nextLiked && !isLiked) {
        state.retention.likedIds.push(video.id);
        state.retention.likeAt[video.id] = Date.now();
        likeLesson(video, 1);
        state.retention.xp += 2;
        saveRetentionState(state.retention);
        syncRetentionUI();
    } else if (!nextLiked && isLiked) {
        state.retention.likedIds = state.retention.likedIds.filter((id) => id !== video.id);
        state.retention.likeAt[video.id] = -Date.now();
        saveRetentionState(state.retention);
    }
    if (nextLiked) sfx('tim');
    else sfx('dong');
    if (nextLiked && stageEl) {
        spawnHeartPop(stageEl, tapPos?.x, tapPos?.y);
        try { navigator.vibrate?.(10); } catch (_) {}
    }
    state.slideRefs.forEach((r) => {
        if (r.slot.video.id === video.id) {
            r.engaged = r.engaged || nextLiked;
            paintLike(r);
        }
    });
}

/* ==================== CHUYỂN TAB ==================== */
const libView = $('#view-library');
const tabsEl = $('.vh-tabs');
const EASE_OUT = 'cubic-bezier(0.2, 0.9, 0.3, 1)';
/** Lò xo kiểu iOS: vọt qua đích một chút rồi về. Máy cũ không có linear() thì dùng đường cong thường */
const SPRING = CSS.supports('transition-timing-function', 'linear(0, 1)') ? 'linear(0, 0.078, 0.249, 0.444, 0.624, 0.77, 0.879, 0.952, 0.997, 1.021, 1.03, 1.031, 1.027, 1.021, 1.015, 1.01, 1.006, 1.003, 1.001, 1, 0.999, 0.999, 0.999, 0.999, 0.999, 1, 1)' : EASE_OUT;

/** Vạch dưới chữ (màn phim) hay viên nền (bản đồ) trượt theo tab đang mở */
function moveThumb() {
    const on = tabsEl.querySelector('.is-active');
    tabsEl.style.setProperty('--x', `${on.offsetLeft}px`);
    tabsEl.style.setProperty('--w', `${on.offsetWidth}px`);
}
addEventListener('resize', moveThumb);
document.fonts?.ready.then(moveThumb);
moveThumb();

let viewMoves = [];
/** Đổi giữa hai màn. rect = ô vừa bấm: màn phim phóng to từ đúng ô đó như mở app; không có thì hai màn trượt ngang */
function moveViews(into, rect = null) {
    const out = into === feedView ? libView : feedView;
    const same = !into.classList.contains('hidden');
    viewMoves.forEach((a) => a.cancel());
    viewMoves = [];
    into.classList.remove('hidden');
    into.style.zIndex = out.style.zIndex = '';
    const tuck = () => out.classList.toggle('hidden', state.activeTab === (into === feedView ? 'feed' : 'library'));
    if (same || CALM.matches) return tuck();
    const go = (el, frames, duration, easing) => viewMoves.push(el.animate(frames, { duration, easing, fill: 'backwards' }));
    if (rect?.width) {
        const app = into === feedView ? into : out; // màn phim luôn là "app": mở thì nở ra, đóng thì thu về ô
        app.style.zIndex = 2;
        const k = rect.width / innerWidth;
        const small = { transform: `translate(${rect.left}px, ${rect.top}px) scale(${k})`, clipPath: `inset(0 0 ${Math.max(0, innerHeight - rect.height / k)}px round ${18 / k}px)`, opacity: 0.4 };
        const full = { transform: 'none', clipPath: 'inset(0 0 0px round 0px)', opacity: 1 };
        app.style.transformOrigin = '0 0';
        go(app, app === into ? [small, { opacity: 1, offset: 0.25 }, full] : [full, { opacity: 1, offset: 0.7 }, { ...small, opacity: 0 }], app === into ? 460 : 340, EASE_OUT);
        const back = [{ transform: 'none' }, { transform: 'scale(1.12)' }];
        go(app === into ? out : into, app === into ? back : back.reverse(), 440, EASE_OUT);
    } else {
        const dir = into === libView ? 1 : -1; // bản đồ nằm bên phải: màn trên trượt hết bề ngang, màn dưới chỉ nhích và tối đi
        libView.style.zIndex = 2;
        go(libView, dir > 0 ? [{ transform: 'translateX(100%)' }, { transform: 'none' }] : [{ transform: 'none' }, { transform: 'translateX(100%)' }], dir > 0 ? 560 : 420, dir > 0 ? SPRING : EASE_OUT);
        const rest = [{ transform: 'none', filter: 'brightness(1)' }, { transform: 'translateX(-28%)', filter: 'brightness(0.45)' }];
        go(feedView, dir > 0 ? rest : rest.reverse(), 420, EASE_OUT);
    }
    tabsEl.animate([{ scale: '1' }, { scale: '1.3 0.86' }, { scale: '1' }], { duration: 420, easing: 'ease-out', pseudoElement: '::before' });
    const mine = viewMoves;
    Promise.all(mine.map((a) => a.finished)).then(() => { if (viewMoves === mine) tuck(); }, () => {});
}

function switchTab(tab, rect = null) {
    if (tab !== state.activeTab) toastEl.classList.remove('is-show'); // lời nhắc của tab cũ
    state.activeTab = tab;
    if (tab === 'feed') music(null);
    document.querySelectorAll('.vh-tab').forEach((btn) => {
        const on = btn.dataset.tab === tab;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.body.classList.toggle('on-map', tab === 'library');
    moveThumb();

    paintMusicBtn();
    if (tab !== 'feed') {
        pauseActiveVideo();
        libView.classList.remove('hidden'); // hiện trước khi dựng: bản đồ đo bề ngang để đặt trạm
        const fromFeed = !feedView.classList.contains('hidden');
        renderLibrary();
        if (typeof rect === 'function') rect = rect(); // trạm chỉ có chỗ đứng sau khi dựng xong bản đồ
        if (fromFeed) libView.classList.add('hidden');
        moveViews(libView, rect);
        if (!rect) enterMap('vh-enter');
    } else if (state.feedDirty) {
        moveViews(feedView, rect);
        renderFeed();
    } else {
        moveViews(feedView, rect);
        const cur = scroller.children[state.activeSlotIdx];
        if (cur && Math.abs(scroller.scrollTop - cur.offsetTop) > 2) scroller.scrollTo({ top: cur.offsetTop, behavior: 'instant' });
        resumeActiveVideo();
    }
}

document.querySelectorAll('.vh-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

/* ==================== DỰNG 1 SLIDE VIDEO TIKTOK ==================== */
function createSlideElement(slot, idx) {
    const v = slot.video;
    const prog = state.progressMap[v.id] || null;
    const isDone = !!(prog && prog.completed);
    const slide = document.createElement('article');
    slide.className = 'vh-slide';
    slide.dataset.slotKey = slot.slotKey;
    slide.dataset.idx = String(idx);

    const [tagCls, tagText] =
        slot.slotType === 'requeue' ? ['is-requeue', slot.badgeText]
            : slot.slotType === 'review' ? ['is-review', slot.badgeText]
                : slot.switched ? ['is-switch', slot.switched]
                    : state.fresh.has(v.id) && !isDone ? ['is-new', 'Mới đăng']
                        : isDone ? ['is-done', doneLabel(v, prog)] : ['', ''];
    const part = v.chapter ? `${v.chapter}${v.chapterSize > 1 ? ` ${v.chapterPos}/${v.chapterSize}` : ''}` : `Tập ${v.episodeOrder || 1}`;

    const isLiked = state.retention.likedIds.includes(v.id);
    const canQuiz = state.arm === 'intervention';

    // Video và ảnh bìa CHƯA gắn src ở đây: loadAround() và taiTruoc() lo
    slide.innerHTML = `
      <div class="vh-stage">
        <video class="vh-video" playsinline webkit-playsinline preload="none" controlslist="nodownload noremoteplayback" disablepictureinpicture disableremoteplayback></video>
        <div class="vh-speed-pill"><i class="fas fa-forward" aria-hidden="true"></i> 2× <small>Vuốt xuống để khóa</small></div>
        <div class="vh-skip-pop" aria-hidden="true"></div>
        <div class="vh-scrub-time" aria-hidden="true"></div>
        <div class="vh-pause-icon"><i class="fas fa-play" aria-hidden="true"></i></div>
        <button type="button" class="vh-skip-btn" data-skip="-1" aria-label="Lùi 5 giây"><i class="fas fa-rotate-left" aria-hidden="true"></i><b>5</b></button>
        <button type="button" class="vh-skip-btn is-right" data-skip="1" aria-label="Tới 5 giây"><i class="fas fa-rotate-right" aria-hidden="true"></i><b>5</b></button>
        <button type="button" class="vh-unmute-banner hidden"><i class="fas fa-volume-high" aria-hidden="true"></i> Chạm để bật tiếng</button>
      </div>

      <div class="vh-rail">
        <div class="vh-rail-ava">
          <button type="button" class="js-lesson" aria-label="Mở bản đồ bài ${esc(v.lessonTitle || '')}"><img src="${STICKER_DIR}${artOf(v.trai)[1]}.webp" alt=""></button>
          ${followBtn(lessonPath(v))}
        </div>
        <button type="button" class="vh-act js-like ${isLiked ? 'is-liked' : ''}" aria-label="Đã thấm">
          <i class="fas fa-heart" aria-hidden="true"></i><span class="js-like-lbl">${isLiked ? 'Đã thấm' : 'Thấm'}</span>
        </button>
        ${canQuiz ? '<button type="button" class="vh-act js-srs"><i class="fas fa-comment-dots" aria-hidden="true"></i><span></span></button>' : ''}
        <button type="button" class="vh-act js-sheet" aria-label="Tốc độ, tiếng và danh sách tập">
          <i class="fas fa-ellipsis" aria-hidden="true"></i><span>Thêm</span>
        </button>
        <button type="button" class="vh-act is-rate js-rate hidden" aria-label="Về tốc độ 1×"></button>
      </div>

      <div class="vh-bottom-dock">
        <button type="button" class="vh-dock-meta js-sheet" aria-label="Mở danh sách tập: ${esc(v.title)}">
          <span class="vh-dock-kicker"><b>${esc(part)}</b>${tagText ? `<span class="vh-tag ${tagCls}">${esc(tagText)}</span>` : ''}<span class="vh-dock-part">${esc(v.lessonTitle || v.subject)}</span><span class="js-time-label">${fmtTime(v.durationSec)}</span></span>
          <span class="vh-vid-title">${esc(v.title)}</span>
        </button>
        <div class="vh-progress-wrap js-scrub" title="Kéo để tua. Chỉ giây xem thật mới tính vào mốc 90%">
          <div class="vh-progress-track">
            <div class="vh-progress-clip">
              <div class="vh-progress-watched js-watched-bar"></div>
              <div class="vh-progress-play js-play-bar"></div>
            </div>
            <div class="vh-mark-90 js-mark-90" title="Mốc hoàn thành 90%"></div>
            <div class="vh-progress-thumb js-thumb"></div>
          </div>
        </div>
      </div>
    `;

    const videoEl = slide.querySelector('video');
    const tracker = createWatchTracker(v.durationSec || 0);
    if (prog && !prog.completed) {
        if (prog.seenSegs) tracker.restoreSegments(prog.seenSegs);
        else tracker.seedFromRatio(prog.maxWatchedRatio);
    }
    state.trackers.set(slot.slotKey, tracker);

    const ref = {
        slot,
        slide,
        video: videoEl,
        tracker,
        completedFired: false, // lượt xem này đã đủ 90% và đã ghi nhận
        fillTo: null, // đang xem bù một đoạn bị tua qua, tới giây này thì nhảy đoạn kế
        savedSec: 0,
        startRatio: 0, // lúc lướt tới đã xem sẵn bao nhiêu
        engaged: false, // lần ghé này có xem hết, thả tim hoặc làm câu hỏi
        want: null, // giây đang muốn tua tới; null = không tua
        sent: null, // giây của lệnh tua đã gửi cho trình duyệt
        sentAt: 0,
        seekTimer: null,
        scrubbing: false,
        skipRun: null, // { side, sum, until }: chuỗi nhảy 5 giây liên tiếp
        retries: 0,
        shownSec: 0,
        seenKey: '',
        track: slide.querySelector('.vh-progress-track'),
        thumb: slide.querySelector('.js-thumb'),
        scrubTime: slide.querySelector('.vh-scrub-time'),
        skipPop: slide.querySelector('.vh-skip-pop'),
        rateChip: slide.querySelector('.js-rate'),
        watchedBar: slide.querySelector('.js-watched-bar'),
        playBar: slide.querySelector('.js-play-bar'),
        mark90: slide.querySelector('.js-mark-90'),
        quizBtn: slide.querySelector('.js-srs'),
        timeLabel: slide.querySelector('.js-time-label'),
        unmuteBanner: slide.querySelector('.vh-unmute-banner'),
    };
    state.slideRefs.set(slot.slotKey, ref);
    paintQuizBtn(ref);
    applySpeed(ref);

    videoEl.addEventListener('loadedmetadata', () => {
        clearTimeout(ref.seekTimer);
        ref.want = ref.sent = null;
        if (videoEl.duration && Number.isFinite(videoEl.duration)) {
            tracker.setDuration(videoEl.duration);
            paintSeen(ref);
            // Xem dở thì mở lại đúng chỗ (-2s): thẻ nhắc xem nốt, tập vừa thoát giữa chừng, hoặc phim bị gỡ khi lướt xa
            const last = state.progressMap[v.id];
            if (ref.reloadAt) {
                videoEl.currentTime = ref.reloadAt;
                ref.reloadAt = 0;
            } else if (last && !last.completed && last.lastPositionSec > 3 && last.lastPositionSec < videoEl.duration - 4) {
                videoEl.currentTime = last.lastPositionSec - 2;
            }
        }
    });

    videoEl.addEventListener('timeupdate', () => {
        const cur = videoEl.currentTime || 0;
        if (!videoEl.paused && !videoEl.seeking && !ref.scrubbing) {
            // Đã xem hết mà phát lại từ đầu: đó là một lượt xem mới. Tua lui giữa chừng thì vẫn là lượt cũ.
            if (cur < 1.5 && tracker.hasCompleted()) startNewViewing(ref);
            tracker.onTimeUpdate(cur, videoEl.playbackRate || 1, performance.now());
        }
        settleSeek(ref); // trình duyệt nào lỡ không báo 'seeked' thì thanh thời gian cũng không kẹt
        if (ref.want === null) paintTime(ref, cur, !videoEl.paused);
        paintSeen(ref);
        taiTruoc();

        if (tracker.hasCompleted() && !ref.completedFired) {
            ref.completedFired = true;
            onVideoReached90(ref);
        }
        if (ref.fillTo !== null && !videoEl.paused && !videoEl.seeking && cur >= ref.fillTo) fillNextGap(ref);
    });
    // Bản gọn thu đúng lưới điểm ảnh 540p của hình pixel: phóng to thì giữ ô vuông cho sắc cạnh, đừng làm mịn. Khung nhỏ hơn phim thì để máy tự thu
    videoEl.addEventListener('loadedmetadata', () => slide.classList.toggle('is-pixel', videoEl.videoWidth === 540 && videoEl.clientWidth * devicePixelRatio > 760));
    // Mọi cú tua (kéo thanh, phím, nút của trình duyệt) đều đi qua đây: cắt mốc để không cộng đoạn bị nhảy qua
    videoEl.addEventListener('seeking', () => tracker.resetCursor());
    // Tua xong mới gửi lệnh tua kế: kéo nhanh cỡ nào cũng chỉ có một lệnh đang chạy, hình theo kịp ngón tay
    videoEl.addEventListener('seeked', () => settleSeek(ref));

    const busy = (on) => slide.classList.toggle('is-buffering', on);
    ['waiting', 'seeking'].forEach((n) => videoEl.addEventListener(n, () => busy(true)));
    ['canplay', 'playing', 'emptied', 'error'].forEach((n) => videoEl.addEventListener(n, () => busy(false)));
    videoEl.addEventListener('seeked', () => { if (videoEl.readyState >= 3) busy(false); });
    videoEl.addEventListener('playing', () => {
        ref.retries = 0;
        khoSong(videoEl.src);
    });
    const fail = () => {
        clearTimeout(ref.hung);
        if (!videoEl.hasAttribute('src')) return;
        if (ref.net) return doiGon(ref);
        if (ref.retries < 3) {
            ref.retries += 1;
            setTimeout(() => reloadVideo(ref), 900 * ref.retries);
        } else if (isActive(ref)) {
            slide.classList.add('is-paused');
            showToast('Mạng yếu, chạm vào phim để tải lại', 4000);
        }
    };
    videoEl.addEventListener('error', fail);
    // Kho treo: không báo lỗi mà cũng không gửi gì. Chờ 7 giây (đang xem dở thì 10 giây) rồi đổi kho
    const watchHung = (ms, stuck) => {
        clearTimeout(ref.hung);
        const src = videoEl.src;
        const t = videoEl.currentTime;
        ref.hung = setTimeout(() => {
            if (videoEl.src !== src || !navigator.onLine || !stuck(t)) return;
            ref.retries = Math.max(ref.retries, 1); // tải lại cùng kho vô ích: sang kho kia luôn
            fail();
        }, ms);
    };
    // Mạng khỏe thì xem bản nét. Mở chậm quá 1,5 giây hoặc đang xem mà khựng quá nửa giây thì sang bản gọn, đúng giây đó
    ref.canhNet = (ms) => {
        clearTimeout(ref.canh);
        if (ref.net) ref.canh = setTimeout(() => { if (ref.net && isActive(ref) && videoEl.readyState < 3) doiGon(ref); }, ms);
    };
    videoEl.addEventListener('waiting', () => ref.canhNet(500));
    videoEl.addEventListener('loadstart', () => ref.canhNet(1500));
    videoEl.addEventListener('loadstart', () => watchHung(7000, () => videoEl.readyState === 0));
    videoEl.addEventListener('waiting', () => watchHung(10000, (t) => videoEl.readyState < 3 && videoEl.currentTime === t));
    ['loadedmetadata', 'canplay', 'emptied'].forEach((n) => videoEl.addEventListener(n, () => clearTimeout(ref.hung)));

    // Hết phim mới mở thẻ chốt bài (không che đoạn cuối); nhóm chứng thì phát lại như cũ
    videoEl.addEventListener('ended', () => {
        if (state.cheer) return showCheer(() => videoEl.dispatchEvent(new Event('ended')));
        if (cardOpen(ref)) return; // đang trả lời dở thì để yên
        if (quizOn()) {
            openEndCard(ref);
        } else if (state.arm === 'intervention') {
            goNext(slide); // chỉ học bài: hết tập này tự sang tập kế
        } else {
            tracker.resetCursor();
            videoEl.currentTime = 0;
            videoEl.play().catch(() => {});
        }
    });

    // Kéo thanh tiến trình (không cộng gian lận vào watchedBuckets nhờ createWatchTracker!)
    const scrub = slide.querySelector('.js-scrub');
    const scrubAt = (e) => {
        const rect = scrub.getBoundingClientRect();
        seekTo(ref, ((e.clientX - rect.left) / rect.width) * (videoEl.duration || 0));
    };
    scrub.addEventListener('pointerdown', (e) => {
        if (!e.isPrimary || e.button || !videoEl.duration) return;
        scrub.setPointerCapture(e.pointerId);
        beginScrub(ref);
        scrubAt(e);
    });
    scrub.addEventListener('pointermove', (e) => {
        if (scrub.hasPointerCapture(e.pointerId)) scrubAt(e);
    });
    scrub.addEventListener('lostpointercapture', () => endScrub(ref));

    // Cử chỉ: chạm = dừng/phát · chạm đúp giữa = thả tim · chạm đúp hai bên = nhảy 5 giây (chạm thêm thì nhảy thêm)
    //         nhấn giữ = 2×, đang giữ mà vuốt xuống thì khóa 2× · kéo ngang = tua
    const stage = slide.querySelector('.vh-stage');
    let ptr = null; // { x, y, t, mode: '' | 'hold' | 'scrub' | 'done', from, edge }
    let holdTimer = null;
    let tapTimer = null;
    let lastTapAt = 0;
    let holdStartAt = 0;

    const endHold = () => {
        ref.hold2x(false);
        recordHold2x(v, Math.max(0, Date.now() - holdStartAt), tracker.getRatio(), videoEl.currentTime, slot);
    };
    ref.hold2x = (on) => {
        slide.classList.toggle('is-holding-2x', on);
        videoEl.playbackRate = on ? 2 : state.baseSpeed;
        if (on) {
            slide.classList.remove('is-paused');
            if (videoEl.paused) videoEl.play().catch(() => {});
        }
    };

    stage.addEventListener('pointerdown', (e) => {
        if (!e.isPrimary || e.button || e.target.closest('button, a')) return;
        stage.setPointerCapture(e.pointerId); // chuột rời khung vẫn nhận được lúc thả, không kẹt 2×
        ptr = { x: e.clientX, y: e.clientY, t: Date.now(), mode: '', from: 0, edge: e.pointerType === 'touch' && Math.min(e.clientX, innerWidth - e.clientX) < EDGE_PX };
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
            if (!ptr || coveredByQuiz(ref)) return;
            clearTimeout(tapTimer);
            ptr.mode = 'hold';
            holdStartAt = Date.now();
            ref.hold2x(true);
            try { navigator.vibrate?.(12); } catch (_) {}
        }, HOLD_THRESHOLD_MS);
    });

    stage.addEventListener('pointermove', (e) => {
        if (!ptr) return;
        const dx = e.clientX - ptr.x;
        const dy = e.clientY - ptr.y;
        if (ptr.mode === 'scrub') {
            seekTo(ref, ptr.from + (dx / stage.clientWidth) * videoEl.duration);
        } else if (ptr.mode === 'hold') {
            if (dy < LOCK_2X_PX) return;
            ptr.mode = 'done';
            setSpeed(2);
            endHold();
            try { navigator.vibrate?.([10, 30, 10]); } catch (_) {}
        } else if (!ptr.mode && Math.hypot(dx, dy) > 12) {
            clearTimeout(holdTimer);
            if (ptr.edge || Math.abs(dx) < Math.abs(dy) * 1.3 || !videoEl.duration || coveredByQuiz(ref)) {
                ptr = null; // vuốt dọc: để trình duyệt cuộn sang phim khác
                return;
            }
            clearTimeout(tapTimer);
            Object.assign(ptr, { mode: 'scrub', x: e.clientX, from: ref.want ?? videoEl.currentTime });
            beginScrub(ref);
        }
    });
    // Đang giữ 2× hoặc đang tua mà ngón tay lệch dọc thì luồng không được trôi sang phim khác
    stage.addEventListener('touchmove', (e) => {
        if (ptr?.mode && e.cancelable) e.preventDefault();
    }, { passive: false });
    stage.addEventListener('contextmenu', (e) => e.preventDefault()); // Android nhấn giữ sẽ bật menu tải phim

    const release = () => {
        clearTimeout(holdTimer);
        const p = ptr;
        ptr = null;
        if (p?.mode === 'hold') endHold();
        if (p?.mode === 'scrub') endScrub(ref);
        return p;
    };
    stage.addEventListener('pointercancel', () => {
        clearTimeout(tapTimer);
        lastTapAt = 0;
        release();
    });
    stage.addEventListener('pointerup', (e) => {
        const p = release();
        const now = Date.now();
        if (!p || p.mode || now - p.t >= HOLD_THRESHOLD_MS) return;
        const box = stage.getBoundingClientRect();
        const at = (e.clientX - box.left) / box.width;
        const side = at < 1 / 3 ? -1 : at > 2 / 3 ? 1 : 0;
        if (side && !coveredByQuiz(ref) && ref.skipRun?.side === side && now < ref.skipRun.until) return skipBy(ref, side * SKIP_SEC);
        if (now - lastTapAt < DOUBLE_TAP_MS && !coveredByQuiz(ref)) {
            clearTimeout(tapTimer);
            lastTapAt = 0;
            if (side) skipBy(ref, side * SKIP_SEC);
            else toggleLikeVideo(v, slide, true, { x: e.clientX, y: e.clientY });
            return;
        }
        lastTapAt = now;
        clearTimeout(tapTimer);
        tapTimer = setTimeout(() => {
            lastTapAt = 0;
            if (coveredByQuiz(ref)) closeQuiz();
            else togglePlay(ref);
        }, DOUBLE_TAP_MS);
    });
    ref.rateChip.addEventListener('click', () => setSpeed(1));
    slide.querySelectorAll('.vh-skip-btn').forEach((b) => b.addEventListener('click', () => skipBy(ref, b.dataset.skip * SKIP_SEC)));

    slide.querySelector('.js-lesson').addEventListener('click', () => {
        switchTab('library');
        openLesson(v.lessonId);
    });
    slide.querySelectorAll('.js-sheet').forEach((b) => b.addEventListener('click', () => openSheet(ref)));

    // Nút thả tim "Thấm" trong dock
    slide.querySelector('.js-like')?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleLikeVideo(v, slide, false);
    });

    // Nút bật tiếng 1 chạm khi trình duyệt tự mute autoplay
    ref.unmuteBanner.addEventListener('click', (e) => {
        e.stopPropagation();
        setMuted(false);
        videoEl.play().catch(() => {});
    });

    ref.quizBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (cardOpen(ref)) return closeQuiz();
        videoEl.pause();
        if (SIDE.matches) slide.classList.add('is-paused');
        openEndCard(ref);
    });

    return slide;
}

const refAt = (i) => state.slideRefs.get(state.feed[i]?.slotKey);

/** net = đang gắn bản nét của phim có cả hai bản */
function ganPhim(ref, src, preload = 'auto', net = false) {
    ref.net = net;
    ref.video.preload = preload;
    ref.video.src = src;
}
const link = (ref, net) => resolveMediaUrl(ref.slot.video.videoUrl, 0, net);
const haiBan = (ref) => coGon(ref.slot.video.videoUrl);

function goPhim(ref) {
    ref.net = false;
    ref.video.removeAttribute('src');
    ref.video.load();
}

/** Bản nét không kịp mạng: sang bản gọn ngay chỗ đang xem, giữ hình cũ trên màn hình cho tới khi bản gọn ra hình */
function doiGon(ref) {
    const { video, slide } = ref;
    if (!video.seeking) baoKhung();
    for (const r of state.slideRefs.values()) if (r !== ref && r.net && !isActive(r)) (r.blobUrl ? ganPhim(r, r.blobUrl) : goPhim(r)); // thôi tải bản nét của tập kề, nhường mạng
    if (video.readyState >= 2 && video.currentTime > 0) {
        const hinh = Object.assign(document.createElement('canvas'), { className: 'vh-hinh', width: video.videoWidth, height: video.videoHeight });
        hinh.getContext('2d').drawImage(video, 0, 0);
        video.after(hinh);
        const bo = () => hinh.remove();
        video.addEventListener('playing', bo, { once: true });
        setTimeout(bo, 5000);
    }
    ref.reloadAt = ref.want ?? video.currentTime;
    ganPhim(ref, ref.blobUrl || link(ref));
    if (canPlay(ref) && !slide.classList.contains('is-paused')) video.play().catch(() => {});
}

/** Chỉ tập đang xem và hai tập kề giữ bộ giải mã: mở trang nhẹ, điện thoại không cạn bộ nhớ */
function loadAround(idx) {
    if (dangTai && !SAP_TOI.some((n) => n && refAt(idx + n) === dangTai.ref)) dangTai.ctl.abort(); // đã lướt tới, lướt qua hoặc luồng xếp lại: nhường mạng
    state.feed.forEach((slot, i) => {
        const ref = state.slideRefs.get(slot.slotKey);
        if (!ref) return;
        const gap = Math.abs(i - idx);
        const has = ref.video.hasAttribute('src');
        if (gap <= 2 && !ref.video.poster) {
            ref.slide.style.setProperty('--bia', `url(${coverUrl(slot.video)})`);
            ref.video.poster = coverUrl(slot.video); // đang vuốt là thấy bìa có tên bài (~25KB), tới nơi thì phim chạy
        }
        if (gap === 1 && !has && !haiBan(ref)) ganPhim(ref, link(ref), i > idx ? 'auto' : 'metadata'); // có hai bản thì taiTruoc() lo
        else if (gap > 2 && has) goPhim(ref);
        if (gap > 3) dropWhole(ref);
    });
}

/**
 * Gắn phim cho tập vừa lướt tới, hoặc chuẩn bị tập kế (sapToi). Mạng khỏe thì tập kế lấy bản nét.
 * Lướt tới mà bản nét chưa kịp thì phát bản gọn trong máy, chưa có thì tải dần bản gọn: ra hình nhanh nhất
 */
async function ganNgay(ref, sapToi = false) {
    if (ref.net && !sapToi && ref.video.readyState < 3) return ref.blobUrl ? ganPhim(ref, ref.blobUrl) : ref.canhNet(400);
    if (ref.video.hasAttribute('src')) return;
    const net = haiBan(ref) && mangKhoe() && (sapToi || !state.touched); // chưa lướt lần nào = phim đầu tiên
    if (!ref.blobUrl && !net && haiBan(ref)) {
        const blob = await phimTrongMay(link(ref));
        if (blob && !ref.blobUrl) ref.blobUrl = URL.createObjectURL(blob);
    }
    if (ref.video.hasAttribute('src')) return;
    ganPhim(ref, (!net && ref.blobUrl) || link(ref, net), 'auto', net);
}

const SAP_TOI = [1, 0, 2, 3, -1]; // thứ tự tải bản gọn, tính từ tập đang xem; 0 = đang xem bản nét thì để dành bản gọn phòng khi khựng
let dangTai = null; // { ref, ctl }: mỗi lúc chỉ tải một phim, không giành mạng của nhau

/** Tập đang xem đã dư dữ liệu thì chuẩn bị tập kế; tập kế cũng dư thì tải trọn bản gọn các tập quanh đó để dành */
async function taiTruoc() {
    const net = navigator.connection;
    const cur = refAt(state.activeSlotIdx);
    if (!cur || !duDung(cur) || net?.saveData || /2g/.test(net?.effectiveType || '')) return;
    const ke = refAt(state.activeSlotIdx + 1);
    if (ke && haiBan(ke) && !ke.video.hasAttribute('src') && dangTai?.ref !== ke) return ganNgay(ke, true);
    if (dangTai || (ke && haiBan(ke) && !duDung(ke))) return;
    const ref = SAP_TOI.map((n) => refAt(state.activeSlotIdx + n))
        .find((x) => x && !x.blobUrl && !x.hut && (x.net || !x.video.hasAttribute('src')) && haiBan(x));
    if (!ref) return;
    const ctl = new AbortController();
    dangTai = { ref, ctl };
    try {
        const blob = await layPhim(link(ref), ctl.signal);
        if (!ref.blobUrl && ref.slide.isConnected && !ctl.signal.aborted) ref.blobUrl = URL.createObjectURL(blob);
    } catch (_) {
        ref.hut = !ctl.signal.aborted; // kho lỗi: đừng thử hoài, lướt tới thì xem kiểu tải dần
    }
    dangTai = null;
    taiTruoc();
}

/** Tập này đang chạy từ trong máy, hoặc đã tải dư 4 giây, hoặc tải tới hết phim */
function duDung({ blobUrl, video: { src, buffered, currentTime: cur, duration } }) {
    if (blobUrl && src === blobUrl) return true;
    for (let i = 0; i < buffered.length; i++) {
        if (buffered.start(i) <= cur + 0.1 && buffered.end(i) >= Math.min(cur + 4, duration - 0.5)) return true;
    }
    return false;
}

function dropWhole(ref) {
    if (ref.blobUrl) URL.revokeObjectURL(ref.blobUrl);
    ref.blobUrl = null;
}

const isActive = (ref) => state.feed[state.activeSlotIdx] === ref.slot;
const canPlay = (ref) => isActive(ref) && state.activeTab === 'feed' && !document.hidden && !coveredByQuiz(ref);
const idle = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 600 }) : (fn) => setTimeout(fn, 200);

/** Rớt mạng giữa chừng: tải lại và đứng đúng chỗ đang xem */
function reloadVideo(ref) {
    if (!ref.video.hasAttribute('src')) return;
    ref.reloadAt = ref.shownSec;
    if (ref.retries > 1) {
        dropWhole(ref);
        ref.video.src = resolveMediaUrl(ref.slot.video.videoUrl, ref.retries);
    }
    ref.video.load();
    if (canPlay(ref) && !ref.slide.classList.contains('is-paused')) ref.video.play().catch(() => {});
}

/* ==================== TUA: thanh tiến trình, kéo ngang, nhảy 5 giây ==================== */
/** glide = trượt mượt giữa hai nhịp timeupdate (CSS transform, không tốn JS); tua thì nhảy ngay */
function paintTime(ref, sec, glide = false) {
    const dur = ref.video.duration || ref.slot.video.durationSec || 1;
    const x = Math.min(100, (sec / dur) * 100);
    const step = sec - ref.shownSec;
    ref.shownSec = sec;
    ref.track.classList.toggle('is-glide', glide && step >= 0 && step < 1);
    ref.playBar.style.transform = `translateX(${x - 100}%)`;
    ref.thumb.style.transform = `translateX(${x}%)`;
    const label = `${fmtTime(sec)} / ${fmtTime(dur)}`;
    if (ref.timeLabel.textContent !== label) ref.timeLabel.textContent = ref.scrubTime.textContent = label;
}

function seekTo(ref, sec) {
    const dur = ref.video.duration;
    if (!(dur > 0)) return void (ref.video.currentTime = Math.max(0, sec));
    ref.want = Math.max(0, Math.min(dur - 0.1, sec));
    paintTime(ref, ref.want);
    const wait = ref.video.seeking ? ref.sentAt + SEEK_WAIT_MS - performance.now() : 0;
    clearTimeout(ref.seekTimer);
    if (wait <= 0) sendSeek(ref);
    else ref.seekTimer = setTimeout(() => { if (ref.want !== null && ref.want !== ref.sent) sendSeek(ref); }, wait);
}

function sendSeek(ref) {
    ref.sentAt = performance.now();
    ref.video.currentTime = ref.sent = ref.want;
}

function settleSeek(ref) {
    if (ref.want === null || ref.video.seeking) return;
    if (ref.want !== ref.sent) sendSeek(ref);
    else if (!ref.scrubbing) ref.want = ref.sent = null;
}

function beginScrub(ref) {
    ref.scrubbing = true;
    ref.fillTo = null;
    ref.resumeAfter = ref.video.ended || !ref.slide.classList.contains('is-paused');
    ref.slide.classList.add('is-scrubbing');
    ref.video.pause();
}

function endScrub(ref) {
    if (!ref.scrubbing) return;
    ref.scrubbing = false;
    ref.slide.classList.remove('is-scrubbing');
    settleSeek(ref);
    if (!ref.resumeAfter) return;
    ref.slide.classList.remove('is-paused');
    if (canPlay(ref)) ref.video.play().catch(() => {});
}

function skipBy(ref, sec) {
    if (!ref.video.duration) return;
    const now = Date.now();
    const side = Math.sign(sec);
    const run = ref.skipRun?.side === side && now < ref.skipRun.until ? ref.skipRun.sum : 0;
    ref.skipRun = { side, sum: run + Math.abs(sec), until: now + SKIP_RUN_MS };
    if (side > 0) ref.fillTo = null;
    seekTo(ref, (ref.want ?? ref.video.currentTime) + sec);
    try { navigator.vibrate?.(8); } catch (_) {}
    ref.skipPop.textContent = `${side > 0 ? '+' : '−'}${ref.skipRun.sum} giây`;
    ref.skipPop.classList.toggle('is-right', side > 0);
    ref.skipPop.getAnimations().forEach((a) => a.cancel());
    ref.skipPop.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], SKIP_RUN_MS + 100);
}

/* ==================== CHẾ ĐỘ: CHỈ HỌC BÀI / HỌC + CÂU HỎI ==================== */
function setMode(mode) {
    if (state.mode === mode || !canSwitchMode()) return;
    state.mode = mode;
    try { localStorage.setItem(MODE_KEY, mode); } catch (_) {}
    state.taste.mode = [mode, Date.now()];
    cat('taste', state.taste);
    const cur = state.feed[state.activeSlotIdx]?.video.id || null;
    renderFeed({ lessonFilter: state.lessonFilter, startVideoId: cur });
    if (state.activeTab === 'feed') showToast(mode === 'hoc' ? 'Chỉ học bài: hết tập này tự sang tập kế' : 'Đã bật câu hỏi cuối mỗi tập', 2600);
    else { pauseActiveVideo(); renderLibrary(); }
}

const canSwitchMode = () => state.arm === 'intervention' && !ARM_LOCKED;

const modeSwitch = () => (canSwitchMode() ? `<div class="vh-seg vh-mode-seg" role="group" aria-label="Chế độ học">
    <button type="button" data-mode="hoc" class="${state.mode === 'hoc' ? 'is-on' : ''}">Chỉ học bài</button>
    <button type="button" data-mode="on" class="${state.mode === 'hoc' ? '' : 'is-on'}">Học + câu hỏi</button>
  </div>` : '');

document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-mode]');
    if (b) setMode(b.dataset.mode);
});

/* ==================== TỐC ĐỘ ==================== */
function applySpeed(ref) {
    // defaultPlaybackRate: nạp phim mới (đổi src, load) trình duyệt tự đưa tốc độ về số này
    ref.video.defaultPlaybackRate = ref.video.playbackRate = state.baseSpeed;
    ref.rateChip.innerHTML = `<b>${state.baseSpeed}×</b><span>Về 1×</span>`;
    ref.rateChip.classList.toggle('hidden', state.baseSpeed === 1);
}

function setSpeed(x) {
    state.baseSpeed = x;
    state.slideRefs.forEach(applySpeed);
}

/** iPhone chỉ cho phát có tiếng với thẻ video từng được "chạm": gọi load() ngay trong cú chạm để mở khóa sẵn các tập sau */
scroller.addEventListener('click', () => {
    state.slideRefs.forEach((ref) => {
        if (ref.unlocked) return;
        ref.unlocked = true;
        if (Number(ref.slide.dataset.idx) !== state.activeSlotIdx) ref.video.load();
    });
}, true);

/** Giây đã xem của lượt này: tô đúng từng đoạn nên nhìn thanh là thấy chỗ nào bị tua qua */
function paintSeen(ref) {
    const dur = Math.max(1, ref.video.duration || ref.slot.video.durationSec || 1);
    const segs = ref.tracker.getSegments();
    if (ref.seenKey === `${dur}|${segs}`) return; // timeupdate gọi 4 lần/giây, đổi mới vẽ
    ref.seenKey = `${dur}|${segs}`;
    const stops = segs.split(',').filter(Boolean).flatMap((x) => {
        const [a, b] = x.split('-').map((n) => Math.min(100, (n / dur) * 100).toFixed(1));
        return [`transparent ${a}%`, `var(--vh-seen) ${a}%`, `var(--vh-seen) ${b}%`, `transparent ${b}%`];
    });
    ref.watchedBar.style.backgroundImage = stops.length ? `linear-gradient(90deg, ${stops.join(',')})` : 'none';
    ref.mark90.classList.toggle('reached', ref.tracker.getRatio() >= COMPLETION_THRESHOLD);
}

function startNewViewing(ref) {
    ref.tracker.startViewing();
    ref.completedFired = false;
    ref.fillTo = null;
    state.quizzes.delete(ref.slot.video.id); // lượt mới: bắt đầu từ câu chưa giải
}

function paintQuizBtn(ref) {
    if (!ref.quizBtn) return;
    const c = countSolved(ref.slot.video, state.progressMap[ref.slot.video.id]);
    const all = c.total > 0 && c.solved === c.total;
    ref.quizBtn.classList.toggle('is-done', all);
    ref.quizBtn.setAttribute('aria-label', c.total ? `Câu hỏi của tập, đã đúng ${c.solved} trên ${c.total}` : 'Tự chấm mức nhớ');
    ref.quizBtn.lastElementChild.textContent = c.total ? `${c.solved}/${c.total}` : 'Ôn';
}

function playFrom(ref, sec) {
    if (coveredByQuiz(ref)) hideQuiz();
    ref.slide.classList.remove('is-paused');
    seekTo(ref, sec);
    ref.video.play().catch(() => {});
}

/** Xem bù lần lượt từng đoạn đã tua qua, đủ rồi thì mở câu hỏi */
function fillNextGap(ref) {
    const gap = ref.tracker.hasCompleted() ? null : ref.tracker.getGaps()[0];
    ref.fillTo = gap ? gap.to : null;
    if (gap) return playFrom(ref, gap.from);
    ref.video.pause();
    openEndCard(ref);
}

function doneLabel(v, prog) {
    const c = countSolved(v, prog);
    if (c.solved < c.total) return `Đã xem · giải ${c.solved}/${c.total} câu`;
    return `Đã thuộc${prog?.intervalDays ? ` · +${prog.intervalDays} ngày` : ''}`;
}

/** **đậm**, ==nhấn==, *nghiêng* trong lời giải (cùng kiểu với bộ đề của /up-cau-hoi) */
const rich = (t) => esc(t || '')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/==\s*(.+?)\s*==/g, '<mark>$1</mark>')
    .replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/\n+/g, '<br>');

/* ==================== BẢNG CÂU HỎI: lướt dọc như đọc bình luận, thích câu nào trả lời câu đó ==================== */
function openEndCard(ref) {
    state.touched = true;
    state.quizRef = ref;
    closeSheet();
    toastEl.classList.remove('is-show');
    sinking?.cancel();
    quizEl.classList.add('is-open');
    feedView.classList.add('is-quiz');
    renderQuiz(ref);
    // Mở ra là thấy ngay câu chưa giải
    const first = getQuestionBank(ref.slot.video).findIndex((q) => !markOf(ref.slot.video, q));
    quizList.scrollTop = first > 0 ? quizList.querySelector(`[data-q="${first}"]`).offsetTop - 10 : 0;
}

let sinking = null; // bảng đang trượt xuống
function hideQuiz() {
    state.quizRef = null;
    feedView.classList.remove('is-quiz');
    if (SIDE.matches || CALM.matches || !quizEl.classList.contains('is-open')) {
        quizEl.classList.remove('is-open');
        return setQuizFull(false);
    }
    sinking = quizEl.querySelector('.vh-quiz-box').animate([{}, { transform: 'translateY(calc(100% + 90px))' }], { duration: 280, easing: 'cubic-bezier(0.4, 0, 0.9, 0.6)', fill: 'forwards' });
    sinking.onfinish = () => { quizEl.classList.remove('is-open'); setQuizFull(false); sinking.cancel(); sinking = null; };
    sinking.oncancel = () => { sinking = null; };
}

function closeQuiz() {
    const ref = state.quizRef;
    if (!ref) return;
    hideQuiz();
    if (ref.video.ended) ref.slide.classList.add('is-paused');
    else if (ref.video.paused && !SIDE.matches) playFrom(ref, ref.video.currentTime);
}

const isSolved = (v, q) => !!state.progressMap[v.id]?.quizSolved?.includes(q.id);

/** Đề dài: ca bệnh để chữ thường, câu đang hỏi in đậm, liếc là biết phải trả lời gì */
function stemHtml(t) {
    const m = /^([\s\S]{60,}?[.:;!?])\s+((?:[^.!?]|\.(?=\d)){8,}[?:]?)\s*$/.exec(t || '');
    return m ? `<p>${rich(m[1])}</p><b>${rich(m[2])}</b>` : `<b>${rich(t)}</b>`;
}
const whyHtml = (t) => rich(String(t).replace(/^\s*(?:❌|✅)\s*/u, '')); // ô đáp án đã có màu và dấu riêng

/** Kết quả hiện tại của một câu: 'ok' | 'no' | '' (chưa làm) */
function markOf(v, q) {
    const quiz = quizOf(v);
    if (quiz.picked[q.id] !== undefined) return quiz.picked[q.id] === q.correctIndex ? 'ok' : 'no';
    return isSolved(v, q) && !quiz.redo.has(q.id) ? 'ok' : '';
}

/** Một câu = một bình luận: con vật hỏi trong bong bóng, bạn bấm đáp án, chính nó trả lời kèm lời giải */
function questionHtml(v, i) {
    const q = getQuestionBank(v)[i];
    const quiz = quizOf(v);
    const chosen = quiz.picked[q.id] ?? null;
    const done = chosen !== null;
    const ok = chosen === q.correctIndex;
    const folded = !done && markOf(v, q) === 'ok'; // đúng từ lần trước: gập lại cho gọn
    const [pet, name] = STICKERS[(stickerIndex(v, STICKERS.length) + i) % STICKERS.length];
    const gift = quiz.gift === q.id ? stickerOf(v) : null;
    const rest = done ? q.options.map((_, k) => k).filter((k) => k !== chosen && k !== q.correctIndex) : [];
    const why = (k) => (done && q.why?.[k] && (k === q.correctIndex || (k === chosen && whyHtml(q.why[k]) !== whyHtml(q.why[q.correctIndex]))) ? `<small>${whyHtml(q.why[k])}</small>` : '');
    const face = `<img class="vh-q-ava" src="${STICKER_DIR}${pet}.webp" alt="" loading="lazy">`;
    const letter = (k) => (!done ? String.fromCharCode(65 + k) : `<i class="fas ${k === q.correctIndex ? 'fa-check' : 'fa-xmark'}" aria-label="${k === q.correctIndex ? 'Đáp án đúng' : 'Bạn chọn, sai'}"></i>`);
    return `<article class="vh-q ${folded ? 'is-folded' : ''}" data-q="${i}">
      <header class="vh-q-by">${face}<b>${esc(name)}</b><span>Câu ${i + 1}${q.tag ? ` · ${esc(q.tag)}` : ''}</span></header>
      <div class="vh-q-ask">${stemHtml(q.question)}</div>
      ${folded ? '' : `<div class="vh-mq-opts">
        ${q.options.map((opt, k) => (rest.includes(k) ? '' : `<button type="button" class="vh-mq-opt ${done ? (k === q.correctIndex ? 'correct' : 'wrong') : ''}" data-opt="${k}" ${done ? 'aria-disabled="true"' : ''}>
          <b>${letter(k)}</b><span>${esc(opt)}${why(k)}</span></button>`)).join('')}
      </div>`}
      ${done ? `<div class="vh-q-rep ${ok ? 'ok' : 'no'}" role="status">${face}<div>
        <b class="vh-mq-verdict">${ok ? 'Đúng rồi!' : `Chưa đúng, là ${String.fromCharCode(65 + q.correctIndex)} nha`}</b>
        ${q.note ? `<p>${rich(q.note)}</p>` : ''}
        ${rest.length || q.source ? `<details class="vh-q-more"><summary>${rest.some((k) => q.why?.[k]) ? 'Các câu còn lại sai ở đâu?' : rest.length ? 'Các câu còn lại' : 'Nguồn'}</summary>${rest.map((k) => `<p><b>${String.fromCharCode(65 + k)}. ${esc(q.options[k])}</b>${q.why?.[k] ? `<br>${whyHtml(q.why[k])}` : ''}</p>`).join('')}${q.source ? `<p class="vh-src">Nguồn: ${esc(q.source)}</p>` : ''}</details>` : ''}
      </div></div>` : ''}
      ${gift ? `<div class="vh-gift"><img src="${STICKER_DIR}${gift[0]}.webp" alt=""><div><b>${esc(gift[1])} về đội bạn!</b><span>Giải hết câu của tập này. Xem cả đội ở tab Theo bài.</span></div></div>` : ''}
      ${done || folded ? `<div class="vh-q-acts">${folded ? '<span><i class="fas fa-circle-check" aria-hidden="true"></i> Đã đúng</span>' : ''}<button type="button" data-end="redo"><i class="fas fa-rotate-left" aria-hidden="true"></i> Làm lại</button>${q.at ? `<button type="button" data-end="scene"><i class="fas fa-play" aria-hidden="true"></i> Xem đoạn ${fmtTime(q.at)}</button>` : ''}</div>` : ''}
    </article>`;
}

/** Đầu bảng: số câu, chuỗi đúng, mỗi câu một ô (bấm là tới câu đó), linh vật đang được tô màu dần. Chân bảng: việc kế tiếp */
function paintQuizHead(ref, fresh = -1) {
    const v = ref.slot.video;
    const bank = getQuestionBank(v);
    const c = countSolved(v, state.progressMap[v.id]);
    const marks = bank.map((q) => markOf(v, q));
    const left = marks.filter((m) => !m).length;
    const bad = marks.filter((m) => m === 'no').length;
    quizEl.querySelector('.js-quiz-head').innerHTML = `${c.total ? `Câu hỏi ${c.solved}/${c.total}` : 'Chốt bài'}${state.run > 1 ? `<span class="vh-combo ${fresh >= 0 ? 'is-fresh' : ''}"><i class="fas fa-fire" aria-hidden="true"></i>${state.run} liền</span>` : ''}`;
    quizEl.querySelector('.js-quiz-pips').innerHTML = marks.map((m, i) => `<button type="button" class="${m ? `is-${m}` : ''} ${i === fresh ? 'is-fresh' : ''}" data-pip="${i}" aria-label="Câu ${i + 1}${m === 'ok' ? ', đã đúng' : m ? ', chưa đúng' : ''}"></button>`).join('');
    const pet = quizEl.querySelector('.vh-quiz-pet');
    const src = `${STICKER_DIR}${stickerOf(v)[0]}.webp`;
    if (!pet.firstChild || pet.dataset.src !== src) {
        pet.dataset.src = src;
        pet.innerHTML = `<img src="${src}" alt=""><img src="${src}" alt="">`;
    }
    pet.hidden = !c.total;
    pet.style.setProperty('--p', c.total ? c.solved / c.total : 0);
    pet.classList.toggle('is-won', !!c.total && c.solved === c.total);
    paintPipNow();

    const next = state.feed[Number(ref.slide.dataset.idx) + 1];
    const nextName = next ? `Tập kế: ${esc(next.video.title)}` : 'Hết lượt, xem bản đồ';
    const main = left ? ['cau', quizOf(v).ready ? 'vh-btn-primary' : 'vh-btn-soft', `Câu tiếp theo <small>còn ${left}</small>`, 'fa-arrow-down']
        : bad ? ['sai', 'vh-btn-primary', `Làm lại ${bad} câu sai`, 'fa-rotate-left'] : ['next', 'vh-btn-primary', nextName, 'fa-chevron-down'];
    quizEl.querySelector('.js-quiz-foot').innerHTML = `<button type="button" class="vh-btn ${main[1]}" data-end="${main[0]}"><span>${main[2]}</span><i class="fas ${main[3]}" aria-hidden="true"></i></button>${main[0] === 'next' ? '' : `<button type="button" class="vh-btn vh-btn-soft vh-next-ep" data-end="next" aria-label="${nextName}"><i class="fas fa-forward-step" aria-hidden="true"></i></button>`}`;
}

/** Ô của câu đang đọc thì nhô lên */
function paintPipNow() {
    const top = quizList.scrollTop + 60;
    let now = 0;
    quizList.querySelectorAll('.vh-q').forEach((el, i) => { if (el.offsetTop <= top) now = i; });
    quizEl.querySelectorAll('[data-pip]').forEach((el, i) => el.toggleAttribute('aria-current', i === now));
}
quizList.addEventListener('scroll', () => requestAnimationFrame(paintPipNow), { passive: true });

function toQuestion(i) {
    const el = quizList.querySelector(`[data-q="${i}"]`);
    if (!el) return;
    quizList.scrollTo({ top: el.offsetTop - 10, behavior: CALM.matches ? 'instant' : 'smooth' });
    if (!CALM.matches) el.animate([{ scale: '0.95', opacity: 0.4 }, { scale: '1', opacity: 1 }], { duration: 520, easing: SPRING });
}

/** Mảnh pixel bắn ra từ đáp án vừa đúng; giải hết tập thì bắn nhiều hơn */
function burst(el, n) {
    if (CALM.matches || !el) return;
    const { left, top, width, height } = el.getBoundingClientRect();
    const colors = ['#ffb800', '#ff7fb0', '#4cc38a', '#6cb8f0', '#b08cf0'];
    for (let i = 0; i < n; i++) {
        const bit = document.createElement('i');
        const size = 6 + (i % 3) * 3;
        bit.className = 'vh-bit';
        bit.style.cssText = `left:${left + width * Math.random()}px;top:${top + height / 2}px;width:${size}px;height:${size}px;background:${colors[i % 5]}`;
        document.body.appendChild(bit);
        const x = (Math.random() - 0.5) * 190;
        const up = -50 - Math.random() * 110;
        bit.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${x * 0.7}px, ${up}px) rotate(120deg)`, opacity: 1, offset: 0.45, easing: 'ease-in' }, { transform: `translate(${x}px, ${up + 190}px) rotate(300deg)`, opacity: 0 }], { duration: 780 + Math.random() * 420, easing: 'ease-out' }).onfinish = () => bit.remove();
    }
}

function renderQuiz(ref) {
    const v = ref.slot.video;
    // Làm câu hỏi lúc nào cũng được. Phim chưa xem hết thì chỉ nhắc, không khóa.
    const seenAll = ref.tracker.hasCompleted();
    const at = ref.video.ended ? Infinity : ref.video.currentTime - 1;
    const skipped = seenAll ? [] : ref.tracker.getGaps().filter((g) => g.from < at);
    const note = seenAll || state.progressMap[v.id]?.completed || !skipped.length ? ''
        : `<div class="vh-watch-note"><span>Bạn đã tua qua ${Math.round(skipped.reduce((n, g) => n + Math.min(g.to, at) - g.from, 0))} giây</span><button type="button" data-end="fill">Xem đoạn còn thiếu</button></div>`;
    const bank = getQuestionBank(v);
    quizList.innerHTML = bank.length
        ? `${note}${bank.map((_, i) => questionHtml(v, i)).join('')}${canSwitchMode() && quizOn() ? '<button type="button" class="vh-quiz-off" data-end="off">Đừng tự mở câu hỏi khi hết phim</button>' : ''}`
        : `<div class="vh-mq-q">Bạn nhớ được bao nhiêu?</div>
          <div class="vh-srs-row">
            <button type="button" class="vh-rate-btn vh-rate-again" data-rate="again">Quên rồi</button>
            <button type="button" class="vh-rate-btn vh-rate-hard" data-rate="hard">Hơi mờ</button>
            <button type="button" class="vh-rate-btn vh-rate-good" data-rate="good">Nhớ rõ</button>
          </div>${note}`;
    paintQuizHead(ref);
}

function quizOf(v) {
    if (!state.quizzes.has(v.id)) state.quizzes.set(v.id, { picked: {}, redo: new Set(), gift: null });
    return state.quizzes.get(v.id);
}

async function onQuizClick(e) {
    const ref = state.quizRef;
    const b = e.target.closest('button');
    if (!ref || !b) return void (e.target === quizEl && closeQuiz());
    const v = ref.slot.video;
    const item = b.closest('.vh-q');
    const i = Number(item?.dataset.q);
    const quiz = quizOf(v);
    const q = getQuestionBank(v)[i];
    const repaint = () => {
        const keyboard = item.contains(document.activeElement);
        item.outerHTML = questionHtml(v, i);
        const now = quizList.querySelector(`[data-q="${i}"]`);
        if (keyboard) now.querySelector('button')?.focus({ preventScroll: true });
        return now;
    };
    if (b.dataset.pip) return toQuestion(Number(b.dataset.pip));
    if (b.dataset.rate) {
        applyManualRating(v, b.dataset.rate, ref.slot);
        return goNext(ref.slide);
    }
    if (b.dataset.opt !== undefined) {
        if (quiz.picked[q.id] !== undefined) return;
        const ok = Number(b.dataset.opt) === q.correctIndex;
        quiz.picked[q.id] = Number(b.dataset.opt);
        const saving = recordQuizAnswer(ref, quiz, q);
        const now = repaint();
        now.classList.add('is-fresh');
        state.run = ok ? state.run + 1 : 0;
        quiz.ready = true;
        paintQuizHead(ref, i);
        const pet = quizEl.querySelector('.vh-quiz-pet');
        if (ok) burst(now.querySelector('.correct'), quiz.gift === q.id ? 46 : 14);
        if (!CALM.matches) pet.animate(ok ? [{ translate: '0 0', scale: '1.14 0.84' }, { translate: '0 -30px', scale: '0.94 1.08', offset: 0.4 }, { translate: '0 0', scale: '1.1 0.9', offset: 0.8 }, { translate: '0 0', scale: '1' }] : [{ rotate: '0deg' }, { rotate: '-12deg' }, { rotate: '10deg' }, { rotate: '0deg' }], { duration: 520, easing: 'ease-out' });
        if (ok) sfx('dung', { rate: 2 ** (Math.min(state.run - 1, 7) / 12) }); // đúng liên tiếp: tiếng cao dần
        else sfx('sai');
        try { navigator.vibrate?.(ok ? [10, 40, 16] : 30); } catch (_) {}
        // Lời giải nằm dưới màn thì kéo lên vừa đủ thấy, nhưng không đẩy mất câu hỏi
        const box = quizList.getBoundingClientRect();
        const low = Math.min(now.querySelector('.vh-q-rep').getBoundingClientRect().bottom + 14 - box.bottom, now.querySelector('.vh-mq-opts').getBoundingClientRect().top - 10 - box.top);
        if (low > 0) quizList.scrollBy({ top: low, behavior: CALM.matches ? 'instant' : 'smooth' });
        return saving;
    }
    switch (b.dataset.end) {
        case 'close': return closeQuiz();
        case 'full': return setQuizFull(!quizEl.classList.contains('is-full'));
        case 'fill': return fillNextGap(ref);
        case 'scene': // phim nhỏ phía trên chạy đúng đoạn đó, lời giải vẫn còn trước mắt
            setQuizFull(false);
            ref.slide.classList.remove('is-paused');
            seekTo(ref, q.at);
            return void ref.video.play().catch(() => {});
        case 'redo':
            delete quiz.picked[q.id];
            quiz.redo.add(q.id);
            repaint();
            return paintQuizHead(ref);
        case 'cau': { // câu chưa làm gần nhất phía dưới, hết thì vòng lên đầu
            const bank = getQuestionBank(v);
            const now = Number(quizEl.querySelector('[data-pip][aria-current]')?.dataset.pip) || 0;
            const open = bank.map((_, k) => k).filter((k) => !markOf(v, bank[k]));
            quiz.ready = false;
            paintQuizHead(ref);
            return toQuestion(open.find((k) => k > now) ?? open[0]);
        }
        case 'sai': {
            const bad = getQuestionBank(v).map((x, k) => (markOf(v, x) === 'no' ? k : -1)).filter((k) => k >= 0);
            bad.forEach((k) => { const { id } = getQuestionBank(v)[k]; delete quiz.picked[id]; quiz.redo.add(id); });
            quiz.ready = false;
            renderQuiz(ref);
            return toQuestion(bad[0]);
        }
        case 'off':
            hideQuiz();
            return setMode('hoc');
        case 'next': return goNext(ref.slide);
    }
}
quizEl.addEventListener('click', onQuizClick);

/** Bảng câu hỏi kín màn hình hay nửa màn (điện thoại, iPad dọc) */
function setQuizFull(on) {
    quizEl.classList.toggle('is-full', on);
    const btn = quizEl.querySelector('[data-end="full"]');
    btn.setAttribute('aria-expanded', String(on));
    btn.setAttribute('aria-label', on ? 'Thu nhỏ bảng câu hỏi' : 'Mở câu hỏi kín màn hình');
    if (on) state.quizRef?.video.pause(); // phim bị che thì đừng phát tiếng
}

// Thanh kéo: lên là kín màn, xuống là về nửa màn, xuống nữa thì đóng. Bấm một cái cũng đổi cỡ
{
    const box = quizEl.querySelector('.vh-quiz-box');
    const head = quizEl.querySelector('.vh-quiz-head');
    let drag = null; // { y, h, full, half, dy }
    head.addEventListener('pointerdown', (e) => {
        if (SIDE.matches || !e.isPrimary || e.target.closest('button')) return;
        const full = quizEl.classList.contains('is-full');
        drag = { y: e.clientY, h: box.offsetHeight, full, half: full ? quizEl.clientHeight * 0.66 : box.offsetHeight, dy: 0 };
        head.setPointerCapture(e.pointerId);
        box.style.transition = 'none';
    });
    head.addEventListener('pointermove', (e) => {
        if (!drag) return;
        drag.dy = e.clientY - drag.y;
        const want = drag.h - drag.dy;
        box.style.height = `${Math.min(quizEl.clientHeight, Math.max(drag.half, want))}px`;
        box.style.transform = `translateY(${Math.max(0, drag.half - want)}px)`;
    });
    head.addEventListener('lostpointercapture', () => {
        if (!drag) return;
        const { h, full, half, dy } = drag;
        drag = null;
        box.offsetHeight; // chốt cỡ đang kéo dở để trượt tiếp từ đó
        box.style.transition = box.style.transform = box.style.height = '';
        if (Math.abs(dy) < 6) return setQuizFull(!full); // chỉ bấm, không kéo
        if (h - dy < half - 80) return closeQuiz();
        setQuizFull(full ? dy < 60 : dy < -50);
    });
}

/** Con vật, cơ quan tặng khi giải hết câu của một tập */
const stickerOf = (v) => STICKERS[stickerIndex(v, STICKERS.length)];

/** Cuộn đúng tới một thẻ. Không dùng scrollIntoView: nó đẩy lệch cả khung bên ngoài */
function toSlide(i, behavior = 'smooth') {
    const el = scroller.children[i];
    if (el) scroller.scrollTo({ top: el.offsetTop, behavior });
    return !!el;
}

function goNext(slide) {
    if (!SIDE.matches) hideQuiz();
    if (!toSlide(Number(slide.dataset.idx) + 1)) switchTab('library');
}

/* Màn hình không được đứng lệch giữa hai phim: ngón tay chạm giữa lúc đang trôi, thanh địa chỉ co giãn hay xoay máy đều kéo về đúng khung */
{
    let fingers = 0;
    let timer = null;
    const settle = () => {
        const h = scroller.clientHeight;
        if (fingers || !h || state.activeTab !== 'feed' || state.activeSlotIdx < 0) return;
        const i = Math.min(scroller.children.length - 1, Math.round(scroller.scrollTop / h));
        const el = scroller.children[i];
        if (el && Math.abs(scroller.scrollTop - el.offsetTop) > 1) toSlide(i);
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(settle, 160); };
    scroller.addEventListener('scroll', later, { passive: true });
    for (const n of ['touchstart', 'touchend', 'touchcancel']) window.addEventListener(n, (e) => { fingers = e.touches.length; later(); }, { passive: true });
    new ResizeObserver(() => { if (state.activeSlotIdx >= 0 && scroller.clientHeight) toSlide(state.activeSlotIdx, 'instant'); }).observe(scroller);
    window.addEventListener('scroll', () => { if (scrollX || scrollY) scrollTo(0, 0); }, { passive: true });
}

/* Điện thoại hay báo sai 100dvh lúc mới mở (thanh địa chỉ chưa yên), đáy màn hình rớt ra ngoài. Lấy chiều cao thật và đo lại vài nhịp */
{
    let cao = 0;
    const fit = () => {
        if (innerHeight === cao || (window.visualViewport?.scale || 1) > 1.01) return;
        cao = innerHeight;
        document.documentElement.style.setProperty('--cao', `${cao}px`);
    };
    fit();
    for (const n of ['resize', 'orientationchange', 'pageshow', 'load', 'touchend']) window.addEventListener(n, fit, { passive: true });
    window.visualViewport?.addEventListener('resize', fit);
    for (const ms of [150, 500, 1200, 3000]) setTimeout(fit, ms);
}

function togglePlay(ref) {
    // Đang phát câm do trình duyệt chặn tiếng: cú chạm đầu tiên là bật tiếng, không phải dừng
    if (state.autoplayMutedFallback && !ref.video.paused) return setMuted(false);
    if (ref.video.error) {
        ref.retries = 0;
        ref.slide.classList.remove('is-paused');
        return reloadVideo(ref);
    }
    if (ref.video.paused) {
        ref.video.play().catch(() => {});
        ref.slide.classList.remove('is-paused');
    } else {
        ref.video.pause();
        ref.tracker.resetCursor();
        ref.slide.classList.add('is-paused');
    }
}

function setMuted(on) {
    state.muted = on;
    state.autoplayMutedFallback = false;
    syncMuteButtons();
    paintMusicBtn();
    syncMusic();
}

function syncMuteButtons() {
    state.slideRefs.forEach((ref) => {
        ref.video.muted = state.muted;
        ref.unmuteBanner.classList.toggle('hidden', !(state.muted && state.autoplayMutedFallback));
    });
}

/* ==================== BẢNG ⋯: TỐC ĐỘ, TIẾNG, XEM LẠI, DANH SÁCH TẬP ==================== */
const soundBtn = (kind, label, icon) => `<button type="button" class="vh-btn vh-btn-soft vh-sound" data-sound="${kind}" aria-pressed="${soundOn(kind)}"><i class="fas ${icon}" aria-hidden="true"></i> ${label}</button>`;

function paintMusicBtn() {
    const b = $('#vh-music');
    b.hidden = state.activeTab !== 'library';
    b.setAttribute('aria-pressed', soundOn('nhac'));
}

/* ==================== TIẾNG BẤM VÀ NHÚN KHI CHẠM: một chỗ lo cho mọi nút ==================== */
initSound(() => state.muted && !state.autoplayMutedFallback);
const TAPS = [ // nút nào khớp trước thì lấy tiếng đó; null = chỗ khác đã tự phát tiếng
    ['.vh-mq-opt, .js-like, [data-loot], [data-chest], .vh-unmute-banner', null],
    ['.vh-tab', 'tab'],
    ['[data-follow], [data-unfollow]', 'theo'],
    ['.js-srs, .js-sheet, #vh-pick-btn', 'mo'],
    ['[data-end="close"], .js-sheet-close, .vh-back', 'dong'],
    ['.js-play-ep, [data-open], [data-hero], .js-lesson', 'nay'],
    ['button, a, summary, label.vh-search', 'cham'],
];
window.addEventListener('click', (e) => {
    const b = e.target.closest?.('button, a, summary, label.vh-search');
    if (!b || b.getAttribute('aria-disabled')) return;
    const [, name] = TAPS.find(([sel]) => b.matches(sel)) || [];
    if (name) sfx(name, name === 'nay' ? { rate: 0.94 + Math.random() * 0.14 } : {});
    if (CALM.matches) return;
    const dip = Math.min(0.12, 9 / b.offsetWidth); // nút to nhún ít, nút nhỏ nhún nhiều
    b.animate([{ scale: 1 - dip }, { scale: 1 + dip * 0.6, offset: 0.5 }, { scale: 1 }], { duration: 260, easing: 'ease-out' });
}, true);
document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-sound]');
    if (!b) return;
    const kind = b.dataset.sound;
    const on = !soundOn(kind);
    if (on && state.muted) setMuted(false);
    setSound(kind, on);
    paintMusicBtn();
}, true);

function closeSheet() {
    sheet.classList.add('hidden');
}

function openSheet(ref) {
    const render = () => {
        sheet.querySelector('.js-sheet-ctl').innerHTML = `
          <div class="vh-seg" role="group" aria-label="Tốc độ phát">
            ${SPEED_STEPS.map((x) => `<button type="button" data-speed="${x}" class="${x === state.baseSpeed ? 'is-on' : ''}">${x}×</button>`).join('')}
          </div>
          <button type="button" class="vh-icon-btn" data-act="mute" aria-label="${state.muted ? 'Bật tiếng' : 'Tắt tiếng'}"><i class="fas ${state.muted ? 'fa-volume-xmark' : 'fa-volume-high'}" aria-hidden="true"></i></button>
          <button type="button" class="vh-icon-btn" data-act="replay" aria-label="Xem lại từ đầu"><i class="fas fa-arrow-rotate-left" aria-hidden="true"></i></button>`;
        sheet.querySelector('.js-sheet-mode').innerHTML = `${ARM_LOCKED ? '' : `<div class="vh-sheet-acts">
            ${followBtn(lessonPath(ref.slot.video), 'Theo dõi bài này')}
            <button type="button" class="vh-btn vh-btn-soft" data-act="other"><i class="fas fa-shuffle" aria-hidden="true"></i> Đổi bài khác</button>
          </div>`}<div class="vh-sheet-acts">${soundBtn('tieng', 'Tiếng bấm', 'fa-bell')}${soundBtn('nhac', 'Nhạc bản đồ', 'fa-music')}</div>${modeSwitch()}${homeLink}`;
        const other = sheet.querySelector('[data-act="other"]');
        if (other) other.onclick = () => {
            switchLesson(ref.slot.video);
            closeSheet();
            goNext(ref.slide);
        };
    };
    render();
    sheet.querySelector('.js-sheet-mode').onclick = (e) => { if (e.target.closest('[data-sound]')) render(); };
    sheet.querySelector('.js-sheet-ctl').onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.speed) {
            setSpeed(Number(b.dataset.speed));
        } else if (b.dataset.act === 'mute') {
            setMuted(!state.muted);
        } else {
            playFrom(ref, 0);
            return closeSheet();
        }
        render();
    };
    renderEpisodeRows(sheet.querySelector('.js-sheet-eps'), ref.slot.video);
    sheet.classList.remove('hidden');
    // Cuộn riêng trong danh sách; scrollIntoView sẽ kéo theo cả luồng video
    const cur = sheet.querySelector('.is-current');
    if (cur) sheet.querySelector('.js-sheet-eps').scrollTop = cur.offsetTop - 120;
}

sheet.addEventListener('click', (e) => {
    if (e.target === sheet || e.target.closest('.js-sheet-close')) closeSheet();
});

/** Số giây xem thêm từ lần lưu trước (một thẻ có thể xem nhiều lượt, không được cộng trùng) */
function takeWatchSec(ref) {
    const total = ref.tracker.getTotalWatchSec();
    const add = total - ref.savedSec;
    ref.savedSec = total;
    return add;
}

/** Lưu phần đang xem dở khi ẩn trang / đổi bài; không tính là lướt bỏ nên không ghi sự kiện, không tăng bộ đếm */
function saveUnfinished() {
    const slot = state.feed[state.activeSlotIdx];
    const ref = slot && state.slideRefs.get(slot.slotKey);
    if (!ref || ref.completedFired || ref.tracker.getRatio() < 0.02) return;
    const prev = state.progressMap[slot.video.id];
    if (prev?.completed) return;
    const { nextProgress } = evaluateVideoExit({
        prevProg: prev,
        video: slot.video,
        sessionRatio: Math.min(ref.tracker.getRatio(), 0.89),
        positionSec: ref.video.currentTime,
        arm: state.arm,
        sessionWatchSec: takeWatchSec(ref),
        seenSegs: ref.tracker.getSegments(),
    });
    nextProgress.skippedEarlyCount = prev?.skippedEarlyCount || 0;
    nextProgress.needsReturn = !!prev?.needsReturn;
    state.progressMap[slot.video.id] = nextProgress;
    saveVideoProgress(state.user?.uid, nextProgress);
}

// Ẩn tab thì dừng phim: không cộng giờ xem khi không có ai nhìn
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        saveUnfinished();
        pauseActiveVideo();
        if (state.dongBoTimer) dongBo(); // sắp rời trang: gộp lên tài khoản luôn, đừng đợi hẹn giờ
    } else {
        resumeActiveVideo();
    }
});

/* ==================== XỬ LÝ MỐC 90%, LƯỚT SỚM, TUA 2× & ĐƯỜNG CONG LÃNG QUÊN ==================== */
async function onVideoReached90(ref) {
    const v = ref.slot.video;
    const prev = state.progressMap[v.id];
    const res = evaluateVideoExit({
        prevProg: prev,
        video: v,
        sessionRatio: ref.tracker.getRatio(),
        positionSec: ref.video.currentTime,
        wasRequeue: ref.slot.slotType === 'requeue',
        wasReview: ref.slot.slotType === 'review',
        arm: state.arm,
        sessionWatchSec: takeWatchSec(ref),
    });
    state.progressMap[v.id] = res.nextProgress;
    ref.engaged = true;
    likeLesson(v, 1);
    state.sessionCombo += 1;
    const bonusXp = state.sessionCombo >= 2 ? 15 : 10;
    const xpLbl = state.arm === 'intervention' ? `Ôn lại sau ${res.nextProgress.intervalDays} ngày` : 'Đạt mốc 90%';
    const goalBefore = state.retention.lastDate === todayKey() ? state.retention.todayDoneIds.length : 0;
    awardXp(ref.slide.querySelector('.vh-stage'), bonusXp, xpLbl, v.id);
    const part = partOf(v);
    const left = part.filter((x) => !isSeen(x)).length;
    popStars(ref.slide.querySelector('.vh-stage'), v, starsOf(v, prev), v.chapter && left ? `Còn ${left} tập là xong chặng ${v.chapter}` : '');
    if (!ARM_LOCKED) {
        if (!prev?.completed && !left) state.cheer = { v, part };
        else if (goalBefore < DAILY_GOAL && state.retention.todayDoneIds.length >= DAILY_GOAL) state.cheer = {};
    }
    try { navigator.vibrate?.([14, 40, 22]); } catch (_) {}
    updateDueBadge();
    renderDesktopSide(ref.slot);

    const saved = await saveVideoProgress(state.user?.uid, res.nextProgress);
    updateSyncBadge(saved.synced ? 'Đã đồng bộ' : 'Lưu máy');
    if (res.eventType) {
        logResearchEvent(state.user?.uid, {
            arm: state.arm,
            videoId: v.id,
            lessonId: v.lessonId,
            eventType: res.eventType,
            watchedRatio: ref.tracker.getRatio(),
            positionSec: ref.video.currentTime,
            playbackRate: ref.video.playbackRate,
            isReview: ref.slot.slotType === 'review',
            isRequeue: ref.slot.slotType === 'requeue',
        });
    }
}

/** Bài đang chán: cất đi một lúc và xếp lại mọi thẻ phía sau thẻ đang hiện */
function switchLesson(v) {
    state.cooled[v.lessonId] = { until: Date.now() + COOL_MS, chapter: v.chapter };
    state.bored[v.lessonId] = 0;
    return replanTail(v);
}

/** Đọc cú lướt đi để biết bài này cuốn hay chán. Trả về thẻ kế tiếp nếu vừa đổi bài */
function readSwipe(slot, ref) {
    const v = slot.video;
    // Lướt ngược lên, hoặc lướt qua tập đã thuộc để tìm tập mới: không phải chán
    if (ARM_LOCKED || state.activeSlotIdx < Number(ref.slide.dataset.idx) || (state.progressMap[v.id]?.completed && !ref.engaged && slot.slotType === 'rewatch')) return null;
    const { taste, bored } = readExit({ gained: ref.tracker.getRatio() - ref.startRatio, engaged: ref.engaged });
    if (taste) likeLesson(v, taste);
    const n = state.bored[v.lessonId] = bored === null ? 0 : bored + (state.bored[v.lessonId] || 0);
    return n >= BORED_AT ? switchLesson(v) : null;
}

async function onSlideLeave(prevIdx) {
    const prevSlot = state.feed[prevIdx];
    if (!prevSlot) return;
    const ref = state.slideRefs.get(prevSlot.slotKey);
    if (!ref) return;

    ref.video.pause();
    ref.tracker.resetCursor();
    const switched = readSwipe(prevSlot, ref);
    if (switched) showToast(`Lướt tiếp là ${switched.video.lessonId === prevSlot.video.lessonId ? 'sang phần khác' : `sang bài ${switched.video.lessonTitle}`}`, 3200);

    // Nếu đã vượt 90% rồi thì đã lưu ở onVideoReached90
    if (ref.completedFired) return;

    const v = prevSlot.video;
    const ratio = ref.tracker.getRatio();
    if (ratio < 0.02) return;

    const res = evaluateVideoExit({
        prevProg: state.progressMap[v.id],
        video: v,
        sessionRatio: ratio,
        positionSec: ref.video.currentTime,
        wasRequeue: prevSlot.slotType === 'requeue',
        wasReview: prevSlot.slotType === 'review',
        arm: state.arm,
        sessionWatchSec: takeWatchSec(ref),
        seenSegs: ref.tracker.getSegments(),
    });
    state.progressMap[v.id] = res.nextProgress;
    updateDueBadge();

    if (res.shouldRequeue && quizOn() && !isCool(v.lessonId)) {
        const prevLen = state.feed.length;
        state.feed = insertRequeueCard(state.feed, prevIdx, v, ratio);
        if (state.feed.length > prevLen) {
            // Chèn DOM slide mới đúng vị trí mà không làm giật vị trí cuộn hiện tại!
            const insertPos = state.feed.findIndex((s, i) => i > prevIdx && s.video.id === v.id && s.slotType === 'requeue' && !state.slideRefs.has(s.slotKey));
            if (insertPos >= 0) {
                const newEl = createSlideElement(state.feed[insertPos], insertPos);
                const anchor = scroller.children[insertPos] || null;
                scroller.insertBefore(newEl, anchor);
                state.observer?.observe(newEl);
                syncSlideIndices();
                loadAround(state.activeSlotIdx);
            }
        }
        const pct = Math.round(ratio * 100);
        showToast(`Mới xem ${pct}%, hết chương sẽ nhắc xem nốt`, 3200);
    }

    const saved = await saveVideoProgress(state.user?.uid, res.nextProgress);
    updateSyncBadge(saved.synced ? 'Đã đồng bộ' : 'Lưu máy');

    if (res.eventType) {
        logResearchEvent(state.user?.uid, {
            arm: state.arm,
            videoId: v.id,
            lessonId: v.lessonId,
            eventType: res.eventType,
            watchedRatio: ratio,
            positionSec: ref.video.currentTime,
            playbackRate: ref.video.playbackRate,
            isReview: prevSlot.slotType === 'review',
            isRequeue: prevSlot.slotType === 'requeue',
        });
    }
}

async function onSlideEnter(idx) {
    const slot = state.feed[idx];
    if (!slot) return;
    const ref = state.slideRefs.get(slot.slotKey);
    if (!ref) return;
    // Lướt đi trước khi phim chạy hết: ăn mừng xong rồi mới vào phim này
    if (state.cheer) return showCheer(() => { if (state.feed[state.activeSlotIdx] === slot) onSlideEnter(idx); });

    ref.startRatio = ref.tracker.getRatio();
    ref.engaged = false;
    if (state.taste.known && !state.taste.known.includes(slot.video.id)) {
        state.taste.known.push(slot.video.id);
        cat('taste', state.taste);
    }
    applySpeed(ref);
    ref.video.muted = state.muted;
    ref.slide.classList.remove('is-paused');
    closeSheet();
    loadAround(idx);
    ref.video.preload = 'auto'; // lùi lại tập trước: đang là 'metadata' thì cho tải tiếp
    await ganNgay(ref);
    if (state.feed[state.activeSlotIdx] !== slot) return; // lướt tiếp mất rồi
    taiTruoc();
    ref.slide.classList.toggle('is-buffering', ref.video.readyState < 3);
    if (idx >= state.feed.length - 1) growFeed(idx);
    // Phim phát trước, việc phụ (dựng thẻ mới, cột bên) để lúc máy rảnh: lướt không khựng
    idle(() => {
        if (state.feed[state.activeSlotIdx] !== slot) return;
        growFeed(idx);
        renderDesktopSide(slot);
    });
    if (idx > 0) state.touched = true;

    const c = countSolved(slot.video, state.progressMap[slot.video.id]);
    if (state.quizRef) openEndCard(ref); // cột câu hỏi bên phải đang mở: đổi sang câu của phim này
    // Tập ôn, tập còn câu chưa giải: gợi ý ngay cạnh nút câu hỏi, không bật bảng che phim
    if (!ref.asked && quizOn() && c.total && /review|rewatch/.test(slot.slotType) && (slot.slotType === 'review' || c.solved < c.total)) {
        const tip = document.createElement('div');
        tip.className = 'vh-nudge';
        tip.textContent = slot.slotType === 'review' ? 'Còn nhớ không? Thử trả lời' : `Còn ${c.total - c.solved} câu chưa giải`;
        ref.quizBtn?.appendChild(tip);
        setTimeout(() => tip.remove(), 6000);
    }
    ref.asked = true;
    if (ref.completedFired && ref.video.ended) ref.slide.classList.add('is-paused'); // quay lại phim vừa xem hết: đứng yên, không phát lại từ đầu
    else try {
        await ref.video.play();
    } catch (err) {
        // Lướt nhanh qua tập khác cũng làm play() lỗi (AbortError): đó không phải bị chặn tiếng
        if (err?.name !== 'NotAllowedError' || idx !== state.activeSlotIdx) return;
        // Trình duyệt chặn autoplay có tiếng khi chưa chạm -> tự phát không tiếng kèm nút bật tiếng 1 chạm nổi bật
        state.muted = true;
        state.autoplayMutedFallback = true;
        ref.video.muted = true;
        syncMuteButtons();
        ref.video.play().catch(() => ref.slide.classList.add('is-paused'));
    }
    showGestureHint();
    showFollowHint(idx);

    const evtType = slot.slotType === 'requeue' ? 'requeue_shown' : slot.slotType === 'review' ? 'review_shown' : 'play';
    logResearchEvent(state.user?.uid, {
        arm: state.arm,
        videoId: slot.video.id,
        lessonId: slot.video.lessonId,
        eventType: evtType,
        watchedRatio: ref.tracker.getRatio(),
        positionSec: ref.video.currentTime,
        playbackRate: state.baseSpeed,
        isReview: slot.slotType === 'review',
        isRequeue: slot.slotType === 'requeue',
    });
}

/** Điện thoại không có bảng hướng dẫn bên cạnh: chỉ cách tua đúng một lần */
function showGestureHint() {
    try {
        if (!matchMedia('(max-width: 959px)').matches || localStorage.getItem('vh_hint_v1')) return;
        localStorage.setItem('vh_hint_v1', '1');
    } catch (_) { return; }
    showToast('Kéo ngang để tua · Chạm đúp hai bên để nhảy 5 giây · Nhấn giữ để xem 2×', 6000); // cử chỉ ẩn, phải nói ra
}

/** Chưa theo dõi gì mà đã lướt vài phim: chỉ chỗ bấm, đúng một lần */
function showFollowHint(idx) {
    if (idx !== 3 || ARM_LOCKED || state.follows.length) return;
    try {
        if (localStorage.getItem('vh_hint_follow_v1')) return;
        localStorage.setItem('vh_hint_follow_v1', '1');
    } catch (_) { return; }
    showToast('Chọn môn, bài muốn theo dõi ở tab Theo bài', 5000);
}

function appendSlides(slots) {
    const from = state.feed.length;
    state.feed = [...state.feed, ...slots];
    slots.forEach((slot, i) => {
        const el = createSlideElement(slot, from + i);
        scroller.appendChild(el);
        state.observer?.observe(el);
    });
}

/** Bỏ mọi thẻ phía sau thẻ đang hiện rồi xếp lại. bored = phim của bài vừa bị chán. Trả về thẻ kế tiếp */
function replanTail(bored = null) {
    const keep = state.activeSlotIdx + 1;
    if (keep <= 0) return null;
    state.feed.splice(keep).forEach((slot) => {
        const ref = state.slideRefs.get(slot.slotKey);
        state.slideRefs.delete(slot.slotKey);
        state.trackers.delete(slot.slotKey);
        if (!ref) return;
        state.observer?.unobserve(ref.slide);
        dropWhole(ref);
        ref.video.removeAttribute('src');
        ref.video.load();
        ref.slide.remove();
    });
    const slots = plan(state.feed, 8);
    if (bored && slots[0]) slots[0].switched = slots[0].video.lessonId === bored.lessonId ? 'Đổi phần khác' : `Đổi bài: ${slots[0].video.lessonTitle}`;
    appendSlides(slots);
    loadAround(state.activeSlotIdx);
    return state.feed[keep] || null;
}

/** Gần cuối luồng thì nối thêm: tập chưa xem trước, rồi tập cũ còn câu chưa giải. Không bao giờ hết phim. */
function growFeed(idx) {
    if (idx < state.feed.length - 3) return;
    if (!ARM_LOCKED && quizOn()) return appendSlides(plan(state.feed, 6));
    const warm = pool().filter((v) => !isCool(v.lessonId));
    const videos = ARM_LOCKED || !warm.length ? pool() : warm;
    appendSlides(extendFeed(state.feed, { videos, progressMap: state.progressMap, arm: feedArm(), lessonFilter: state.lessonFilter }).slice(state.feed.length));
}

async function recordHold2x(video, heldMs, ratio, posSec, slot) {
    const prev = state.progressMap[video.id] || {
        videoId: video.id,
        lessonId: video.lessonId || '',
        arm: state.arm,
        maxWatchedRatio: ratio,
        lastPositionSec: posSec,
        completed: false,
        needsReturn: false,
        completedCount: 0,
        skippedEarlyCount: 0,
        requeueCompletedCount: 0,
        srsStage: 0,
        intervalDays: 0,
        dueAt: null,
    };
    prev.hold2xMs = (Number(prev.hold2xMs) || 0) + heldMs;
    prev.hold2xCount = (Number(prev.hold2xCount) || 0) + 1;
    prev.lastWatchedAt = Date.now();
    state.progressMap[video.id] = prev;
    await saveVideoProgress(state.user?.uid, prev);
    logResearchEvent(state.user?.uid, {
        arm: state.arm,
        videoId: video.id,
        lessonId: video.lessonId,
        eventType: 'hold_2x',
        watchedRatio: ratio,
        positionSec: posSec,
        playbackRate: 2.0,
        durationMs: heldMs,
        isReview: slot.slotType === 'review',
        isRequeue: slot.slotType === 'requeue',
    });
}

/** Chưa có bản ghi thì lấy đúng phần đã xem thật: trả lời câu đố hay tự chấm KHÔNG được tính là đã xem 90% */
function blankProgress(video, slot) {
    return {
        videoId: video.id,
        lessonId: video.lessonId || '',
        arm: state.arm,
        maxWatchedRatio: Math.min(0.89, state.trackers.get(slot.slotKey)?.getRatio() || 0),
        lastPositionSec: 0,
        completed: false,
        needsReturn: false,
        completedCount: 0,
        skippedEarlyCount: 0,
        requeueCompletedCount: 0,
    };
}

async function applyManualRating(video, rating, slot) {
    const prev = state.progressMap[video.id] || blankProgress(video, slot);
    const nextSrs = computeNextForgettingSchedule(prev, rating);
    const updated = { ...prev, ...nextSrs, lastWatchedAt: Date.now() };
    state.progressMap[video.id] = updated;
    updateDueBadge();
    await saveVideoProgress(state.user?.uid, updated);
    logResearchEvent(state.user?.uid, {
        arm: state.arm,
        videoId: video.id,
        lessonId: video.lessonId,
        eventType: 'srs_rate',
        watchedRatio: updated.maxWatchedRatio,
        rating,
        isReview: slot.slotType === 'review',
        isRequeue: slot.slotType === 'requeue',
    });
    showToast(`Đã cập nhật Đường cong lãng quên: hẹn ôn sau ${nextSrs.intervalDays} ngày`, 2400);
}

async function recordQuizAnswer(ref, quiz, q) {
    const ok = quiz.picked[q.id] === q.correctIndex;
    const { video, slotType } = ref.slot;
    const had = starsFor(video);
    const res = applyQuizAnswer(state.progressMap[video.id] || blankProgress(video, ref.slot), video, q.id, ok);
    if (res.justFinished) quiz.gift = q.id;
    state.progressMap[video.id] = res.next;
    ref.engaged = true;
    likeLesson(video, 0.5);
    const box = quizEl.querySelector('.vh-quiz-box');
    popStars(box, video, had);
    const paid = (quiz.paid ??= new Set()); // làm lại câu vừa đúng thì không cộng điểm lần nữa
    if (ok && !paid.has(q.id)) awardXp(box, res.justFinished ? 30 : 15, '');
    if (ok) paid.add(q.id);
    updateDueBadge();
    renderDesktopSide(ref.slot);
    state.slideRefs.forEach((x) => { if (x.slot.video.id === video.id) paintQuizBtn(x); });
    logResearchEvent(state.user?.uid, {
        arm: state.arm,
        videoId: video.id,
        lessonId: video.lessonId,
        eventType: 'micro_quiz_answer',
        watchedRatio: res.next.maxWatchedRatio,
        quizCorrect: ok,
        rating: res.rating,
        isReview: slotType === 'review',
        isRequeue: slotType === 'requeue',
    });
    await saveVideoProgress(state.user?.uid, res.next);
}

function syncSlideIndices() {
    Array.from(scroller.children).forEach((el, i) => {
        el.dataset.idx = String(i);
    });
}

function pauseActiveVideo() {
    const slot = state.feed[state.activeSlotIdx];
    const ref = slot && state.slideRefs.get(slot.slotKey);
    if (ref) {
        ref.video.pause();
        ref.tracker.resetCursor();
    }
}

function resumeActiveVideo() {
    const slot = state.feed[state.activeSlotIdx];
    const ref = slot && state.slideRefs.get(slot.slotKey);
    if (ref && state.activeTab === 'feed' && !ref.slide.classList.contains('is-paused') && !coveredByQuiz(ref) && !document.querySelector('.vh-loot')) {
        ref.video.play().catch(() => {});
    }
}

/* ==================== RENDER FEED & CỘT DESKTOP ==================== */
function renderFeed({ lessonFilter = null, startVideoId = null } = {}) {
    saveUnfinished();
    closeSheet();
    hideQuiz();
    state.lessonFilter = lessonFilter;
    state.feedDirty = false;
    state.bored = {};
    const mine = lessonFilter || (startVideoId && !pool().some((v) => v.id === startVideoId)) ? state.videos : pool();
    const smart = !lessonFilter && !startVideoId && !ARM_LOCKED && quizOn();
    state.feed = smart ? plan([], 8) : buildSmartFeed({
        videos: mine,
        progressMap: state.progressMap,
        arm: feedArm(),
        lessonFilter,
        startVideoId,
    });
    // Đúng tập đã chọn; "Chỉ học bài" thì vào tập đầu tiên chưa xem hết. Tập trước nằm ngay phía trên, vuốt xuống là gặp
    let start = state.feed.findIndex((s) => s.video.id === startVideoId);
    if (start < 0 && state.mode === 'hoc' && state.arm === 'intervention') start = state.feed.findIndex((s) => !state.progressMap[s.video.id]?.completed);
    start = Math.max(0, start);

    if (state.observer) state.observer.disconnect();
    state.slideRefs.forEach(dropWhole);
    state.slideRefs.clear();
    state.trackers.clear();
    state.activeSlotIdx = -1;
    scroller.innerHTML = '';

    if (state.feed.length === 0) {
        scroller.innerHTML = `
          <div class="vh-empty">
            <div style="width:72px;height:72px;border-radius:22px;background:var(--vh-primary-soft);color:var(--vh-primary);display:flex;align-items:center;justify-content:center;font-size:30px;margin-bottom:14px">
              <i class="fas fa-clapperboard" aria-hidden="true"></i>
            </div>
            <h2 style="font-family:var(--vh-font-display);margin:0 0 8px">Chưa có video bài học nào</h2>
            <p style="color:var(--vh-ink-2);font-size:14px;max-width:300px;margin:0 auto">
              Dùng MCP <code>video_upload</code> hoặc <code>up-video.py</code> để nạp bài mới lên web.
            </p>
          </div>`;
        return;
    }

    state.observer = new IntersectionObserver(
        (entries) => {
            if (state.activeTab !== 'feed') return;
            for (const ent of entries) {
                if (ent.isIntersecting && ent.intersectionRatio >= 0.6) {
                    const idx = Number(ent.target.dataset.idx);
                    if (idx !== state.activeSlotIdx) {
                        const prev = state.activeSlotIdx;
                        state.activeSlotIdx = idx;
                        if (prev >= 0) {
                            sfx('luot', { rate: idx > prev ? 1 : 0.85 });
                            onSlideLeave(prev);
                        }
                        onSlideEnter(idx);
                    }
                }
            }
        },
        { root: scroller, threshold: [0.6] }
    );

    state.feed.forEach((slot, idx) => {
        const el = createSlideElement(slot, idx);
        scroller.appendChild(el);
        state.observer.observe(el);
    });

    scroller.scrollTo({ top: scroller.children[start].offsetTop, behavior: 'instant' });
    state.activeSlotIdx = start;
    onSlideEnter(start);
}

/* ==================== THEO DÕI NĂM / MÔN / TRẠI / BÀI / PHẦN ==================== */
const lessonPath = (v) => [v.nam, v.mon, v.trai, v.lessonId].join('/');
const homeLink = '<a class="vh-home-link" href="../../index.html"><i class="fas fa-house" aria-hidden="true"></i> Trang chủ</a>';
const followBtn = (path, label = '') => {
    if (ARM_LOCKED) return '';
    const on = isFollowed(state.follows, path);
    return `<button type="button" class="vh-follow ${label ? '' : 'is-icon'} ${on ? 'is-on' : ''}" data-follow="${esc(path)}" data-label="${esc(label)}" aria-pressed="${on}" aria-label="${esc(label || 'Theo dõi')}"><i class="fas ${on ? 'fa-check' : 'fa-plus'}" aria-hidden="true"></i>${label ? `<span>${on ? 'Đang theo dõi' : esc(label)}</span>` : ''}</button>`;
};

function setFollows(next) {
    state.follows = next;
    saveFollows(state.user?.uid, next);
    document.querySelectorAll('#view-feed [data-follow]').forEach((b) => { b.outerHTML = followBtn(b.dataset.follow, b.dataset.label); });
    updateDueBadge();
    if (state.activeTab === 'feed') return replanTail();
    state.feedDirty = true;
    renderLibrary();
}

// Bắt ở pha capture: bấm theo dõi không được lọt xuống phim hay thẻ bên dưới
document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-follow], [data-unfollow]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    if (b.dataset.unfollow !== undefined) return setFollows(b.dataset.unfollow ? state.follows.filter((p) => p !== b.dataset.unfollow) : []);
    const path = b.dataset.follow;
    const all = [...state.videos.map((v) => v.path), ...Object.entries(KHUNG).flatMap(([nam, ds]) => ds.map((m) => `${nam}/${m}`))];
    setFollows(toggleFollow(state.follows, path, all));
    const on = isFollowed(state.follows, path);
    try { navigator.vibrate?.(10); } catch (_) {}
    const has = state.videos.some((v) => isFollowed([path], v.path));
    showToast(on ? (has ? 'Đã theo dõi, Lướt học chỉ chiếu mục bạn chọn' : 'Đã theo dõi, có phim mới là lên luồng') : state.follows.length ? 'Đã bỏ theo dõi' : 'Lướt học chiếu lại tất cả bài', 2400);
}, true);

function renderDesktopSide(slot) {
    const v = slot.video;
    const prog = state.progressMap[v.id];
    const claimsHtml = Array.isArray(v.claims) && v.claims.length
        ? `<div class="vh-src">Nguồn: ${esc(v.claims.join(' · '))}</div>`
        : '';
    $('#vh-side-current').innerHTML = `<div class="vh-side-now"><b>${esc(v.title)}</b>
      <p>${esc(v.lessonTitle)}${v.chapter ? ` · ${esc(v.chapter)}` : ''}${prog?.intervalDays ? ` · Ôn lại sau ${prog.intervalDays} ngày` : ''}</p>
      ${v.summary ? `<p>${esc(v.summary)}</p>` : ''}${claimsHtml}</div>`;

    renderEpisodeRows($('#vh-side-episodes'), v);
}

function chipDone(ep) {
    const c = countSolved(ep, ep.progress);
    return [c.solved < c.total ? `✓ ${c.solved}/${c.total} câu` : '✓ Thuộc'];
}

function renderEpisodeRows(epWrap, v) {
    const sameLesson = state.videos
        .filter((x) => x.lessonId === v.lessonId)
        .sort((a, b) => (a.episodeOrder || 0) - (b.episodeOrder || 0));
    epWrap.innerHTML = sameLesson
        .map((ep, i) => {
            const p = state.progressMap[ep.id];
            const pct = Math.round((p?.maxWatchedRatio || 0) * 100);
            const isCur = ep.id === v.id;
            const cls = [p?.completed ? 'is-done' : p?.needsReturn ? 'is-requeue' : '', isCur ? 'is-current' : ''].filter(Boolean).join(' ');
            const head = ep.chapter && ep.chapter !== sameLesson[i - 1]?.chapter ? `<div class="vh-chapter">${esc(ep.chapter)}</div>` : '';
            return `${head}<button type="button" class="vh-ep-row ${cls}" data-jump="${esc(ep.id)}">
              <div class="vh-ep-num">${String(ep.episodeOrder || 1).padStart(2, '0')}</div>
              <div class="vh-ep-info">
                <div class="vh-ep-title">${esc(ep.title)}</div>
                <div class="vh-ep-meta">${fmtTime(ep.durationSec)} · ${p?.completed ? `✓ ${doneLabel(ep, p)}` : pct ? `Xem dở ${pct}%` : '<b class="vh-unseen">Chưa xem</b>'}</div>
              </div>
            </button>`;
        })
        .join('');
    epWrap.querySelectorAll('[data-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
            renderFeed({ lessonFilter: v.lessonId, startVideoId: btn.dataset.jump });
        });
    });
}

/* ==================== TAB 2: THƯ VIỆN THEO BÀI ==================== */
const bare = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
const cover = (v, cls = '') => `<img class="${cls}" src="${coverUrl(v)}" data-fallback="${esc(resolveMediaUrl(v.posterUrl))}" alt="" loading="lazy" decoding="async">`;
const isSeen = (v) => !!state.progressMap[v.id]?.completed;
/** Nhân vật canh đảo của từng trại, lấy trong bộ sưu tầm */
/** Hình bản đồ: đảo, biển, đồ vật (Banana vẽ); nhân vật là dải 8 khung lấy từ kho pixel */
const MAP_DIR = '../../assets/ban-do/';
const WARD_ART = [ // trại → [nhân vật, đảo, nhạc]
    [/hô hấp|phổi/i, 'phoi-hit-tho', 'dao-ho-hap', 'nhac-ukulele'], [/tiêu hóa|dinh dưỡng/i, 'ruot-nhu-dong', 'dao-tieu-hoa', 'nhac-con-trung'],
    [/huyết/i, 'hong-cau-cho-oxy', 'dao-huyet-hoc', 'nhac-linh-chi'], [/thận|niệu/i, 'than-khoe', 'dao-than', 'nhac-cau-ca'],
];
const artOf = (trai) => WARD_ART.find(([re]) => re.test(trai)) || [0, 'gau-bac-si-vay', 'dao-chung', 'nhac-cau-ca'];
const SPRITE_W = { 'phoi-hit-tho': 134, 'ruot-nhu-dong': 119, 'hong-cau-cho-oxy': 131, 'than-khoe': 122, 'gau-bac-si-vay': 109, 'soc-ngu-gat': 140, 'soc-co-vu': 136, 'tho-nhay-mung': 100, 'vit-zit-nhay-mung': 110, 'virus-lo-lung': 143 };
const sprite = (name, cls = '', label = '') => `<span class="vh-nv ${cls}" style="--w:${SPRITE_W[name]};--nv:url(${MAP_DIR}nv-${name}.webp)" ${label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"'}></span>`;
/** Ô trong tờ đồ vật / cây cối (4 cột, 3 hàng) */
const DO = { ruong: 0, ruongMo: 1, thuyen: 2, may: 3, ca: 7, chai: 8, phao: 9, lua: 10, sanHo: 11 };
const tile = (sheet, n, cls = '', style = '') => `<span class="vh-do is-${sheet} ${cls}" style="--cx:${n % 4};--cy:${n >> 2};${style}" aria-hidden="true"></span>`;

/** Bạn đồng hành: [nhân vật, tên, số rương cần mở] */
const HEROES = [['tho-nhay-mung', 'Thỏ', 0], ['vit-zit-nhay-mung', 'Vịt', 1], ['soc-co-vu', 'Sóc', 3], ['gau-bac-si-vay', 'Gấu bác sĩ', 6], ['virus-lo-lung', 'Virus', 10]];
/** Rương đã mở, bạn đồng hành đang chọn, chỗ đang đứng trên bản đồ, máu quái */
const game = () => ({ hero: HEROES[0][0], open: [], ...docHoc('game', state.user?.uid) });
const saveGame = (g) => cat('game', g);
const heroNow = () => { const g = game(); return (HEROES.find(([f, , need]) => f === g.hero && g.open.length >= need) || HEROES[0])[0]; };

/** Bảng thưởng phủ cả màn hình. onButton(nút) trả về true thì bảng còn ở lại */
function showBox(label, html, onButton, onClose) {
    const box = document.createElement('div');
    box.className = 'vh-loot';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', label);
    box.innerHTML = `<div class="vh-loot-box">${html}</div>${Array.from({ length: 22 }, (_, i) => `<i style="--a:${i * 16.4}deg;--d:${(i % 5) * 0.07}s;--k:${i % 4}"></i>`).join('')}`;
    const back = document.activeElement;
    const close = () => { box.remove(); document.removeEventListener('keydown', onKey, true); back?.focus?.({ preventScroll: true }); onClose?.(); };
    const onKey = (e) => {
        if (e.key === 'Escape') close();
        else if (e.key === 'Enter' && document.activeElement === box) { e.preventDefault(); box.querySelector('button').click(); }
        else if (e.key === 'Tab') { e.preventDefault(); const all = [...box.querySelectorAll('button')]; all[(all.indexOf(document.activeElement) + 1) % all.length].focus(); }
    };
    box.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (b && !onButton?.(b, box)) close();
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(box);
    box.tabIndex = -1;
    box.focus({ preventScroll: true }); // Enter = bấm nút chính
}

/** Mở rương cuối chặng: ghi lại, trả về nội dung bảng thưởng */
function lootHtml(id) {
    const g = game();
    const had = g.open.includes(id);
    if (!had) g.open.push(id);
    const won = had ? null : HEROES.find(([, , need]) => need === g.open.length);
    if (won) Object.assign(g, { hero: won[0], heroAt: Date.now() });
    saveGame(g);
    const next = HEROES.find(([, , need]) => need > g.open.length);
    sfx('ruong');
    if (won) sfx('thuong', { after: 0.6 });
    return `${tile('do', DO.ruongMo, 'vh-loot-chest')}${won ? sprite(won[0], 'vh-loot-nv') : ''}
        <b>${won ? `${esc(won[1])} nhập đội!` : `Rương thứ ${g.open.length}!`}</b>
        <span>${won ? 'Bạn mới sẽ đi cùng trên bản đồ.' : next ? `Còn ${next[2] - g.open.length} rương nữa là có ${esc(next[1])}.` : 'Đã đủ mọi bạn đồng hành.'}</span>
        <button type="button">Đi tiếp</button>`;
}

function openChest(id) {
    if (game().open.includes(id)) return;
    const html = lootHtml(id);
    renderLibrary();
    showBox('Mở rương', html);
}

/** Các tập cùng chặng với v, và mã rương của chặng đó (khớp với questMap) */
const partOf = (v) => state.videos.filter((x) => x.lessonId === v.lessonId && x.chapter === v.chapter);
const chestOf = (v) => `${v.lessonId}/${v.chapter || ''}`;

/** Vừa xong một chặng, hoặc đủ mục tiêu ngày: ăn mừng ngay trên màn lướt, xong thì gọi after */
function showCheer(after) {
    const { v, part } = state.cheer;
    state.cheer = null;
    pauseActiveVideo();
    closeSheet();
    sfx('thuong');
    for (let i = 0; i < 3; i++) sfx('buoc', { after: 0.5 + i * 0.15, rate: 1 + i * 0.12 });
    const streak = currentStreak(state.retention, todayKey());
    const tileHtml = (n, label, cls) => `<li class="${cls}"><small>${label}</small><b>${n}</b></li>`;
    if (!v) {
        return showBox('Đủ mục tiêu hôm nay', `${sprite(heroNow(), 'vh-cheer-nv')}
            <b>Đủ ${DAILY_GOAL} tập hôm nay!</b>
            <ul class="vh-cheer-stats">${tileHtml(streak, 'Ngày liên tiếp', 'is-fire')}${tileHtml(state.retention.xp, 'Tổng XP', 'is-star')}</ul>
            <span>Nghỉ ở đây cũng được rồi. Mai quay lại để giữ chuỗi.</span>
            <button type="button">Học tiếp</button>`, null, after);
    }
    const eps = sortVideosCurriculum(state.videos.filter((x) => x.lessonId === v.lessonId));
    const parts = [...new Set(eps.map((x) => x.chapter || ''))];
    const seen = parts.map((c) => eps.filter((x) => (x.chapter || '') === c).every(isSeen));
    const whole = seen.every(Boolean);
    const at = parts.indexOf(v.chapter || '');
    showBox('Hoàn thành chặng', `${whole ? `<img class="vh-cheer-home" src="${MAP_DIR}the-gioi/dich-${theGioiOf(v.lessonId).ma}.webp" alt="">` : ''}${sprite(heroNow(), 'vh-cheer-nv')}
        <b>${whole ? 'Về đích cả bài!' : `Xong chặng ${at + 1}!`}</b>
        <span>${esc(whole ? v.lessonTitle : v.chapter || v.lessonTitle)}</span>
        ${parts.length > 1 ? `<ol class="vh-cheer-road" aria-label="${seen.filter(Boolean).length} trên ${parts.length} chặng">${seen.map((ok, i) => `<li class="${ok ? 'is-ok' : ''} ${i === at ? 'is-now' : ''}"></li>`).join('')}</ol>` : ''}
        <ul class="vh-cheer-stats">${tileHtml(`${part.length}/${part.length}`, 'Tập', 'is-ep')}${tileHtml(`${sumStars(part)}/${part.length * 3}`, 'Sao', 'is-star')}${tileHtml(streak, 'Chuỗi ngày', 'is-fire')}</ul>
        ${game().open.includes(chestOf(v)) ? '<button type="button">Học tiếp</button>' : `<button type="button" data-loot>${tile('do', DO.ruong)}Mở rương</button>`}`,
    (b, box) => {
        if (b.dataset.loot === undefined) return false;
        box.querySelector('.vh-loot-box').innerHTML = lootHtml(chestOf(v));
        box.focus({ preventScroll: true });
        return true;
    }, after);
}

const starsFor = (v) => starsOf(v, state.progressMap[v.id]);
const sumStars = (list) => list.reduce((n, v) => n + starsFor(v), 0);
const stars = (n, cls = '') => `<span class="vh-stars ${cls}" role="img" aria-label="${n} trên 3 sao">${[1, 2, 3].map((i) => `<i class="fas fa-star ${i <= n ? 'is-on' : ''}" aria-hidden="true"></i>`).join('')}</span>`;
const starCount = (list) => `<span class="vh-star-count"><i class="fas fa-star" aria-hidden="true"></i> ${sumStars(list)}/${list.length * 3}</span>`;

/** Vừa có thêm sao: bung ba sao ngay trên phim */
function popStars(stageEl, v, before, note = '') {
    const n = starsFor(v);
    if (ARM_LOCKED || !stageEl || n <= before) return;
    const el = document.createElement('div');
    el.className = 'vh-star-pop';
    for (let i = 0; i < n; i++) sfx('sao', { after: 0.08 + i * 0.14, rate: 2 ** (i * 4 / 12) });
    el.innerHTML = `<div>${stars(n)}${note ? `<p>${esc(note)}</p>` : ''}</div>`;
    stageEl.appendChild(el);
    setTimeout(() => el.remove(), note ? 2900 : 1900);
}

/** Tập nên học kế: bài vừa học còn dở thì tiếp bài đó, không thì tập đầu tiên chưa xem trong mục đang theo dõi */
function nextUp() {
    const mine = sortVideosCurriculum(pool());
    const at = (v) => state.progressMap[v.id]?.lastWatchedAt || 0;
    const last = mine.reduce((m, v) => (at(v) > (m ? at(m) : 0) ? v : m), null);
    const left = mine.filter((v) => !isSeen(v));
    return { v: left.find((v) => v.lessonId === last?.lessonId) || left[0], started: !!last };
}

/** Trạng thái đáng nói của một tập, không có gì thì để trống */
function noteOf(v) {
    const p = state.progressMap[v.id];
    const pct = Math.round((p?.maxWatchedRatio || 0) * 100);
    return isReviewDue(p) ? '<b class="is-due">Ôn hôm nay</b>' : !p?.completed && pct ? `<b class="is-part">Dở ${pct}%</b>` : state.fresh.has(v.id) && !p?.completed ? '<b class="is-new">Mới</b>' : '';
}

/** Một dòng tập trong kết quả tìm và danh sách cần ôn */
const episodeRow = (v) => `<button type="button" class="vh-row js-play-ep" data-lesson="${esc(v.lessonId)}" data-ep="${esc(v.id)}">
      <span class="vh-row-img">${cover(v)}</span>
      <span class="vh-row-txt"><span class="vh-row-title">${esc(v.title)}</span><span class="vh-row-meta">${esc(v.lessonTitle)}</span><span class="vh-row-meta">${stars(starsFor(v))}${noteOf(v)}</span></span>
    </button>`;

/** Nút duy nhất nổi ở đáy: việc nên làm kế tiếp */
function paintGo(v, started) {
    $('#vh-go').innerHTML = v ? `<button type="button" class="js-play-ep" data-lesson="${esc(v.lessonId)}" data-ep="${esc(v.id)}">
        ${cover(v)}<span><b>${started ? 'Học tiếp' : 'Bắt đầu'}: tập ${v.episodeOrder}</b><span>${esc(v.title)}</span></span><i class="fas fa-play" aria-hidden="true"></i></button>` : '';
}

/** Trang ngoài là biển đảo: mỗi trại một đảo, mỗi bài một ghim. Bấm ghim thì mở đường đi của bài đó */
function renderLibrary() {
    const nav = nextUp();
    if (!state.lib) {
        try { state.lib = JSON.parse(localStorage.getItem(LIB_KEY)); } catch (_) {}
        if (!KHUNG[state.lib?.nam]) state.lib = nav.v ? { nam: nav.v.nam, mon: nav.v.mon } : { nam: 'Y4', mon: 'Nhi' };
    }
    const lib = state.lib;
    const count = {};
    for (const v of state.videos) if (v.nam === lib.nam) count[v.mon] = (count[v.mon] || 0) + 1;
    const subjects = [...new Set([...KHUNG[lib.nam], ...Object.keys(count)])];
    if (!subjects.includes(lib.mon)) lib.mon = Object.keys(count)[0] || subjects[0] || '';
    const here = sortVideosCurriculum(state.videos).filter((v) => v.nam === lib.nam && v.mon === lib.mon);
    const list = $('#vh-library-list');
    const words = bare(state.libQuery).split(/\s+/).filter(Boolean);
    const page = state.libOpen;
    $('#vh-lib-home').hidden = !!page;
    $('#vh-team').hidden = !!page || words.length > 0;
    queueMusic();
    if (page) return renderLessonPage(list, page);

    paintGo(words.length ? null : nav.v, nav.started);
    paintPicker(subjects, count, here);
    paintTeam();

    if (words.length) {
        const found = sortVideosCurriculum(state.videos).filter((v) => { const t = bare(`${v.title} ${v.lessonTitle} ${v.chapter || ''} ${v.trai} ${v.mon}`); return words.every((w) => t.includes(w)); });
        list.innerHTML = found.length ? `<p class="vh-count">${found.length} tập</p><div class="vh-rows">${found.map(episodeRow).join('')}</div>` : '<p class="vh-none">Không tìm thấy tập nào</p>';
        return;
    }
    const due = pool().filter((v) => isReviewDue(state.progressMap[v.id])).length;
    const dueBtn = due ? `<button type="button" class="vh-due" data-open="due"><i class="fas fa-brain" aria-hidden="true"></i><span><b>${due} tập</b> cần ôn hôm nay</span><i class="fas fa-chevron-right" aria-hidden="true"></i></button>` : '';
    if (!here.length) {
        const name = lib.mon || lib.nam;
        list.innerHTML = `${dueBtn}<div class="vh-isle is-empty" style="--dao:url(${MAP_DIR}dao-ngu.webp)">${sprite('soc-ngu-gat', 'vh-isle-pet')}<b>Đảo ${esc(name)} chưa có phim</b><p>Theo dõi trước, có phim mới là lên luồng.</p>${followBtn(lib.mon ? `${lib.nam}/${lib.mon}` : lib.nam, `Theo dõi ${name}`)}</div>`;
        return;
    }
    const pin = (eps) => {
        const got = sumStars(eps);
        const fresh = eps.some((v) => state.fresh.has(v.id) && !isSeen(v));
        return `<button type="button" class="vh-pin" data-open="${esc(eps[0].lessonId)}">
            <span class="vh-pin-img" style="--p:${Math.round((got / (eps.length * 3)) * 100)}%">${cover(eps.find((v) => !isSeen(v)) || eps[0])}
              ${eps[0].lessonId === nav.v?.lessonId ? sprite(heroNow(), 'vh-me', 'Bạn đang ở đây') : ''}${fresh ? '<em>Mới</em>' : ''}${!ARM_LOCKED && isFollowed(state.follows, lessonPath(eps[0])) ? '<i class="fas fa-check" role="img" aria-label="Đang theo dõi"></i>' : ''}</span>
            <span class="vh-pin-name">${esc(eps[0].lessonTitle)}</span>${starCount(eps)}
          </button>`;
    };
    const nearby = [DO.thuyen, DO.ca, DO.phao, DO.sanHo, DO.chai];
    list.innerHTML = `${dueBtn}<div class="vh-sea">${[0, 1, 2].map((i) => tile('do', DO.may, 'vh-cloud', `--i:${i}`)).join('')}${[...new Set(here.map((v) => v.trai))].map((trai, k) => {
        const inWard = here.filter((v) => v.trai === trai);
        const ids = [...new Set(inWard.map((v) => v.lessonId))];
        const [, pet, dao] = artOf(trai);
        return `<section class="vh-isle" data-trai="${esc(trai)}" style="--n:${k};--dao:url(${MAP_DIR}${dao}.webp)">
            ${sprite(pet, 'vh-isle-pet')}${tile('do', nearby[k % nearby.length], 'vh-float')}
            <div class="vh-isle-head"><h3>${esc(trai)}</h3>${followBtn(`${lib.nam}/${lib.mon}/${trai}`, 'Theo dõi')}</div>
            <div class="vh-pins">${ids.map((id) => pin(inWard.filter((v) => v.lessonId === id))).join('')}</div>
          </section>`;
    }).join('')}</div>`;
}

/** Bảng chọn năm, môn và các mục đang theo dõi: bình thường gập lại thành một dòng "Nhi Y4" */
function paintPicker(subjects, count, here) {
    const { nam, mon } = state.lib;
    $('#vh-pick-btn').innerHTML = `<span>${esc(mon ? `${mon} ${nam}` : nam)}</span><i class="fas fa-chevron-down" aria-hidden="true"></i>`;
    $('#vh-total').innerHTML = here.length ? starCount(here) : '';
    const names = Object.fromEntries(state.videos.map((v) => [v.lessonId, v.lessonTitle]));
    const label = (path) => {
        const [y, m, trai, bai, phan] = path.split('/');
        return phan || names[bai] || bai || trai || (m ? `${m} ${y}` : y);
    };
    $('#vh-picker').innerHTML = `
      <div class="vh-seg vh-years" role="group" aria-label="Năm học">${Object.keys(KHUNG).map((y) => `<button type="button" data-year="${y}" aria-pressed="${y === nam}" class="${y === nam ? 'is-on' : ''} ${state.videos.some((v) => v.nam === y) ? '' : 'is-empty'}">${y}</button>`).join('')}</div>
      ${subjects.length ? subjects.map((m) => `<div class="vh-pick-row"><button type="button" class="${m === mon ? 'is-on' : ''}" data-subject="${esc(m)}" aria-pressed="${m === mon}"><b>${esc(m)}</b><span>${count[m] ? `${count[m]} tập` : 'Chưa có phim'}</span></button>${followBtn(`${nam}/${m}`, 'Theo dõi')}</div>`).join('') : `<div class="vh-pick-row"><button type="button" disabled><b>${nam}</b><span>Chưa có phim</span></button>${followBtn(nam, 'Theo dõi')}</div>`}
      ${state.follows.length && !ARM_LOCKED ? `<div class="vh-pick-follow"><span>Đang theo dõi</span>${state.follows.map((p) => `<button type="button" data-unfollow="${esc(p)}" aria-label="Bỏ theo dõi ${esc(label(p))}"><span>${esc(label(p))}</span><i class="fas fa-times" aria-hidden="true"></i></button>`).join('')}${state.follows.length > 1 ? '<button type="button" class="is-clear" data-unfollow="">Bỏ hết</button>' : ''}</div>` : ''}${homeLink}`;
}

/** Trang riêng của một bài: đường đi qua từng chặng (phần), mỗi tập một trạm có sao. 'due' = danh sách cần ôn */
function renderLessonPage(list, id) {
    const back = (label) => `<button type="button" class="vh-back" data-close><i class="fas fa-chevron-left" aria-hidden="true"></i> ${esc(label)}</button>`;
    if (id === 'due') {
        const due = pool().filter((v) => isReviewDue(state.progressMap[v.id])).sort((a, b) => state.progressMap[a.id].dueAt - state.progressMap[b.id].dueAt);
        paintGo(null);
        list.innerHTML = `${back('Bản đồ')}<h2 class="vh-page-title">Cần ôn hôm nay</h2>${due.length ? `<div class="vh-rows">${due.map(episodeRow).join('')}</div>` : '<p class="vh-none">Ôn xong hết rồi</p>'}`;
        return;
    }
    const eps = sortVideosCurriculum(state.videos).filter((v) => v.lessonId === id);
    if (!eps.length) { state.libOpen = null; return renderLibrary(); }
    const cur = eps.findIndex((v) => !isSeen(v));
    paintGo(eps[Math.max(0, cur)], cur !== 0);
    list.innerHTML = `${back('Bản đồ')}
      <div class="vh-lesson-page">
        <header class="vh-lesson-top">
          ${sprite(artOf(eps[0].trai)[1])}
          <div><small class="vh-world">${esc(theGioiOf(id).ten)}</small><h2 class="vh-page-title">${esc(eps[0].lessonTitle)}</h2>
          <div class="vh-lesson-acts">${starCount(eps)}${followBtn(lessonPath(eps[0]), 'Theo dõi')}</div>
          <p class="vh-star-rule">Xem hết <b>1 sao</b>, đúng nửa số câu <b>2 sao</b>, đúng hết <b>3 sao</b></p></div>
          ${sidePanel(eps, cur)}
        </header>
        ${questMap(eps, cur)}
      </div>`;
    walkHero(list, id, cur);
    watchFoes(list, eps);
}

/** Vừa học xong tập nào thì bạn đồng hành nhảy từng trạm tới tập kế, ngay lần mở bản đồ đầu tiên sau đó */
function walkHero(list, id, cur) {
    if (state.activeTab !== 'library' || cur < 0) return;
    const g = game();
    const last = g.at?.[id];
    if (last === cur) return;
    saveGame({ ...g, at: { ...g.at, [id]: cur } });
    const me = list.querySelector('.vh-stop.is-now > .vh-me');
    if (!(last < cur) || !me || CALM.matches) return;
    const spots = [...list.querySelectorAll('.vh-stop .vh-stop-img')].slice(Math.max(last, cur - 4), cur + 1).map((x) => x.getBoundingClientRect());
    const end = spots[spots.length - 1];
    const at = spots.map((b) => [b.left - end.left, b.top - end.top]);
    const frames = at.flatMap(([x, y], i) => {
        const next = at[i + 1];
        const stand = { transform: `translate(${x}px, ${y}px)`, easing: 'cubic-bezier(0.3, 0, 0.7, 1)' };
        return next ? [stand, { transform: `translate(${(x + next[0]) / 2}px, ${Math.min(y, next[1]) - 34}px)`, easing: 'cubic-bezier(0.3, 0, 0.8, 1)' }] : [stand];
    });
    const HOP = 0.46;
    me.animate(frames, { duration: (at.length - 1) * HOP * 1000, delay: 450, fill: 'backwards' });
    for (let i = 1; i < at.length; i++) sfx('nay', { after: 0.45 + (i - 1) * HOP, rate: 1 + i * 0.06, vol: 0.7 });
    sfx('sao', { after: 0.45 + (at.length - 1) * HOP });
}

/* ---------- Thế giới của từng bài: quái canh rương, trùm giữ đích (cấu hình ở the-gioi.js) ---------- */
const TG_DIR = `${MAP_DIR}the-gioi/`;
/** Dải khung của quái, chỉ tải khi cuộn tới gần */
const quaiImg = (ma, cls = '') => {
    const [w, h, n] = KHO_QUAI[ma];
    return `<span class="vh-quai ${cls}" style="--w:${w};--ch:${h};--n:${n}" aria-hidden="true"><img src="${TG_DIR}quai-${ma}.webp" alt="" loading="lazy" decoding="async"></span>`;
};
const LOI_QUAI = ['Rương này của tui, đừng có mơ!', 'Lướt tiếp đi, đừng dừng lại học nha.', 'Hù! Sợ chưa?', 'Tui canh đây từ sáng, mỏi chân ghê.', 'Coi phim xong là quên liền, tui biết mà.', 'Đánh nhẹ thôi, tui mới làm tóc.', 'Bữa nay nghỉ đi, mai hãy học.'];

/** Mọi con quái của một bài. mat = số nhát đã trúng, max = tổng máu. Quái chặng: mỗi tập xem hết là một nhát. Trùm: mỗi câu giải đúng là một nhát */
function foesOf(eps) {
    const tg = theGioiOf(eps[0].lessonId);
    const parts = [...new Set(eps.map((v) => v.chapter))].map((c) => eps.filter((v) => v.chapter === c));
    const foes = parts.map((c, i) => {
        const ma = tg.quai[i % tg.quai.length];
        return { id: chestOf(c[0]), ma, ten: QUAI[ma], loi: LOI_QUAI[(i * 3 + eps.length) % LOI_QUAI.length], mat: c.filter(isSeen).length, max: c.length, eps: c };
    });
    const cau = eps.reduce((n, v) => { const c = countSolved(v, state.progressMap[v.id]); return [n[0] + c.solved, n[1] + c.total]; }, [0, 0]);
    const hoi = quizOn() && cau[1] > 0; // nhánh không có câu hỏi: trùm mất máu theo số tập
    const [ma, ten, loi] = tg.trum;
    foes.push({ id: `${eps[0].lessonId}//trum`, ma: `trum-${ma}`, ten, loi, trum: true, hoi, mat: hoi ? cau[0] : eps.filter(isSeen).length, max: hoi ? cau[1] : eps.length, eps });
    return foes;
}

/** Quái đứng trên bản đồ với máu của lần nhìn trước; nhát mới đánh ra khi cuộn tới nơi (watchFoes) */
function foeHtml(f, style) {
    const cu = Math.min(game().hit?.[f.id] || 0, f.mat);
    const thua = cu >= f.max;
    return `<button type="button" class="vh-foe ${f.trum ? 'is-trum' : ''} ${thua ? 'is-thua' : ''}" style="${style}" data-foe="${esc(f.id)}" data-cu="${cu}" data-mat="${f.mat}" data-max="${f.max}">
        <span class="vh-foe-nv">${thua ? foeDown(f) : quaiImg(f.ma)}</span>
        <span class="vh-foe-bar" style="--p:${1 - cu / f.max}"><i></i></span><b>${esc(f.ten)}</b><small>${foeNote(f, cu)}</small>
      </button>`;
}
const foeDown = (f) => (KHO_QUAI[`${f.ma}-nhot`] ? quaiImg(`${f.ma}-nhot`) : `${quaiImg(f.ma, 'is-xiu')}<span class="${f.trum ? 'vh-co' : 'vh-long'}" aria-hidden="true"></span>`);
const foeNote = (f, mat) => (mat >= f.max ? (f.trum ? 'Đã đầu hàng' : 'Đã bị nhốt') : `Còn ${f.max - mat} ${f.trum && f.hoi ? 'câu' : 'tập'}`);

let foeEye = null;
let dongEye = null; // cảnh trong tầm nhìn thì cho động đậy
function watchFoes(list, eps) {
    dongEye?.disconnect();
    dongEye = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('is-dong', e.isIntersecting)), { root: libScroll });
    list.querySelectorAll('.vh-lats > div, .vh-tree').forEach((el) => dongEye.observe(el));
    foeEye?.disconnect();
    const foes = foesOf(eps);
    foeEye = new IntersectionObserver((es) => es.forEach((e) => {
        if (!e.isIntersecting) return;
        foeEye.unobserve(e.target);
        setTimeout(() => e.target.isConnected && strikeFoe(e.target, foes.find((f) => f.id === e.target.dataset.foe)), 450);
    }), { root: libScroll, threshold: 0.7 });
    list.querySelectorAll('.vh-foe').forEach((el) => { if (Number(el.dataset.mat) > Number(el.dataset.cu)) foeEye.observe(el); });
}

/** Trả đòn: sao bay tới, quái giật, máu tụt; hết máu thì bị nhốt */
async function strikeFoe(el, f) {
    const cu = Number(el.dataset.cu);
    if (state.activeTab !== 'library' || !f || f.mat <= cu) return;
    const g = game();
    saveGame({ ...g, hit: { ...g.hit, [f.id]: f.mat } });
    el.dataset.cu = f.mat;
    const nv = el.querySelector('.vh-foe-nv');
    const nhat = Math.min(3, f.mat - cu);
    for (let i = 1; i <= nhat; i++) {
        const con = Math.round(cu + ((f.mat - cu) * i) / nhat);
        if (!CALM.matches) {
            const sao = document.createElement('i');
            sao.className = 'vh-shot';
            el.append(sao);
            sfx('luot', { rate: 1 + i * 0.12, vol: 0.6 });
            await sao.animate([{ transform: `translate(${i % 2 ? -150 : 150}px, 120px) scale(0.6)` }, { transform: 'translate(0, 0) rotate(540deg) scale(1.5)' }], { duration: 340, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' }).finished.catch(() => {});
            sao.remove();
            if (!el.isConnected) return;
            sfx('dung', { rate: 0.8 + i * 0.15, vol: 0.7 });
            burst(nv, 5);
            nv.animate([{ translate: '0 0', filter: 'brightness(1)' }, { translate: '10px -6px', rotate: '7deg', filter: 'brightness(1.9)', offset: 0.2 }, { translate: '-7px 0', rotate: '-5deg', offset: 0.55 }, { translate: '0 0', filter: 'brightness(1)' }], { duration: 360 });
        }
        el.querySelector('.vh-foe-bar').style.setProperty('--p', 1 - con / f.max);
        el.querySelector('small').textContent = foeNote(f, con);
        if (!CALM.matches) await new Promise((r) => setTimeout(r, 330));
    }
    if (f.mat < f.max || !el.isConnected) return;
    nv.innerHTML = foeDown(f);
    el.classList.add('is-thua');
    sfx('thuong');
    burst(nv, f.trum ? 60 : 26);
    if (!CALM.matches) nv.animate([{ scale: '1.5', translate: '0 -46px' }, { scale: '1', translate: '0 0' }], { duration: 620, easing: SPRING });
    paintTeam();
}

/** Chạm quái: thẻ quái hiện ra, còn bao nhiêu máu, đánh bằng cách nào, bấm là vào đúng tập đó */
function openFoe(id) {
    const eps = sortVideosCurriculum(state.videos).filter((v) => v.lessonId === state.libOpen);
    const f = eps.length && foesOf(eps).find((x) => x.id === id);
    if (!f) return;
    const thua = f.mat >= f.max;
    const conCau = (v) => { const c = countSolved(v, state.progressMap[v.id]); return c.solved < c.total; };
    const toi = thua ? null : f.trum && f.hoi ? f.eps.find((v) => isSeen(v) && conCau(v)) || f.eps.find(conCau) : f.eps.find((v) => !isSeen(v));
    const vaoCau = f.trum && f.hoi && toi && isSeen(toi);
    sfx('nay', { rate: f.trum ? 0.6 : 1.1 });
    showBox(f.ten, `<span class="vh-foe-nv is-the">${thua ? foeDown(f) : quaiImg(f.ma)}</span>
        <b>${esc(f.ten)}</b>
        <span class="vh-foe-bar is-the" style="--p:${1 - f.mat / f.max}"><i></i><em>${f.max - f.mat}/${f.max}</em></span>
        <span class="vh-foe-loi">${esc(thua ? (f.trum ? 'Ta chịu thua. Ngươi nhớ bài thật rồi.' : 'Thả tui ra đi, tui hứa ngoan mà!') : f.loi)}</span>
        <span>${thua ? 'Lâu lâu ôn lại để nó khỏi sổng ra.' : f.trum && f.hoi ? 'Mỗi câu trả lời đúng là một nhát.' : 'Mỗi tập xem hết là một nhát.'}</span>
        ${toi ? `<button type="button" data-danh="${esc(toi.id)}">${vaoCau ? 'Trả lời câu hỏi' : `Đánh bằng tập ${toi.episodeOrder}`}</button><button type="button" class="is-phu">Để sau</button>` : '<button type="button">Đóng</button>'}`,
    (b) => {
        if (!b.dataset.danh) return false;
        switchTab('feed', b.getBoundingClientRect());
        renderFeed({ lessonFilter: toi.lessonId, startVideoId: toi.id });
        if (vaoCau) setTimeout(() => { const s = state.feed[state.activeSlotIdx]; const ref = s?.video.id === toi.id && state.slideRefs.get(s.slotKey); if (ref && state.activeTab === 'feed') openEndCard(ref); }, 700);
        return false;
    });
    document.querySelector('.vh-loot:last-of-type')?.classList.add('is-foe');
}

/** Máy tính: bản đồ trải hết màn hình, bìa và quái to hơn, thêm cảnh ở nửa trống. Đổi cỡ cửa sổ thì vẽ lại */
const RONG = matchMedia('(min-width: 1180px)');
RONG.addEventListener('change', () => { if (state.libOpen) renderLibrary(); });

/** Bảng bên trái trên máy tính: trùm của bài và danh sách chặng, bấm là cuộn tới chặng đó */
function sidePanel(eps, cur) {
    const foes = foesOf(eps);
    const trum = foes.pop();
    const mat = Math.min(trum.mat, trum.max);
    return `<div class="vh-bang"><button type="button" class="vh-bang-trum" data-foe="${esc(trum.id)}">${trum.mat >= trum.max ? foeDown(trum) : quaiImg(trum.ma)}<span><b>${esc(trum.ten)}</b><span class="vh-foe-bar" style="--p:${1 - mat / trum.max}"><i></i></span><small>${foeNote(trum, mat)}</small></span></button>
        <ol class="vh-bang-chang">${foes.map((f, i) => `<li><button type="button" data-chang="${i}" class="${f.eps.includes(eps[cur]) ? 'is-on' : ''}">${f.mat >= f.max ? foeDown(f) : quaiImg(f.ma)}<span><b>${esc(f.eps[0].chapter || 'Các tập')}</b><small>${f.mat >= f.max ? 'Đã hạ' : `${f.mat}/${f.max} tập`}</small></span></button></li>`).join('')}</ol></div>`;
}

/** Rải viên lát cách đều dọc đường cong; bỏ những viên nằm khuất sau hình bìa */
function raiLat(tg, all, walked, to, stops, W) {
    const dai = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    let xong = -1;
    if (walked) { dai.setAttribute('d', duongDi(tg.kieu, walked)); xong = dai.getTotalLength(); }
    dai.setAttribute('d', duongDi(tg.kieu, all));
    const co = to ? 56 : 36;
    const cach = co * (tg.quay ? 0.9 : 1.12);
    const tong = dai.getTotalLength();
    const khuat = to ? 58 : 36;
    const KHUC = 500; // gom viên theo từng khúc cao 500px để chỉ khúc đang thấy mới nhấp nhô
    const khuc = [];
    for (let i = 1; i * cach < tong; i++) {
        const p = dai.getPointAtLength(i * cach);
        if (stops.some((s) => Math.abs(s.x - p.x) < khuat && Math.abs(s.y - p.y) < khuat)) continue;
        const sang = i * cach <= xong;
        let goc = 0;
        if (tg.quay) { const q = dai.getPointAtLength(Math.min(tong, i * cach + 3)); goc = Math.atan2(q.y - p.y, q.x - p.x) * 57.3 - 90; }
        const n = Math.floor(p.y / KHUC);
        khuc[n] = `${khuc[n] || ''}<i style="left:${((p.x / W) * 100).toFixed(2)}%;top:${(p.y - n * KHUC).toFixed(0)}px;--k:${i % 13};--o:${sang ? 2 : i % 2}${goc ? `;rotate:${goc.toFixed(0)}deg` : ''}"${sang ? ' class="is-sang"' : ''}></i>`;
    }
    return khuc.map((h, n) => `<div style="top:${n * KHUC}px;height:${KHUC}px">${h}</div>`).join('');
}

/** Cả bản đồ của một bài. Kiểu đường, nền, cảnh, quái lấy từ thế giới của bài */
function questMap(eps, cur) {
    const tg = theGioiOf(eps[0].lessonId);
    const parts = [];
    for (const v of eps) {
        if (!parts.length || parts[parts.length - 1][0].chapter !== v.chapter) parts.push([]);
        parts[parts.length - 1].push(v);
    }
    const to = RONG.matches;
    const D = to ? { dau: 250, buoc: 1.66, ruong: 74, sau: 170, quai: 142, mon: 128, trum: 262, cuoi: 700 } : { dau: 196, buoc: 1.24, ruong: 34, sau: 108, quai: 92, mon: 88, trum: 214, cuoi: 512 };
    const foes = foesOf(eps);
    const stops = [], chests = [], trail = []; // trail: mọi điểm con đường đi qua, kể cả rương
    const opened = game().open;
    let mon = 0; // món cảnh kế tiếp trong tờ 12 món
    const canh = (style) => `<span class="vh-do vh-tree" style="--cx:${mon % 4};--cy:${(mon++ % 12) >> 2};--to:url(${TG_DIR}do-${tg.ma}.webp);${style}" aria-hidden="true"></span>`;
    let y = to ? 60 : 0, them = ''; // máy tính: chừa chỗ cho thanh trên
    const dinh = []; // mép trên của từng chặng
    const lands = parts.map((c, i) => {
        const top = i ? y : 0;
        dinh.push(y);
        y += D.dau;
        for (const v of c) { const stop = { v, x: tg.x[stops.length % tg.x.length], y }; stops.push(stop); trail.push(stop); y += tg.buoc * D.buoc; }
        y += D.ruong;
        const chest = { x: 50, y, id: chestOf(c[0]), left: c.filter((v) => !isSeen(v)).length };
        chests.push(chest); trail.push(chest);
        const phai = i % 2 === 0; // quái đứng một bên rương, cảnh lớn bên kia
        them += foeHtml(foes[i], `top:${y - D.quai}px;${phai ? 'right' : 'left'}:${to ? 14 : 2}%`) + canh(`--s:${D.mon}px;top:${y - D.mon * 0.55}px;${phai ? 'left' : 'right'}:${to ? 16 : 3}%`);
        y += D.sau;
        return `<section class="vh-land" style="--dat:url(${TG_DIR}nen-${tg.ma}-${i % 2 ? 'b' : 'a'}.webp);top:${top}px;height:${y - top + 60}px"></section>`;
    }).join('');
    const bien = parts.map((c, i) => {
        const n = Math.floor(sumStars(c) / c.length); // đủ ba sao khi mọi tập trong chặng đều ba sao
        return `<div class="vh-sign ${n === 3 ? 'is-full' : ''}" style="top:${dinh[i] + 34}px"><span><small>Chặng ${i + 1}</small><b>${esc(c[0].chapter || 'Các tập')}</b></span>${stars(n, 'is-big')}${c[0].chapter ? followBtn(c[0].path) : ''}</div>`;
    }).join('');
    const end = { x: 50, y: y + 250 };
    const height = y + D.cuoi;
    const all = [...trail, end];
    const walked = cur < 0 ? all : trail.slice(0, trail.indexOf(stops[cur]) + 1);
    // Bề ngang bản đồ lúc này, để đường cong đúng tỉ lệ; viên lát đặt theo % nên đổi cỡ cửa sổ vẫn khớp trạm
    const W = to ? Math.min(1200, libScroll.clientWidth - 356) : Math.min(640, libScroll.clientWidth - 32) + 32;
    const px = (pts) => pts.map((p) => ({ x: (p.x * W) / 100, y: p.y }));
    const lat = raiLat(tg, px(all), walked.length > 1 ? px(walked) : null, to, stops.map((p) => ({ x: (p.x * W) / 100, y: p.y })), W);
    const full = sumStars(eps) === eps.length * 3;
    const trum = foes[foes.length - 1];
    return `<div class="vh-quest is-${tg.ma}" style="height:${height}px">
        ${lands}
        <section class="vh-land is-goal" style="--dat:url(${TG_DIR}nen-${tg.ma}-${parts.length % 2 ? 'b' : 'a'}.webp);top:${y}px;height:${height - y}px"></section>
        <div class="vh-khi is-${tg.khi[0]}" aria-hidden="true">${Array.from({ length: to ? 10 : 6 }, (_, i) => `<i style="--i:${i * 2};--k:${(i * 7) % 12};--m:${tg.khi[1 + (i % (tg.khi.length - 1))]}"></i>`).join('')}</div>
        <div class="vh-quest-in">${bien}
        <svg viewBox="0 0 ${W} ${height}" preserveAspectRatio="none" aria-hidden="true"><path class="vh-loi" d="${duongDi(tg.kieu, px(all))}"/></svg>
        <div class="vh-lats" style="--lat:url(${TG_DIR}lat-${tg.ma}.webp)" aria-hidden="true">${lat}</div>
        ${to ? stops.map(({ x, y: at }, i) => canh(`--s:${[118, 96, 132][i % 3]}px;top:${at - 62}px;${x < 50 ? 'right' : 'left'}:${[3, 11, 6][i % 3]}%`)).join('') : ''}
        ${chests.map((c) => {
            const done = opened.includes(c.id);
            const ready = !done && !c.left;
            return `<button type="button" class="vh-chest ${ready ? 'is-ready' : ''}" style="top:${c.y - 46}px" ${ready ? `data-chest="${esc(c.id)}"` : 'disabled'}>${tile('do', done ? DO.ruongMo : DO.ruong)}<b>${done ? 'Đã mở' : ready ? 'Mở rương!' : `Còn ${c.left} tập`}</b></button>`;
        }).join('')}
        ${them}
        ${stops.map(({ v, x, y: at }, i) => {
            const left = x < 50;
            const won = countSolved(v, state.progressMap[v.id]);
            return `<button type="button" class="vh-stop js-play-ep ${i === cur ? 'is-now' : ''} ${isSeen(v) ? 'is-seen' : ''} ${left ? '' : 'is-right'}" style="top:${at - 66}px;--x:${left ? x : 100 - x}%" data-lesson="${esc(v.lessonId)}" data-ep="${esc(v.id)}">
              <span class="vh-stop-img">${cover(v)}<i>${v.episodeOrder}</i>${won.total && won.solved === won.total && quizOn() ? `<img class="vh-stop-pet" src="${STICKER_DIR}${stickerOf(v)[0]}.webp" alt="${esc(stickerOf(v)[1])}">` : ''}</span>
              ${i === cur ? sprite(heroNow(), 'vh-me', 'Bạn đang ở đây') : ''}
              <span class="vh-stop-txt"><b><span>${esc(v.title)}</span></b><span>${stars(starsFor(v))}${noteOf(v)}</span></span>
            </button>`;
        }).join('')}
        <div class="vh-goal" style="top:${y + 40}px"><img class="vh-goal-home" src="${TG_DIR}dich-${tg.ma}.webp" alt="" loading="lazy"><b>${full ? 'Trọn vẹn 3 sao mọi trạm!' : cur < 0 ? 'Đã về đích, còn sao để gom' : 'Đích đến'}</b></div>
        ${foeHtml(trum, `top:${y + D.trum}px`)}
        ${to ? canh(`--s:150px;top:${y + 170}px;left:10%`) + canh(`--s:150px;top:${y + 130}px;right:9%`) + canh(`--s:130px;top:${y + 410}px;left:17%`) + canh(`--s:130px;top:${y + 380}px;right:17%`) : canh(`--s:82px;top:${end.y + 84}px;left:2%`) + canh(`--s:82px;top:${end.y + 100}px;right:2%`)}
      </div></div>`;
}

/** Sổ quái: những con đã hạ ở mọi bài */
function foeBook() {
    const bai = [...new Set(state.videos.map((v) => v.lessonId))].flatMap((id) => foesOf(sortVideosCurriculum(state.videos).filter((v) => v.lessonId === id)));
    const thua = bai.filter((f) => f.mat >= f.max);
    const loai = [...new Map(thua.map((f) => [f.ma, f])).values()].sort((a, b) => !!b.trum - !!a.trum);
    return `<div class="vh-team vh-so"><b>Sổ quái ${thua.length}/${bai.length}</b><span>${thua.length ? 'Những con bạn đã hạ' : 'Xem hết một chặng là nhốt được con quái canh rương'}</span>
        <div>${loai.map((f) => `<span class="vh-so-o">${foeDown(f)}<small>${esc(f.ten)}</small></span>`).join('')}</div></div>`;
}

/** Đội bạn sưu tầm, cuối trang */
function paintTeam() {
    const team = new Set(state.videos.filter((v) => { const c = countSolved(v, state.progressMap[v.id]); return c.total && c.solved === c.total; }).map((v) => stickerOf(v)[0]));
    const g = game();
    const now = heroNow();
    $('#vh-team').innerHTML = `<div class="vh-team vh-heroes"><b>Bạn đồng hành</b><span>Xem hết một chặng là được mở rương, gom rương để có bạn mới</span>
        <div>${HEROES.map(([f, n, need]) => { const has = g.open.length >= need; return `<button type="button" data-hero="${f}" aria-pressed="${f === now}" class="${f === now ? 'is-on' : ''}" ${has ? '' : 'disabled'}>${sprite(f, has ? '' : 'is-off')}<small>${has ? esc(n) : `${need} rương`}</small></button>`; }).join('')}</div>
      </div>${foeBook()}` + (quizOn() ? `<div class="vh-team">
        <b>Đội của bạn ${team.size}/${STICKERS.length}</b><span>Giải hết câu của một tập là có thêm một bạn</span>
        <div>${STICKERS.map(([f, n]) => `<img src="${STICKER_DIR}${f}.webp" alt="${team.has(f) ? esc(n) : 'Chưa có'}" title="${team.has(f) ? esc(n) : 'Chưa có'}" loading="lazy" class="${team.has(f) ? '' : 'is-off'}">`).join('')}</div>
      </div>` : '');
}

const libScroll = $('#view-library .vh-page-scroll');
/** Mỗi đảo một bài nhạc: lướt tới đảo nào thì nhạc đảo đó, mở bài ra thì nghe tiếp. Lướt ngang qua nhanh thì không đổi */
let musicTimer = 0;
function queueMusic(ms = 0) {
    clearTimeout(musicTimer);
    musicTimer = setTimeout(() => {
        if (state.activeTab !== 'library') return; // đang xem phim: không có nhạc nền
        const lesson = state.libOpen && state.videos.find((v) => v.lessonId === state.libOpen);
        const far = (el) => { const b = el.getBoundingClientRect(); return Math.abs(b.top + b.height / 2 - innerHeight / 2); };
        // Máy tính xếp đảo hai cột: rê chuột tới đảo nào thì nghe đảo đó
        const isle = (MOUSE.matches && document.querySelector('#view-library .vh-isle:hover')) || [...document.querySelectorAll('#view-library .vh-isle')].sort((a, b) => far(a) - far(b))[0];
        music(artOf(lesson ? lesson.trai : isle?.dataset.trai || '')[3]);
    }, ms);
}
const MOUSE = matchMedia('(hover: hover)');
libScroll.addEventListener('scroll', () => { if (!state.libOpen) queueMusic(500); }, { passive: true });
libScroll.addEventListener('pointerover', (e) => { if (MOUSE.matches && !state.libOpen && e.target.closest('.vh-isle')) queueMusic(500); });

let libTop = 0; // mở bài rồi quay ra: về đúng chỗ đang xem
/** Bản đồ hiện ra: cả khung phóng nhẹ từ chỗ vừa bấm. Chỉ dùng transform nên máy yếu vẫn mượt */
function enterMap(kind, x = innerWidth / 2, y = innerHeight / 2) {
    if (CALM.matches) return;
    if (kind === 'vh-enter') {
        libScroll.classList.add(kind); // đảo nảy lên lần lượt
        setTimeout(() => libScroll.classList.remove(kind), 1100);
        return;
    }
    // Vòng tròn mở ra từ chỗ vừa chạm, như qua màn trong game
    libScroll.style.transformOrigin = `${x}px ${y}px`;
    const from = kind === 'vao' ? 1.18 : 0.9;
    libScroll.animate([{ clipPath: `circle(0px at ${x}px ${y}px)`, transform: `scale(${from})` }, { clipPath: `circle(${Math.hypot(innerWidth, innerHeight)}px at ${x}px ${y}px)`, transform: 'none' }], { duration: 520, easing: 'cubic-bezier(0.45, 0.05, 0.25, 1)' });
}

function openLesson(id, e = null) {
    libTop = libScroll.scrollTop;
    state.libOpen = id;
    history.pushState({ vhLesson: id }, '');
    renderLibrary();
    // Mở ra là thấy ngay trạm đang học
    const now = $('#view-library .vh-stop.is-now');
    libScroll.scrollTop = now && now.previousElementSibling?.matches('.vh-stop') ? now.getBoundingClientRect().top + libScroll.scrollTop - innerHeight * 0.42 : 0;
    enterMap('vao', e?.clientX || undefined, e?.clientY || undefined);
}
function closeLessonPage() {
    state.libOpen = null;
    renderLibrary();
    libScroll.scrollTop = libTop;
    enterMap('ra');
}
/** Chạm nhân vật, thuyền, cây thì chúng nhảy; chạm mặt biển thì có gợn nước */
function pokeMap(e) {
    const pet = e.target.closest('.vh-nv, .vh-float, .vh-tree');
    if (pet) {
        sfx('nay', { rate: 0.9 + Math.random() * 0.3 });
        if (!CALM.matches) pet.animate([{ translate: '0 0', scale: '1.12 0.86' }, { translate: '0 -26px', scale: '0.94 1.08', offset: 0.4 }, { translate: '0 0', scale: '1.1 0.9', offset: 0.8 }, { translate: '0 0', scale: '1 1' }], { duration: 480, easing: 'ease-out' });
        return;
    }
    if (e.target.closest('.vh-isle, .vh-quest, .vh-team')) return;
    sfx('nuoc', { rate: 0.9 + Math.random() * 0.25 });
    const box = libScroll.getBoundingClientRect();
    const el = document.createElement('i');
    el.className = 'vh-ripple';
    el.style.cssText = `left:${e.clientX - box.left}px;top:${e.clientY - box.top + libScroll.scrollTop}px`;
    libScroll.appendChild(el);
    setTimeout(() => el.remove(), 700);
}

function togglePicker(open = $('#vh-picker').hidden) {
    $('#vh-picker').hidden = !open;
    $('#vh-pick-btn').setAttribute('aria-expanded', String(open));
}
// Nút lùi của điện thoại: đang xem phim thì về lại trang bài, đang ở trang bài thì về danh sách
window.addEventListener('popstate', () => {
    if (!state.libOpen) return;
    if (state.activeTab === 'feed') {
        const id = state.feed[state.activeSlotIdx]?.video.id;
        const stop = () => libView.querySelector(`.vh-stop[data-ep="${CSS.escape(id || '')}"]`);
        switchTab('library', () => { // thu về đúng trạm vừa xem; trạm nằm ngoài khung nhìn thì thu về giữa màn
            const at = (stop()?.querySelector('img') || stop())?.getBoundingClientRect();
            return at && at.top > 0 && at.bottom < innerHeight ? at : { width: 72, height: 72, left: innerWidth / 2 - 36, top: innerHeight * 0.42 };
        });
        stop()?.animate([{ scale: '0.7' }, { scale: '1' }], { duration: 560, delay: 220, easing: SPRING, fill: 'backwards' });
    } else closeLessonPage();
});

$('#vh-pick-btn').addEventListener('click', () => togglePicker());
$('#view-library').addEventListener('click', (e) => {
    const b = e.target.closest('.js-play-ep, [data-open], [data-close], [data-year], [data-subject], [data-chest], [data-hero], [data-foe], [data-chang]');
    if (!b) return void (e.target.closest('button, a, input, label, .vh-picker') || pokeMap(e));
    const d = b.dataset;
    if (d.ep) {
        switchTab('feed', (b.querySelector('img, .vh-ep-num') || b).getBoundingClientRect());
        return renderFeed({ lessonFilter: d.lesson, startVideoId: d.ep });
    }
    if (d.open) return openLesson(d.open, e);
    if (d.chest) return openChest(d.chest);
    if (d.foe) return openFoe(d.foe);
    if (d.chang) return libScroll.scrollTo({ top: libScroll.querySelectorAll('.vh-sign')[d.chang].getBoundingClientRect().top + libScroll.scrollTop - 90, behavior: CALM.matches ? 'instant' : 'smooth' });
    if (d.hero) { saveGame({ ...game(), hero: d.hero, heroAt: Date.now() }); return renderLibrary(); }
    if (d.close !== undefined) return history.state?.vhLesson ? history.back() : closeLessonPage();
    if (d.year) state.lib = { nam: d.year };
    if (d.subject) { state.lib = { nam: state.lib.nam, mon: d.subject }; togglePicker(false); }
    renderLibrary();
    try { localStorage.setItem(LIB_KEY, JSON.stringify(state.lib)); } catch (_) {}
});
$('#vh-search').addEventListener('input', (e) => {
    state.libQuery = e.target.value;
    togglePicker(false);
    renderLibrary();
});

$('#vh-btn-prev').addEventListener('click', () => toSlide(state.activeSlotIdx - 1));
$('#vh-btn-next').addEventListener('click', () => toSlide(state.activeSlotIdx + 1));

/* ==================== MODAL THÊM VIDEO (ADMIN) ==================== */
const modal = $('#vh-add-modal');
const closeModal = () => modal.classList.add('hidden');
addVideoBtn.addEventListener('click', () => modal.classList.remove('hidden'));
$('#vh-modal-close').addEventListener('click', closeModal);
$('#vh-modal-cancel').addEventListener('click', closeModal);
$('#vh-add-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.user) return showToast('Vui lòng đăng nhập để thêm video.');
    try {
        await saveStudyVideo(state.user.uid, $('#f-video-id').value.trim(), {
            subject: $('#f-subject').value.trim(),
            lessonTitle: $('#f-lesson-title').value.trim(),
            lessonId: $('#f-lesson-id').value.trim(),
            lessonOrder: Number($('#f-lesson-order').value) || 1,
            episodeOrder: Number($('#f-ep-order').value) || 1,
            title: $('#f-title').value.trim(),
            videoUrl: $('#f-video-url').value.trim(),
            summary: $('#f-summary').value.trim(),
            isPublic: true,
        });
        closeModal();
        $('#vh-add-form').reset();
        showToast('✓ Đã lưu video lên Firebase!');
        await bootstrapData();
        renderLibrary();
    } catch (err) {
        showToast(`Lỗi lưu video: ${err.message || err}`, 4000);
    }
});

/* ==================== PHÍM TẮT DESKTOP (Space, ↑/↓, ←/→ nhảy 5 giây, giữ → 2×, M tắt tiếng, C mở câu hỏi) ==================== */
window.addEventListener('keydown', (e) => {
    if (state.activeTab !== 'feed' || !modal.classList.contains('hidden') || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('.vh-loot')) return;
    const slot = state.feed[state.activeSlotIdx];
    const ref = slot && state.slideRefs.get(slot.slotKey);
    if (!ref) return;

    if (state.quizRef && /^[1-6]$/.test(e.key)) {
        // Phím số trả lời câu đang nằm trên cùng khung nhìn mà chưa làm
        const top = quizList.getBoundingClientRect().top;
        const q = [...quizList.querySelectorAll('.vh-q')].find((x) => x.getBoundingClientRect().bottom > top + 90 && x.querySelector('.vh-mq-opt:not([aria-disabled])'));
        q?.querySelector(`[data-opt="${e.key - 1}"]`)?.click();
    } else if (e.key === 'Escape') {
        closeQuiz();
        closeSheet();
    } else if (e.code === 'KeyC' && !e.repeat) {
        ref.quizBtn?.click();
    } else if (coveredByQuiz(ref) || (e.code === 'Space' && e.target.closest?.('#vh-quiz button'))) {
        return; // bảng đang che phim, hoặc đang chọn đáp án bằng bàn phím
    } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        skipBy(ref, -SKIP_SEC);
    } else if (e.code === 'KeyM' && !e.repeat) {
        setMuted(!state.muted);
    } else if (e.code === 'Space') {
        e.preventDefault();
        togglePlay(ref);
    } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        toSlide(state.activeSlotIdx + 1);
    } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        toSlide(state.activeSlotIdx - 1);
    } else if (e.code === 'ArrowRight') {
        // Bấm = tới 5 giây, đè = 2×
        e.preventDefault();
        if (state.keyHold) return;
        const hold = { ref, on: false };
        hold.timer = setTimeout(() => {
            hold.on = true;
            ref.hold2x(true);
        }, HOLD_THRESHOLD_MS);
        state.keyHold = hold;
    }
});

function endKeyHold(tapped) {
    const hold = state.keyHold;
    if (!hold) return;
    state.keyHold = null;
    clearTimeout(hold.timer);
    if (hold.on) hold.ref.hold2x(false);
    else if (tapped) skipBy(hold.ref, SKIP_SEC);
}
window.addEventListener('keyup', (e) => { if (e.code === 'ArrowRight') endKeyHold(true); });
window.addEventListener('blur', () => endKeyHold(false)); // đổi cửa sổ khi đang đè phím: không kẹt 2×

/* ==================== KHỞI ĐỘNG & ĐỒNG BỘ FIREBASE ==================== */
/** Tập chưa từng có mặt ở lần ghé trước là "mới đăng". Lần đầu mở thì coi như đã biết hết */
function markFresh() {
    state.taste.known ||= state.videos.map((v) => v.id);
    luuHoc('taste', state.user?.uid, state.taste);
    const known = new Set(state.taste.known);
    for (const v of state.videos) if (!known.has(v.id) && !state.progressMap[v.id]?.completed) state.fresh.add(v.id);
}

function showVideos(videos, prog) {
    const params = new URLSearchParams(location.search);
    const lesson = params.get('lesson');
    state.videos = videos;
    state.videosById = Object.fromEntries(videos.map((v) => [v.id, v]));
    state.progressMap = prog;
    markFresh();
    renderFeed({ lessonFilter: BAI_GOP[lesson] || lesson || null, startVideoId: params.get('v') || null });
}

/** Danh sách + tiến độ ảnh hưởng thứ tự luồng: giống bản trong máy thì khỏi dựng lại, phim đang phát không bị giật */
const shape = (videos, prog) =>
    videos.map((v) => [v.id, v.videoUrl, v.title, !!prog[v.id]?.completed, !!prog[v.id]?.needsReturn].join()).sort().join('|');

/** Chế độ học chọn ở máy khác cũng theo tài khoản sang đây. Trả về true nếu vừa đổi */
function theoCheDo() {
    const cu = state.mode;
    if (!ARM_LOCKED && state.taste.mode) state.mode = state.taste.mode[0];
    return state.mode !== cu;
}

/** Chiếu ngay từ dữ liệu trong máy. Trả về hình dạng luồng vừa dựng, null = máy chưa có gì */
function showCached() {
    state.arm = assignRctArm(state.user?.uid, new URLSearchParams(location.search).get('arm'));
    state.isAdmin = isVideoAdmin(state.user);
    addVideoBtn.style.display = state.isAdmin ? 'inline-flex' : 'none';
    updateSyncBadge(state.user ? 'Đang đồng bộ…' : 'Chế độ khách');
    state.follows = readFollows(state.user?.uid).paths;
    nhanCuaKhach(state.user?.uid);
    state.retention = loadRetentionState(docHoc('ret', state.user?.uid));
    state.taste = { taste: {}, known: null, ...docHoc('taste', state.user?.uid) };
    theoCheDo();
    state.fresh = new Set();
    const cached = readCachedVideos(state.user);
    cached.videos = applyRoute(cached.videos);
    if (!cached.videos.length) return null;
    showVideos(cached.videos, cached.progress);
    return shape(cached.videos, cached.progress);
}

async function bootstrapData(shown = showCached()) {
    const [videos, prog, follow] = await Promise.all([
        loadStudyVideos(state.user).then(applyRoute),
        loadUserProgress(state.user?.uid),
        loadFollows(state.user?.uid),
        dongBo(),
    ]);
    const refollow = follow.paths.join() !== state.follows.join();
    state.follows = follow.paths;
    const active = state.slideRefs.get(state.feed[state.activeSlotIdx]?.slotKey);
    const dangXem = state.touched || active?.video.currentTime > 4;
    if (!dangXem && (theoCheDo() || refollow || shape(videos, prog) !== shown)) {
        showVideos(videos, prog);
    } else {
        // Đang xem dở hoặc đang làm câu hỏi: chỉ thay dữ liệu, tập mới sẽ vào luồng ở lần nối thêm kế tiếp
        state.videos = videos;
        state.videosById = Object.fromEntries(videos.map((v) => [v.id, v]));
        state.feed.forEach((x) => { x.video = state.videosById[x.video.id] || x.video; });
        for (const [id, p] of Object.entries(prog)) {
            if ((p.lastWatchedAt || 0) > (state.progressMap[id]?.lastWatchedAt || 0)) state.progressMap[id] = p;
        }
        state.slideRefs.forEach(paintQuizBtn);
        const had = state.fresh.size;
        markFresh();
        if ((state.fresh.size > had || refollow) && !ARM_LOCKED) replanTail(); // phim mới đăng hoặc vừa đổi theo dõi ở máy khác: chen vào ngay sau phim đang xem
    }
    if (state.activeTab === 'library') renderLibrary();
    updateDueBadge();
    syncRetentionUI();
    updateSyncBadge(state.user ? 'Đã lưu vào tài khoản' : 'Lưu cục bộ');
}

idle(() => document.fonts?.load('700 20px Handjet')); // có sẵn phông trước khi mở bản đồ
/** Người đăng nhập lần trước trên máy này (cùng khóa với core/auth-session.js), để chiếu phim trước khi Firebase nạp xong */
function lastUser() {
    try {
        const u = JSON.parse(localStorage.getItem('lastAuthUser') || 'null');
        return u?.uid && u.email ? u : null;
    } catch (_) { return null; }
}
let bootStarted = false;
let shownEarly; // undefined = chưa chiếu sớm
if (localStorage.getItem('deviceMode') !== 'shared') { // máy dùng chung: đợi biết chắc là ai
    state.user = lastUser();
    shownEarly = showCached();
}
import('../../core/auth-session.js').then(({ onSessionUser }) => onSessionUser((u) => {
    const changed = state.user?.uid !== u?.uid;
    if (changed) state.quizzes.clear(), state.touched = false, state.activeSlotIdx = -1; // đổi người: đừng lưu phần xem dở của người trước vào tài khoản mới
    state.user = u;
    if (!bootStarted || changed) {
        bootStarted = true;
        bootstrapData(changed ? undefined : shownEarly);
        shownEarly = undefined;
    }
}), (err) => console.warn('[video-hoc] Chưa nạp được Firebase, dùng dữ liệu trong máy:', err));
