/**
 * features/video-hoc/video-hoc.js
 * Trình điều khiển màn hình Lướt Video Học kiểu TikTok + Thư viện theo bài + Bảng NCKH (RCT 2 nhánh).
 */
import { onSessionUser } from '../../core/auth-session.js';
import {
    COMPLETION_THRESHOLD,
    anonymizeUid,
    applyQuizAnswer,
    assignRctArm,
    buildProgressCsv,
    buildSmartFeed,
    computeNextForgettingSchedule,
    countSolved,
    createWatchTracker,
    currentStreak,
    evaluateVideoExit,
    extendFeed,
    getQuestionBank,
    insertRequeueCard,
    isReviewDue,
    pickQuestion,
    sortVideosCurriculum,
    starsOf,
    stickerIndex,
    summarizeRctMetrics,
    tickStreak,
} from './video-feed-core.js';
import { BORED_AT, COOL_MS, bumpTaste, followedVideos, isFollowed, planFeed, readExit, toggleFollow } from './feed-rank.js';
import {
    isVideoAdmin,
    loadAllResearchData,
    loadFollows,
    loadStudyVideos,
    readCachedVideos,
    readFollows,
    readTaste,
    loadUserProgress,
    logResearchEvent,
    saveFollows,
    saveStudyVideo,
    saveTaste,
    saveVideoProgress,
} from './video-store.js';
import { SEEK_FILES, SEEK_TAG } from './video-seek.js';
import { BAI_GOP, KHUNG, applyRoute } from './lo-trinh.js';

const SPEED_STEPS = [1, 1.25, 1.5, 2];
const HOLD_THRESHOLD_MS = 260;
const DOUBLE_TAP_MS = 240;
const SKIP_SEC = 5;
const SKIP_RUN_MS = 650; // đang nhảy đoạn: chạm thêm trong khoảng này là nhảy tiếp 5 giây nữa
const LOCK_2X_PX = 56;
const SEEK_WAIT_MS = 250; // cú tua trước còn chờ mạng quá chừng này thì bỏ nó, tua theo cú mới nhất
const DAILY_GOAL = 5;
const RING_CIRC = 125.7;
const RETENTION_STORAGE_KEY = 'vh_retention_v1';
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

function loadRetentionState() {
    const today = todayKey();
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(RETENTION_STORAGE_KEY) || 'null'); } catch (_) {}
    const list = (x) => (Array.isArray(x) ? x : []);
    return {
        lastDate: today,
        lastStudy: raw?.lastStudy ?? raw?.lastDate ?? null,
        freezeAt: raw?.freezeAt || null,
        streakDays: Number(raw?.streakDays) || 0,
        todayDoneIds: raw?.lastDate === today ? list(raw.todayDoneIds) : [],
        xp: Number(raw?.xp) || 0,
        likedIds: list(raw?.likedIds),
    };
}

function saveRetentionState(ret) {
    try {
        localStorage.setItem(RETENTION_STORAGE_KEY, JSON.stringify(ret));
    } catch (_) {}
}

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
    retention: loadRetentionState(),
    sessionCombo: 0,
    quizzes: new Map(), // videoId -> { i, picked: { mã câu: đáp án đã chọn }, gift }: lướt đi đâu quay lại vẫn còn
    touched: false, // đã đụng vào luồng: không dựng lại từ đầu khi mạng trả dữ liệu về
    trackers: new Map(), // slotKey -> WatchTracker
    slideRefs: new Map(), // slotKey -> { slide, video, ... }
    observer: null,
    toastTimer: null,
    keyHold: null, // đang đè phím →: { ref, timer, on }
};

const $ = (sel) => document.querySelector(sel);
const scroller = $('#vh-scroller');
const toastEl = $('#vh-toast');
const syncLabel = $('#vh-sync-label');
const dueBadge = $('#vh-due-badge');
const researchTabBtn = $('#vh-tab-research');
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
    saveTaste(state.user?.uid, state.taste);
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

/** Trên web deploy Vercel, chuyển link GitHub Releases qua /api/video-stream để iOS Safari nhận chuẩn Content-Type: video/mp4 + Range 206 */
function resolveMediaUrl(rawUrl, original = false) {
    let s = String(rawUrl || '').trim();
    if (!s) return '';
    // Phim có bản khung chính dày (tua ra hình ngay), ảnh bìa có bản nhỏ: dùng bản đó. original = bản đó hỏng, quay về tệp gốc
    const light = s.replace(/\.(png|jpe?g)$/, '.jpg').replace('/download/study-videos-v1/', `/download/${SEEK_TAG}/`);
    if (!original && SEEK_FILES.has(light.split('/').pop())) s = light;
    const isDeployed = location.protocol === 'https:' && !/^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
    if (isDeployed) {
        const m = s.match(/^https:\/\/github\.com\/zitthenkne\/webhoctap2\/releases\/download\/([^/?#]+)\/([^/?#]+)$/i);
        if (m) return `../../api/video-stream?tag=${encodeURIComponent(m[1])}&file=${encodeURIComponent(m[2])}&v=2`;
    }
    return s;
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

function updateSyncBadge(text, ok = true) {
    syncLabel.textContent = text;
    const ico = $('#vh-sync-pill i');
    if (ico) ico.className = ok ? 'fas fa-cloud-check' : 'fas fa-cloud';
}

function updateDueBadge() {
    const now = Date.now();
    let count = 0;
    for (const v of pool()) {
        const p = state.progressMap[v.id];
        if (!p?.completed || isReviewDue(p, now)) count++;
    }
    dueBadge.textContent = String(count);
    dueBadge.style.display = count > 0 ? 'inline-flex' : 'none';
}

function syncRetentionUI() {
    const r = state.retention;
    const doneToday = r.todayDoneIds.length;
    const pct = Math.min(100, Math.round((doneToday / DAILY_GOAL) * 100));
    const elNum = $('#vh-streak-num');
    const elGoal = $('#vh-goal-pill');
    const elSideStreak = $('#vh-side-streak');
    const elSideCombo = $('#vh-side-combo');
    const elSideXp = $('#vh-side-xp');
    const elFill = $('#vh-side-goal-fill');
    const streak = currentStreak(r, todayKey());
    if (elNum) elNum.textContent = String(streak);
    if (elGoal) elGoal.textContent = `${doneToday}/${DAILY_GOAL}`;
    if (elSideStreak) elSideStreak.textContent = String(streak);
    if (elSideCombo) {
        elSideCombo.textContent =
            state.sessionCombo >= 2
                ? `Mục tiêu: ${doneToday}/${DAILY_GOAL} tập · Combo ×${state.sessionCombo}`
                : `Mục tiêu hôm nay: ${doneToday}/${DAILY_GOAL} tập`;
    }
    if (elSideXp) elSideXp.textContent = `${r.xp} XP`;
    if (elFill) elFill.style.width = `${pct}%`;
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
        pop.textContent = `+${amount} XP · ${label}`;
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
    el.innerHTML = '<i class="fas fa-heart" aria-hidden="true"></i>';
    stageEl.appendChild(el);
    setTimeout(() => el.remove(), 780);
}

function toggleLikeVideo(video, slideEl, forceOn = false, tapPos = null) {
    const stageEl = slideEl.querySelector('.vh-stage');
    const isLiked = state.retention.likedIds.includes(video.id);
    const nextLiked = forceOn ? true : !isLiked;
    if (nextLiked && !isLiked) {
        state.retention.likedIds.push(video.id);
        likeLesson(video, 1);
        state.retention.xp += 2;
        saveRetentionState(state.retention);
        syncRetentionUI();
    } else if (!nextLiked && isLiked) {
        state.retention.likedIds = state.retention.likedIds.filter((id) => id !== video.id);
        saveRetentionState(state.retention);
    }
    if (nextLiked && stageEl) {
        spawnHeartPop(stageEl, tapPos?.x, tapPos?.y);
        try { navigator.vibrate?.(10); } catch (_) {}
    }
    state.slideRefs.forEach((r) => {
        if (r.slot.video.id === video.id) {
            r.engaged = r.engaged || nextLiked;
            const btn = r.slide.querySelector('.js-like');
            if (btn) {
                btn.classList.toggle('is-liked', nextLiked);
                btn.querySelector('i').className = `${nextLiked ? 'fas' : 'far'} fa-heart`;
                const lbl = btn.querySelector('.js-like-lbl');
                if (lbl) lbl.textContent = nextLiked ? 'Đã thấm' : 'Thấm';
            }
        }
    });
}

/* ==================== CHUYỂN TAB ==================== */
function switchTab(tab) {
    if (tab !== state.activeTab) toastEl.classList.remove('is-show'); // lời nhắc của tab cũ
    state.activeTab = tab;
    document.querySelectorAll('.vh-tab').forEach((btn) => {
        const on = btn.dataset.tab === tab;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('#view-feed').classList.toggle('hidden', tab !== 'feed');
    $('#view-library').classList.toggle('hidden', tab !== 'library');
    $('#view-research').classList.toggle('hidden', tab !== 'research');
    document.body.classList.toggle('mode-light', tab !== 'feed');

    if (tab !== 'feed') {
        pauseActiveVideo();
        if (tab === 'library') renderLibrary();
        if (tab === 'research') renderResearchDashboard();
    } else if (state.feedDirty) {
        renderFeed();
    } else {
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
    const epTag = `Tập ${v.episodeOrder || 1}${v.episodeTotal ? '/' + v.episodeTotal : ''}`;

    const slide = document.createElement('article');
    slide.className = 'vh-slide';
    slide.dataset.slotKey = slot.slotKey;
    slide.dataset.idx = String(idx);

    const badgeExtra =
        slot.slotType === 'requeue'
            ? `<span class="vh-badge vh-badge-requeue"><i class="fas fa-rotate-left"></i> ${esc(slot.badgeText)}</span>`
            : slot.slotType === 'review'
                ? `<span class="vh-badge vh-badge-review"><i class="fas fa-brain"></i> ${esc(slot.badgeText)}</span>`
                : slot.switched
                ? `<span class="vh-badge vh-badge-switch"><i class="fas fa-shuffle"></i> ${esc(slot.switched)}</span>`
                : state.fresh.has(v.id) && !isDone
                ? '<span class="vh-badge vh-badge-new"><i class="fas fa-bolt"></i> Mới đăng</span>'
                : isDone
                    ? `<span class="vh-badge vh-badge-done"><i class="fas fa-check"></i> ${doneLabel(v, prog)}</span>`
                    : v.chapter
                        ? `<span class="vh-badge vh-badge-chapter"><b>${esc(v.chapter)}</b>${v.chapterSize > 1 ? ` ${v.chapterPos}/${v.chapterSize}` : ''}</span>`
                        : prog?.maxWatchedRatio ? '' : '<span class="vh-badge vh-badge-new">Chưa xem</span>';

    const isLiked = state.retention.likedIds.includes(v.id);
    const canQuiz = quizOn();
    const quizOff = state.arm === 'intervention' && !canQuiz;

    // Video và ảnh bìa CHƯA gắn src ở đây: loadAround() chỉ nạp tập đang xem và hai tập kề
    slide.innerHTML = `
      <div class="vh-stage">
        <video class="vh-video" playsinline webkit-playsinline preload="none" controlslist="nodownload noremoteplayback" disablepictureinpicture disableremoteplayback></video>
        <div class="vh-context-strip">${badgeExtra}<button type="button" class="vh-rate-chip js-rate hidden" aria-label="Về tốc độ 1×"></button>${canQuiz ? '<button type="button" class="vh-quiz-pill js-srs"></button>' : quizOff ? '<button type="button" class="vh-quiz-pill is-off js-mode-on"><i class="fas fa-book-open" aria-hidden="true"></i> Chỉ học bài</button>' : ''}</div>
        <div class="vh-speed-pill"><i class="fas fa-forward" aria-hidden="true"></i> 2× <small>Vuốt xuống để khóa</small></div>
        <div class="vh-skip-pop" aria-hidden="true"></div>
        <div class="vh-scrub-time" aria-hidden="true"></div>
        <div class="vh-pause-icon"><i class="fas fa-play" aria-hidden="true"></i></div>
        <button type="button" class="vh-skip-btn" data-skip="-1" aria-label="Lùi 5 giây"><i class="fas fa-rotate-left" aria-hidden="true"></i><b>5</b></button>
        <button type="button" class="vh-skip-btn is-right" data-skip="1" aria-label="Tới 5 giây"><i class="fas fa-rotate-right" aria-hidden="true"></i><b>5</b></button>
        <button type="button" class="vh-unmute-banner hidden"><i class="fas fa-volume-high" aria-hidden="true"></i> Chạm để bật tiếng</button>
      </div>

      <div class="vh-srs-bar js-srs-bar" role="dialog" aria-label="Câu hỏi của tập">
        <div class="vh-srs-head">
          <span class="js-end-head"></span>
          <button type="button" class="vh-icon-btn js-srs-close" aria-label="Đóng"><i class="fas fa-times" aria-hidden="true"></i></button>
        </div>
        <div class="js-end-body"></div>
      </div>

      <div class="vh-bottom-dock">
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
        <div class="vh-dock-row">
          <button type="button" class="vh-dock-meta js-sheet" aria-label="Mở danh sách tập: ${esc(v.title)}">
            <span class="vh-dock-kicker"><span class="js-time-label">${fmtTime(v.durationSec)}</span> · ${esc(epTag)} · ${esc(v.lessonTitle || v.subject)}</span>
            <span class="vh-vid-title">${esc(v.title)}</span>
          </button>
          <button type="button" class="vh-icon-btn js-like ${isLiked ? 'is-liked' : ''}" aria-label="Đã thấm" title="Đã thấm (chạm đúp)">
            <i class="${isLiked ? 'fas' : 'far'} fa-heart" aria-hidden="true"></i>
          </button>
          <button type="button" class="vh-icon-btn vh-ring-btn js-ring ${canQuiz ? 'js-srs' : 'hidden'}" aria-label="Câu hỏi của tập này" title="Làm câu hỏi. Vòng đầy = đã xem hết phim">
            <svg class="vh-ring-svg" viewBox="0 0 44 44" aria-hidden="true">
              <circle class="vh-ring-bg" cx="22" cy="22" r="20"></circle>
              <circle class="vh-ring-fg js-ring-fg" cx="22" cy="22" r="20" stroke-dasharray="${RING_CIRC}" stroke-dashoffset="${RING_CIRC}"></circle>
            </svg>
            <i class="fas fa-brain" aria-hidden="true"></i>
          </button>
          <button type="button" class="vh-icon-btn js-sheet" aria-label="Tốc độ, tiếng và danh sách tập">
            <i class="fas fa-ellipsis" aria-hidden="true"></i>
          </button>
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
        ringWrap: slide.querySelector('.js-ring'),
        quizPill: slide.querySelector('.vh-quiz-pill.js-srs'),
        ringFg: slide.querySelector('.js-ring-fg'),
        timeLabel: slide.querySelector('.js-time-label'),
        srsBar: slide.querySelector('.js-srs-bar'),
        unmuteBanner: slide.querySelector('.vh-unmute-banner'),
    };
    state.slideRefs.set(slot.slotKey, ref);
    paintQuizPill(ref);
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
        warmNext(ref);

        if (tracker.hasCompleted() && !ref.completedFired) {
            ref.completedFired = true;
            onVideoReached90(ref);
        }
        if (ref.fillTo !== null && !videoEl.paused && !videoEl.seeking && cur >= ref.fillTo) fillNextGap(ref);
    });
    // Mọi cú tua (kéo thanh, phím, nút của trình duyệt) đều đi qua đây: cắt mốc để không cộng đoạn bị nhảy qua
    videoEl.addEventListener('seeking', () => tracker.resetCursor());
    // Tua xong mới gửi lệnh tua kế: kéo nhanh cỡ nào cũng chỉ có một lệnh đang chạy, hình theo kịp ngón tay
    videoEl.addEventListener('seeked', () => settleSeek(ref));

    const busy = (on) => slide.classList.toggle('is-buffering', on);
    ['waiting', 'seeking'].forEach((n) => videoEl.addEventListener(n, () => busy(true)));
    ['canplay', 'playing', 'emptied', 'error'].forEach((n) => videoEl.addEventListener(n, () => busy(false)));
    videoEl.addEventListener('seeked', () => { if (videoEl.readyState >= 3) busy(false); });
    videoEl.addEventListener('playing', () => { ref.retries = 0; });
    videoEl.addEventListener('error', () => {
        if (!videoEl.hasAttribute('src')) return;
        if (ref.retries < 2) {
            ref.retries += 1;
            setTimeout(() => reloadVideo(ref), 900 * ref.retries);
        } else if (isActive(ref)) {
            slide.classList.add('is-paused');
            showToast('Mạng yếu, chạm vào phim để tải lại', 4000);
        }
    });

    // Hết phim mới mở thẻ chốt bài (không che đoạn cuối); nhóm chứng thì phát lại như cũ
    videoEl.addEventListener('ended', () => {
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
    const cardOpen = () => ref.srsBar.classList.contains('is-open');
    let ptr = null; // { x, y, t, mode: '' | 'hold' | 'scrub' | 'done', from }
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
        ptr = { x: e.clientX, y: e.clientY, t: Date.now(), mode: '', from: 0 };
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
            if (!ptr || cardOpen()) return;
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
            if (Math.abs(dx) < Math.abs(dy) * 1.3 || !videoEl.duration || cardOpen()) {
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
        if (side && !cardOpen() && ref.skipRun?.side === side && now < ref.skipRun.until) return skipBy(ref, side * SKIP_SEC);
        if (now - lastTapAt < DOUBLE_TAP_MS && !cardOpen()) {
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
            if (cardOpen()) closeEndCard();
            else togglePlay(ref);
        }, DOUBLE_TAP_MS);
    });
    ref.rateChip.addEventListener('click', () => setSpeed(1));
    slide.querySelectorAll('.vh-skip-btn').forEach((b) => b.addEventListener('click', () => skipBy(ref, b.dataset.skip * SKIP_SEC)));

    slide.querySelector('.js-mode-on')?.addEventListener('click', () => setMode('on'));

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

    const closeEndCard = () => {
        ref.srsBar.classList.remove('is-open');
        if (videoEl.ended) slide.classList.add('is-paused');
        else playFrom(ref, videoEl.currentTime);
    };
    slide.querySelectorAll('.js-srs').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (ref.srsBar.classList.contains('is-open')) return closeEndCard();
        videoEl.pause();
        openEndCard(ref);
    }));
    slide.querySelector('.js-srs-close').addEventListener('click', (e) => {
        e.stopPropagation();
        closeEndCard();
    });
    // Thẻ ngắn không cuộn được thì cú vuốt sẽ lọt xuống luồng và kéo sang phim khác: chặn lại
    const keepScroll = (e) => {
        if (ref.srsBar.scrollHeight <= ref.srsBar.clientHeight + 1) e.preventDefault();
    };
    ref.srsBar.addEventListener('touchmove', keepScroll, { passive: false });
    ref.srsBar.addEventListener('wheel', keepScroll, { passive: false });

    ref.srsBar.addEventListener('click', (e) => onEndCardClick(ref, e));
    // Vuốt ngang trên thẻ: sang câu kế, về câu trước
    let from = null;
    ref.srsBar.addEventListener('touchstart', (e) => { from = e.touches.length === 1 ? e.touches[0] : null; }, { passive: true });
    ref.srsBar.addEventListener('touchend', (e) => {
        if (!from) return;
        const dx = e.changedTouches[0].clientX - from.clientX;
        const dy = e.changedTouches[0].clientY - from.clientY;
        from = null;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.8) stepQuiz(ref, dx < 0 ? 1 : -1);
    }, { passive: true });

    return slide;
}

/** Chỉ giữ phim của tập đang xem và hai tập kề: mở trang nhẹ, điện thoại không cạn bộ giải mã */
function loadAround(idx) {
    state.feed.forEach((slot, i) => {
        const ref = state.slideRefs.get(slot.slotKey);
        if (!ref) return;
        const gap = Math.abs(i - idx);
        const has = ref.video.hasAttribute('src');
        if (gap <= 1) {
            if (i >= idx) ref.video.preload = 'auto'; // lùi lại tập trước: đang là 'metadata' thì cho tải tiếp
            if (has) return;
            ref.video.poster = coverUrl(slot.video); // đang vuốt là thấy bìa có tên bài (~25KB), tới nơi thì phim chạy
            if (i < idx) ref.video.preload = 'metadata';
            ref.video.src = resolveMediaUrl(slot.video.videoUrl);
        } else if (has && gap > 2) {
            ref.video.removeAttribute('src');
            ref.video.load();
            dropWhole(ref);
        }
    });
}

/** Tập đang xem đã tải dư thì tải trọn tập kế vào bộ nhớ: tới lượt nó, tua đi tua lại không cần mạng nữa */
function warmNext(ref) {
    const net = navigator.connection;
    if (!isActive(ref) || net?.saveData || /2g|3g/.test(net?.effectiveType || '')) return;
    const next = state.slideRefs.get(state.feed[state.activeSlotIdx + 1]?.slotKey);
    if (!next || next.whole || !next.video.hasAttribute('src')) return;
    const { buffered, currentTime: cur, duration } = ref.video;
    for (let i = 0; i < buffered.length; i++) {
        if (buffered.start(i) <= cur + 0.1 && buffered.end(i) >= Math.min(cur + 10, duration - 0.5)) return void holdWhole(next);
    }
}

async function holdWhole(ref) {
    const ctl = ref.whole = new AbortController(); // còn đó = đã thử rồi, khỏi tải lại
    const url = resolveMediaUrl(ref.slot.video.videoUrl);
    if (!url.startsWith('../')) return; // chạy trên máy: link GitHub không cho fetch
    try {
        // Range 0- để máy chủ trả mã 206: service worker chỉ lưu mã 200, mà nó dò theo tên đường dẫn nên lưu là trả nhầm phim
        const res = await fetch(url, { headers: { Range: 'bytes=0-' }, signal: ctl.signal });
        const blob = await res.blob();
        if (!res.ok || blob.size !== Number(res.headers.get('content-range')?.split('/')[1])) return;
        // Đang vuốt dở thì phim kế lộ một phần trên màn hình: đợi đứng yên rồi mới đổi nguồn, không chớp hình
        while (!ctl.signal.aborted && scroller.scrollTop % scroller.clientHeight > 2) await new Promise((r) => setTimeout(r, 300));
        if (ctl.signal.aborted || isActive(ref) || !ref.video.hasAttribute('src')) return;
        ref.blobUrl = URL.createObjectURL(blob);
        ref.video.src = ref.blobUrl;
    } catch (_) { /* mất mạng hoặc đã lướt tới: xem theo kiểu tải dần như thường */ }
}

function dropWhole(ref) {
    ref.whole?.abort();
    if (ref.blobUrl) URL.revokeObjectURL(ref.blobUrl);
    ref.whole = ref.blobUrl = null;
}

const isActive = (ref) => state.feed[state.activeSlotIdx] === ref.slot;
const canPlay = (ref) => isActive(ref) && state.activeTab === 'feed' && !document.hidden && !ref.srsBar.classList.contains('is-open');
const idle = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 600 }) : (fn) => setTimeout(fn, 200);

/** Rớt mạng giữa chừng: tải lại và đứng đúng chỗ đang xem */
function reloadVideo(ref) {
    if (!ref.video.hasAttribute('src')) return;
    ref.reloadAt = ref.shownSec;
    if (ref.retries > 1) {
        dropWhole(ref);
        ref.video.src = resolveMediaUrl(ref.slot.video.videoUrl, true);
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
    ref.srsBar.classList.remove('is-open');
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
    ref.rateChip.innerHTML = `${state.baseSpeed}× <i class="fas fa-times" aria-hidden="true"></i>`;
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
    const frac = Math.min(1, ref.tracker.getRatio() / COMPLETION_THRESHOLD);
    ref.ringWrap.classList.toggle('is-done', frac >= 1);
    ref.mark90.classList.toggle('reached', frac >= 1);
    ref.ringFg.style.strokeDashoffset = (RING_CIRC * (1 - frac)).toFixed(1);
}

function startNewViewing(ref) {
    ref.tracker.startViewing();
    ref.completedFired = false;
    ref.fillTo = null;
    state.quizzes.delete(ref.slot.video.id); // lượt mới: bắt đầu từ câu chưa giải
}

function paintQuizPill(ref) {
    if (!ref.quizPill) return;
    const c = countSolved(ref.slot.video, state.progressMap[ref.slot.video.id]);
    ref.quizPill.classList.toggle('hidden', !c.total);
    ref.quizPill.classList.toggle('is-done', c.solved === c.total);
    ref.quizPill.innerHTML = c.solved === c.total
        ? `<i class="fas fa-check" aria-hidden="true"></i> ${c.total}/${c.total} câu`
        : `<i class="fas fa-brain" aria-hidden="true"></i> Làm câu hỏi · ${c.solved}/${c.total}`;
}

function playFrom(ref, sec) {
    ref.srsBar.classList.remove('is-open');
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

function openEndCard(ref) {
    state.touched = true;
    ref.srsBar.classList.add('is-open');
    renderEndCard(ref);
    ref.srsBar.scrollTop = 0;
}

function renderEndCard(ref) {
    const v = ref.slot.video;
    const next = state.feed[Number(ref.slide.dataset.idx) + 1];
    const nextLbl = next ? `Tiếp: ${esc(next.video.title)}` : 'Hết lượt, xem danh sách bài';
    const btn = (act, label, main) => `<button type="button" class="vh-btn ${main ? 'vh-btn-primary' : 'vh-btn-soft'} vh-next-btn" data-end="${act}">${label}</button>`;
    const head = ref.slide.querySelector('.js-end-head');
    const body = ref.slide.querySelector('.js-end-body');

    // Làm câu hỏi lúc nào cũng được. Phim chưa xem hết thì chỉ nhắc, không khóa.
    const seenAll = ref.tracker.hasCompleted();
    const at = ref.video.ended ? Infinity : ref.video.currentTime - 1;
    const skipped = seenAll ? [] : ref.tracker.getGaps().filter((g) => g.from < at);
    const watchNote = seenAll || state.progressMap[v.id]?.completed ? ''
        : skipped.length
            ? `<div class="vh-watch-note"><span>Bạn đã tua qua ${Math.round(skipped.reduce((n, g) => n + Math.min(g.to, at) - g.from, 0))} giây</span><button type="button" data-end="fill">Xem đoạn còn thiếu</button></div>`
            : `<div class="vh-watch-note"><span>Phim mới xem ${Math.round(ref.tracker.getRatio() * 100)}%</span><button type="button" data-end="resume">Xem tiếp</button></div>`;

    if (!getQuestionBank(v).length) {
        head.textContent = 'Chốt bài';
        body.innerHTML = `<div class="vh-mq-q">Bạn nhớ được bao nhiêu?</div>
          <div class="vh-srs-row">
            <button type="button" class="vh-rate-btn vh-rate-again" data-rate="again">Quên rồi</button>
            <button type="button" class="vh-rate-btn vh-rate-hard" data-rate="hard">Hơi mờ</button>
            <button type="button" class="vh-rate-btn vh-rate-good" data-rate="good">Nhớ rõ</button>
          </div>${watchNote}${btn('next', nextLbl, true)}`;
        return;
    }

    const bank = getQuestionBank(v);
    const quiz = quizOf(v);
    const q = bank[quiz.i];
    const chosen = quiz.picked[q.id] ?? null;
    const done = chosen !== null;
    const ok = chosen === q.correctIndex;
    const solved = state.progressMap[v.id]?.quizSolved || [];
    const last = quiz.i === bank.length - 1;
    head.textContent = `Câu ${quiz.i + 1}/${bank.length} · đã đúng ${bank.filter((x) => solved.includes(x.id)).length}`;
    const gift = quiz.gift === q.id ? stickerOf(v) : null;
    // Vạch từng câu: xanh = đã đúng, đỏ = vừa sai. Chạm vạch nào nhảy tới câu đó
    const step = (x, i) => {
        const p = quiz.picked[x.id];
        const st = p !== undefined && p !== x.correctIndex ? 'no' : solved.includes(x.id) ? 'ok' : '';
        return `<button type="button" class="${st} ${i === quiz.i ? 'is-now' : ''}" data-goto="${i}" aria-label="Câu ${i + 1}${st === 'ok' ? ', đã đúng' : st === 'no' ? ', vừa sai' : ''}" ${i === quiz.i ? 'aria-current="true"' : ''}></button>`;
    };
    body.innerHTML = `
      <div class="vh-steps">${bank.map(step).join('')}</div>
      ${gift ? `<div class="vh-gift"><img src="${STICKER_DIR}${gift[0]}.webp" alt=""><div><b>${esc(gift[1])} về đội bạn!</b><span>Giải hết ${bank.length} câu của tập này. Xem cả đội ở tab Theo bài.</span></div></div>` : ''}
      ${q.tag ? `<span class="vh-mq-tag">${esc(q.tag)}</span>` : ''}
      <div class="vh-mq-q ${q.question.length > 150 ? 'is-long' : ''}">${rich(q.question)}</div>
      ${done ? `<div class="vh-mq-verdict ${ok ? 'ok' : 'no'}" role="status">${ok ? 'Đúng rồi!' : `Chưa đúng. Đáp án là ${String.fromCharCode(65 + q.correctIndex)}.`}</div>` : ''}
      <div class="vh-mq-opts">
        ${q.options.map((opt, i) => `<button type="button" class="vh-mq-opt ${done ? (i === q.correctIndex ? 'correct' : i === chosen ? 'wrong' : 'dim') : ''}" data-opt="${i}" ${done ? 'aria-disabled="true"' : ''}>
          <b>${String.fromCharCode(65 + i)}</b><span>${esc(opt)}${done && q.why?.[i] ? `<small>${rich(q.why[i])}</small>` : ''}</span></button>`).join('')}
      </div>
      ${done && q.note ? `<div class="vh-mq-note">${rich(q.note)}</div>` : ''}
      ${done && q.source ? `<div class="vh-src">Nguồn: ${esc(q.source)}</div>` : ''}
      ${watchNote}
      <div class="vh-end-links">
        ${done && q.at ? `<button type="button" data-end="scene">Xem đoạn có đáp án (${fmtTime(q.at)})</button>` : ''}
        ${done ? '<button type="button" data-end="redo">Làm lại câu này</button>' : ''}
        <button type="button" data-end="replay">Xem lại phim</button>
        ${last ? '' : '<button type="button" data-end="next">Sang tập kế</button>'}
        ${canSwitchMode() ? '<button type="button" data-end="off">Tắt câu hỏi, chỉ học bài</button>' : ''}
      </div>
      <div class="vh-quiz-nav">
        <button type="button" class="vh-btn vh-btn-soft" data-end="prev" ${quiz.i ? '' : 'disabled'}><i class="fas fa-chevron-left" aria-hidden="true"></i> Câu trước</button>
        ${last
            ? '<button type="button" class="vh-btn vh-btn-primary" data-end="next">Tập kế <i class="fas fa-chevron-right" aria-hidden="true"></i></button>'
            : `<button type="button" class="vh-btn ${done ? 'vh-btn-primary' : 'vh-btn-soft'}" data-end="more">Câu kế <i class="fas fa-chevron-right" aria-hidden="true"></i></button>`}
      </div>`;
}

/** Bộ câu của tập đang mở: vào thẳng câu chưa giải, sau đó tới lui tùy ý */
function quizOf(v) {
    if (!state.quizzes.has(v.id)) {
        const first = pickQuestion(v, state.progressMap[v.id]);
        state.quizzes.set(v.id, { i: Math.max(0, getQuestionBank(v).indexOf(first)), picked: {}, gift: null });
    }
    return state.quizzes.get(v.id);
}

function stepQuiz(ref, by, to = null) {
    const n = getQuestionBank(ref.slot.video).length;
    if (!n) return;
    const quiz = quizOf(ref.slot.video);
    const i = to ?? quiz.i + by;
    if (i < 0 || i >= n || i === quiz.i) return;
    quiz.i = i;
    openEndCard(ref);
    ref.slide.querySelector('.js-end-body').animate([{ opacity: 0.2, transform: `translateX(${by < 0 ? -18 : 18}px)` }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'ease-out' });
}

async function onEndCardClick(ref, e) {
    const b = e.target.closest('button');
    if (!b) return;
    e.stopPropagation();
    const v = ref.slot.video;
    if (b.dataset.rate) {
        applyManualRating(v, b.dataset.rate, ref.slot);
        return goNext(ref.slide);
    }
    if (b.dataset.opt !== undefined) {
        const quiz = quizOf(v);
        const q = getQuestionBank(v)[quiz.i];
        if (quiz.picked[q.id] !== undefined) return;
        quiz.picked[q.id] = Number(b.dataset.opt);
        const saving = recordQuizAnswer(ref, quiz, q);
        renderEndCard(ref);
        ref.srsBar.querySelector('.vh-mq-verdict')?.scrollIntoView({ block: 'nearest' });
        return saving;
    }
    if (b.dataset.goto !== undefined) return stepQuiz(ref, b.dataset.goto - quizOf(v).i, Number(b.dataset.goto));
    switch (b.dataset.end) {
        case 'fill': return fillNextGap(ref);
        case 'resume': return playFrom(ref, ref.video.ended ? 0 : ref.video.currentTime);
        case 'scene': return playFrom(ref, getQuestionBank(v)[quizOf(v).i].at);
        case 'more': return stepQuiz(ref, 1);
        case 'prev': return stepQuiz(ref, -1);
        case 'redo':
            delete quizOf(v).picked[getQuestionBank(v)[quizOf(v).i].id];
            return openEndCard(ref);
        case 'off': return setMode('hoc');
        case 'replay': return playFrom(ref, 0);
        case 'next': return goNext(ref.slide);
    }
}

/** Con vật, cơ quan tặng khi giải hết câu của một tập */
const stickerOf = (v) => STICKERS[stickerIndex(v, STICKERS.length)];

function goNext(slide) {
    slide.querySelector('.js-srs-bar').classList.remove('is-open');
    const nextEl = scroller.children[Number(slide.dataset.idx) + 1];
    if (nextEl) nextEl.scrollIntoView({ behavior: 'smooth' });
    else switchTab('library');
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
}

function syncMuteButtons() {
    state.slideRefs.forEach((ref) => {
        ref.video.muted = state.muted;
        ref.unmuteBanner.classList.toggle('hidden', !(state.muted && state.autoplayMutedFallback));
    });
}

/* ==================== BẢNG ⋯: TỐC ĐỘ, TIẾNG, XEM LẠI, DANH SÁCH TẬP ==================== */
const sheet = $('#vh-sheet');

function closeSheet() {
    sheet.classList.add('hidden');
}

function openSheet(ref) {
    ref.slide.appendChild(sheet);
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
          </div>`}${modeSwitch()}${homeLink}`;
        const other = sheet.querySelector('[data-act="other"]');
        if (other) other.onclick = () => {
            switchLesson(ref.slot.video);
            closeSheet();
            goNext(ref.slide);
        };
    };
    render();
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
    awardXp(ref.slide.querySelector('.vh-stage'), bonusXp, xpLbl, v.id);
    popStars(ref.slide.querySelector('.vh-stage'), v, starsOf(v, prev));
    try { navigator.vibrate?.([14, 40, 22]); } catch (_) {}
    updateDueBadge();
    renderDesktopSide(ref.slot);

    const saved = await saveVideoProgress(state.user?.uid, res.nextProgress);
    updateSyncBadge(saved.synced ? 'Đã đồng bộ' : 'Lưu máy', saved.synced);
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
    updateSyncBadge(saved.synced ? 'Đã đồng bộ' : 'Lưu máy', saved.synced);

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

    ref.startRatio = ref.tracker.getRatio();
    ref.engaged = false;
    if (state.taste.known && !state.taste.known.includes(slot.video.id)) {
        state.taste.known.push(slot.video.id);
        saveTaste(state.user?.uid, state.taste);
    }
    applySpeed(ref);
    ref.video.muted = state.muted;
    ref.slide.classList.remove('is-paused');
    closeSheet();
    if (!ref.blobUrl) dropWhole(ref); // chưa tải trọn kịp: nhường mạng cho bản đang phát
    loadAround(idx);
    ref.slide.classList.toggle('is-buffering', ref.video.readyState < 3);
    if (idx >= state.feed.length - 1) growFeed(idx);
    // Phim phát trước, việc phụ (dựng thẻ mới, cột bên) để lúc máy rảnh: lướt không khựng
    idle(() => {
        if (state.feed[state.activeSlotIdx] !== slot) return;
        growFeed(idx);
        renderDesktopSide(slot);
    });
    if (idx > 0) state.touched = true;

    // Quay lại thẻ đang làm dở, tập đã xem hết, hoặc tập ôn (nhớ lại trước rồi mới xem): mở câu hỏi, không phát lại từ đầu
    const c = countSolved(slot.video, state.progressMap[slot.video.id]);
    const askFirst = !ref.asked && /review|rewatch/.test(slot.slotType) && !slot.slotKey.endsWith('__direct') && (slot.slotType === 'review' || c.solved < c.total);
    const backToEnd = ref.completedFired && (ref.video.ended || ref.video.currentTime < 1);
    ref.asked = true;
    const cardFirst = quizOn() && c.total > 0 && (ref.srsBar.classList.contains('is-open') || askFirst || backToEnd);
    if (cardFirst) openEndCard(ref);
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
    if (sheet.parentElement !== scroller.children[keep - 1]) document.body.appendChild(sheet);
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
    popStars(ref.slide, video, had); // trên cả thẻ câu hỏi
    const paid = (quiz.paid ??= new Set()); // làm lại câu vừa đúng thì không cộng điểm lần nữa
    if (ok && !paid.has(q.id)) awardXp(ref.slide.querySelector('.vh-stage'), res.justFinished ? 30 : 15, res.justFinished ? 'Giải hết tập này!' : 'Giải đúng');
    if (ok) paid.add(q.id);
    updateDueBadge();
    renderDesktopSide(ref.slot);
    state.slideRefs.forEach((x) => { if (x.slot.video.id === video.id) paintQuizPill(x); });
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
    if (ref && state.activeTab === 'feed' && !ref.slide.classList.contains('is-paused') && !ref.srsBar.classList.contains('is-open')) {
        ref.video.play().catch(() => {});
    }
}

/* ==================== RENDER FEED & CỘT DESKTOP ==================== */
function renderFeed({ lessonFilter = null, startVideoId = null } = {}) {
    saveUnfinished();
    closeSheet();
    document.body.appendChild(sheet); // giữ lại bảng ⋯ trước khi xóa các slide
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
                        if (prev >= 0) onSlideLeave(prev);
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
    sheet.querySelectorAll('[data-follow]').forEach((b) => { b.outerHTML = followBtn(b.dataset.follow, b.dataset.label); });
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
    $('#vh-side-current').innerHTML = `
      <div style="font-weight:700;color:var(--vh-ink);font-size:15px;margin-bottom:4px;line-height:1.35">${esc(v.title)}</div>
      <div style="font-size:12.5px;margin-bottom:6px;color:var(--vh-ink-2)">${esc(v.subject)} · <b style="color:var(--vh-ink)">${esc(v.lessonTitle)}</b> (Tập ${v.episodeOrder}${v.episodeTotal ? '/' + v.episodeTotal : ''}${v.chapter ? ` · ${esc(v.chapter)}` : ''})</div>
      ${v.summary ? `<div style="font-size:13px;line-height:1.5;color:var(--vh-ink-2)">${esc(v.summary)}</div>` : ''}
      ${claimsHtml}
      ${prog?.intervalDays || state.isAdmin ? `<div style="margin-top:10px;font-size:12px;color:#c084fc;font-weight:600">
        ${[prog?.intervalDays ? `Hẹn ôn sau ${prog.intervalDays} ngày` : '', state.isAdmin ? `Nhánh: ${state.arm}` : ''].filter(Boolean).join(' · ')}
      </div>` : ''}
    `;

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
const WARD_PETS = [[/hô hấp|phổi/i, 'phoi-hit-tho'], [/tiêu hóa|dinh dưỡng/i, 'ruot-nhu-dong'], [/huyết/i, 'hong-cau-cho-oxy'], [/thận|niệu/i, 'than-khoe'], [/tim/i, 'tim-khoe'], [/thần kinh/i, 'nao-suy-nghi'], [/gan|mật/i, 'gan-tui-mat'], [/nhiễm/i, 'bach-cau-duoi-khuan'], [/sản|sơ sinh/i, 'be-ngu']];
const petOf = (trai) => `${STICKER_DIR}${(WARD_PETS.find(([re]) => re.test(trai)) || [0, 'gau-bac-si-vay'])[1]}.webp`;
const HERO_PET = `${STICKER_DIR}tho-nhay-mung.webp`; // người chơi

const starsFor = (v) => starsOf(v, state.progressMap[v.id]);
const sumStars = (list) => list.reduce((n, v) => n + starsFor(v), 0);
const stars = (n, cls = '') => `<span class="vh-stars ${cls}" role="img" aria-label="${n} trên 3 sao">${[1, 2, 3].map((i) => `<i class="fas fa-star ${i <= n ? 'is-on' : ''}" aria-hidden="true"></i>`).join('')}</span>`;
const starCount = (list) => `<span class="vh-star-count"><i class="fas fa-star" aria-hidden="true"></i> ${sumStars(list)}/${list.length * 3}</span>`;

/** Vừa có thêm sao: bung ba sao ngay trên phim */
function popStars(stageEl, v, before) {
    const n = starsFor(v);
    if (ARM_LOCKED || !stageEl || n <= before) return;
    const el = document.createElement('div');
    el.className = 'vh-star-pop';
    el.innerHTML = stars(n);
    stageEl.appendChild(el);
    setTimeout(() => el.remove(), 1900);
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
        list.innerHTML = `${dueBtn}<div class="vh-isle is-empty"><img class="vh-isle-pet" src="${STICKER_DIR}be-ngu.webp" alt=""><b>Đảo ${esc(name)} chưa có phim</b><p>Theo dõi trước, có phim mới là lên luồng.</p>${followBtn(lib.mon ? `${lib.nam}/${lib.mon}` : lib.nam, `Theo dõi ${name}`)}</div>`;
        return;
    }
    const pin = (eps) => {
        const got = sumStars(eps);
        const fresh = eps.some((v) => state.fresh.has(v.id) && !isSeen(v));
        return `<button type="button" class="vh-pin" data-open="${esc(eps[0].lessonId)}">
            <span class="vh-pin-img" style="--p:${Math.round((got / (eps.length * 3)) * 100)}%">${cover(eps.find((v) => !isSeen(v)) || eps[0])}
              ${eps[0].lessonId === nav.v?.lessonId ? `<img class="vh-me" src="${HERO_PET}" alt="Bạn đang ở đây">` : ''}${fresh ? '<em>Mới</em>' : ''}${!ARM_LOCKED && isFollowed(state.follows, lessonPath(eps[0])) ? '<i class="fas fa-check" role="img" aria-label="Đang theo dõi"></i>' : ''}</span>
            <span class="vh-pin-name">${esc(eps[0].lessonTitle)}</span>${starCount(eps)}
          </button>`;
    };
    list.innerHTML = `${dueBtn}<div class="vh-sea">${[...new Set(here.map((v) => v.trai))].map((trai) => {
        const inWard = here.filter((v) => v.trai === trai);
        const ids = [...new Set(inWard.map((v) => v.lessonId))];
        return `<section class="vh-isle">
            <img class="vh-isle-pet" src="${petOf(trai)}" alt="">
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
          <img src="${petOf(eps[0].trai)}" alt="">
          <div><h2 class="vh-page-title">${esc(eps[0].lessonTitle)}</h2>
          <div class="vh-lesson-acts">${starCount(eps)}${followBtn(lessonPath(eps[0]), 'Theo dõi')}</div>
          <p class="vh-star-rule">Xem hết <b>1 sao</b>, đúng nửa số câu <b>2 sao</b>, đúng hết <b>3 sao</b></p></div>
        </header>
        ${questMap(eps, cur)}
      </div>`;
}

const ROAD_X = [25, 38, 62, 75, 62, 38]; // % bề ngang, chừa nửa kia cho tên tập
const ROAD_STEP = 118;

function questMap(eps, cur) {
    const parts = [];
    for (const v of eps) {
        if (!parts.length || parts[parts.length - 1][0].chapter !== v.chapter) parts.push([]);
        parts[parts.length - 1].push(v);
    }
    const stops = [];
    let y = 0;
    const lands = parts.map((c, i) => {
        const top = y;
        y += 150;
        for (const v of c) { stops.push({ v, x: ROAD_X[stops.length % ROAD_X.length], y }); y += ROAD_STEP; }
        y -= 34;
        const n = Math.floor(sumStars(c) / c.length); // đủ ba sao khi mọi tập trong chặng đều ba sao
        return `<section class="vh-land" style="--c:${i % 6};top:${top}px;height:${y - top + 60}px"><div class="vh-sign ${n === 3 ? 'is-full' : ''}"><span><small>Chặng ${i + 1}</small><b>${esc(c[0].chapter || 'Các tập')}</b></span>${stars(n, 'is-big')}${c[0].chapter ? followBtn(c[0].path) : ''}</div></section>`;
    }).join('');
    const end = { x: 50, y: y + 90 };
    const height = end.y + 130;
    const road = (pts) => pts.map((p, i) => (i ? `C${pts[i - 1].x} ${(pts[i - 1].y + p.y) / 2} ${p.x} ${(pts[i - 1].y + p.y) / 2} ${p.x} ${p.y}` : `M${p.x} ${p.y}`)).join('');
    const all = [...stops, end];
    const walked = cur < 0 ? all : stops.slice(0, cur + 1);
    const full = sumStars(eps) === eps.length * 3;
    return `<div class="vh-quest" style="height:${height}px">
        ${lands}
        <section class="vh-land is-goal" style="top:${y}px;height:${height - y}px"></section>
        <svg viewBox="0 0 100 ${height}" preserveAspectRatio="none" aria-hidden="true"><path class="vh-road-edge" d="${road(all)}"/><path class="vh-road" d="${road(all)}"/>${walked.length > 1 ? `<path class="vh-road-done" d="${road(walked)}"/>` : ''}<path class="vh-road-dash" d="${road(all)}"/></svg>
        ${stops.map(({ v, x, y: at }, i) => {
            const left = x < 50;
            const won = countSolved(v, state.progressMap[v.id]);
            return `<button type="button" class="vh-stop js-play-ep ${i === cur ? 'is-now' : ''} ${isSeen(v) ? 'is-seen' : ''} ${left ? '' : 'is-right'}" style="top:${at - 52}px;--x:${left ? x : 100 - x}%" data-lesson="${esc(v.lessonId)}" data-ep="${esc(v.id)}">
              <span class="vh-stop-img">${cover(v)}<i>${v.episodeOrder}</i>${won.total && won.solved === won.total && quizOn() ? `<img class="vh-stop-pet" src="${STICKER_DIR}${stickerOf(v)[0]}.webp" alt="${esc(stickerOf(v)[1])}">` : ''}</span>
              ${i === cur ? `<img class="vh-me" src="${HERO_PET}" alt="Bạn đang ở đây">` : ''}
              <span class="vh-stop-txt"><b>${esc(v.title)}</b><span>${stars(starsFor(v))}${noteOf(v)}</span></span>
            </button>`;
        }).join('')}
        <div class="vh-goal" style="top:${end.y - 56}px"><img src="${petOf(eps[0].trai)}" alt=""><b>${full ? 'Trọn vẹn 3 sao mọi trạm!' : cur < 0 ? 'Đã về đích, còn sao để gom' : 'Đích đến'}</b></div>
      </div>`;
}

/** Đội bạn sưu tầm, cuối trang */
function paintTeam() {
    const team = new Set(state.videos.filter((v) => { const c = countSolved(v, state.progressMap[v.id]); return c.total && c.solved === c.total; }).map((v) => stickerOf(v)[0]));
    $('#vh-team').innerHTML = quizOn() ? `<div class="vh-team">
        <b>Đội của bạn ${team.size}/${STICKERS.length}</b><span>Giải hết câu của một tập là có thêm một bạn</span>
        <div>${STICKERS.map(([f, n]) => `<img src="${STICKER_DIR}${f}.webp" alt="${team.has(f) ? esc(n) : 'Chưa có'}" title="${team.has(f) ? esc(n) : 'Chưa có'}" loading="lazy" class="${team.has(f) ? '' : 'is-off'}">`).join('')}</div>
      </div>` : '';
}

const libScroll = $('#view-library .vh-page-scroll');
let libTop = 0; // mở bài rồi quay ra: về đúng chỗ đang xem
function closeLessonPage() {
    state.libOpen = null;
    renderLibrary();
    libScroll.scrollTop = libTop;
}
function togglePicker(open = $('#vh-picker').hidden) {
    $('#vh-picker').hidden = !open;
    $('#vh-pick-btn').setAttribute('aria-expanded', String(open));
}
// Nút lùi của điện thoại: đang xem phim thì về lại trang bài, đang ở trang bài thì về danh sách
window.addEventListener('popstate', () => {
    if (!state.libOpen) return;
    if (state.activeTab === 'feed') switchTab('library');
    else closeLessonPage();
});

$('#vh-pick-btn').addEventListener('click', () => togglePicker());
$('#view-library').addEventListener('click', (e) => {
    const b = e.target.closest('.js-play-ep, [data-open], [data-close], [data-year], [data-subject]');
    if (!b) return;
    const d = b.dataset;
    if (d.ep) {
        switchTab('feed');
        return renderFeed({ lessonFilter: d.lesson, startVideoId: d.ep });
    }
    if (d.open) {
        libTop = libScroll.scrollTop;
        state.libOpen = d.open;
        history.pushState({ vhLesson: d.open }, '');
        renderLibrary();
        // Mở ra là thấy ngay trạm đang học
        const now = $('#view-library .vh-stop.is-now');
        libScroll.scrollTop = now && now.previousElementSibling?.matches('.vh-stop') ? now.getBoundingClientRect().top + libScroll.scrollTop - innerHeight * 0.42 : 0;
        return;
    }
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

$('#vh-btn-prev')?.addEventListener('click', () => {
    const prevEl = scroller.children[state.activeSlotIdx - 1];
    if (prevEl) prevEl.scrollIntoView({ behavior: 'smooth' });
});

$('#vh-btn-next')?.addEventListener('click', () => {
    const nextEl = scroller.children[state.activeSlotIdx + 1];
    if (nextEl) nextEl.scrollIntoView({ behavior: 'smooth' });
});

/* ==================== TAB 3: BẢNG ĐIỀU KHIỂN NCKH QUỐC TẾ ==================== */
let cachedResearch = null;

async function renderResearchDashboard() {
    const baseUrl = `${location.origin}${location.pathname}`;
    const links = [
        ['Ngẫu nhiên tự động 1:1 (RCT chuẩn)', `${baseUrl}?arm=auto`],
        ['Nhóm Can thiệp (Smart Feed <90% + Đường cong lãng quên)', `${baseUrl}?arm=intervention`],
        ['Nhóm Chứng (Playlist tuần tự đối chứng)', `${baseUrl}?arm=control`],
    ];
    $('#vh-rct-links').innerHTML = links
        .map(
            ([lbl, url]) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:12px;background:var(--vh-surface-2);border:1px solid var(--vh-border)">
            <div style="min-width:0">
              <div style="font-weight:700;font-size:13px;color:var(--vh-ink)">${esc(lbl)}</div>
              <div style="font-size:12px;color:var(--vh-ink-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(url)}</div>
            </div>
            <button type="button" class="vh-btn vh-btn-soft js-copy-url" data-url="${esc(url)}" style="min-height:36px;padding:0 12px;font-size:12px;flex-shrink:0">Chép link</button>
          </div>`
        )
        .join('');
    $('#vh-rct-links').querySelectorAll('.js-copy-url').forEach((b) => {
        b.addEventListener('click', () => {
            navigator.clipboard?.writeText(b.dataset.url);
            showToast('Đã sao chép link nhánh RCT!', 1800);
        });
    });

    $('#vh-rct-summary').innerHTML = `<div class="vh-lesson-card">Đang tải dữ liệu nghiên cứu từ Firestore…</div>`;
    try {
        cachedResearch = await loadAllResearchData();
        const m = summarizeRctMetrics(cachedResearch.progressRows);
        const card = (title, col, d) => `
          <div class="vh-lesson-card" style="border-color:${col}">
            <h3 class="vh-side-title" style="color:${col}">${title}</h3>
            <div class="vh-hero-stats" style="margin-bottom:0">
              <div class="vh-stat-box"><div class="vh-stat-num">${d.participants}</div><div class="vh-stat-lbl">Sinh viên (n)</div></div>
              <div class="vh-stat-box"><div class="vh-stat-num" style="color:var(--vh-mint-bright)">${d.completionRatePct}%</div><div class="vh-stat-lbl">Hoàn thành ≥ 90%</div></div>
              <div class="vh-stat-box"><div class="vh-stat-num" style="color:var(--vh-primary)">${d.requeueRecoveryPct}%</div><div class="vh-stat-lbl">Xem lại sau nhắc &lt;90%</div></div>
              <div class="vh-stat-box"><div class="vh-stat-num">${d.earlySkips}</div><div class="vh-stat-lbl">Lượt lướt sớm &lt;90%</div></div>
              <div class="vh-stat-box"><div class="vh-stat-num">${d.hold2xCount}</div><div class="vh-stat-lbl">Lượt nhấn giữ 2×</div></div>
              <div class="vh-stat-box"><div class="vh-stat-num" style="color:var(--vh-lav)">${d.quizAccuracyPct === null ? '—' : d.quizAccuracyPct + '%'}</div><div class="vh-stat-lbl">Đúng Micro-Quiz</div></div>
            </div>
          </div>`;
        $('#vh-rct-summary').innerHTML =
            card('Nhóm Can thiệp (Smart Feed: <90% + Đường cong lãng quên)', '#4ade80', m.intervention) +
            card('Nhóm Chứng (Playlist tuần tự)', '#fbbf24', m.control) +
            `<div style="font-size:12.5px;color:var(--vh-ink-2);text-align:center">Tổng bản ghi tiến độ: <b>${cachedResearch.progressRows.length}</b> · Tổng log sự kiện bất biến: <b>${cachedResearch.eventRows.length}</b></div>`;
    } catch (err) {
        $('#vh-rct-summary').innerHTML = `<div class="vh-lesson-card" style="color:var(--vh-primary)">Lỗi tải dữ liệu NCKH: ${esc(err.message || err)}</div>`;
    }
}

function downloadCsv(filename, csvText) {
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('#vh-btn-refresh-rct').addEventListener('click', renderResearchDashboard);
$('#vh-btn-export-progress').addEventListener('click', () => {
    if (!cachedResearch) return;
    const csv = buildProgressCsv(cachedResearch.progressRows, state.videosById);
    downloadCsv(`medtok_progress_spss_${new Date().toISOString().slice(0, 10)}.csv`, csv);
});
$('#vh-btn-export-events').addEventListener('click', () => {
    if (!cachedResearch) return;
    const header = 'anon_id,arm,video_id,lesson_id,event_type,watched_ratio,position_sec,playback_rate,is_review,is_requeue,quiz_correct,rating,duration_ms,client_ts';
    const rows = cachedResearch.eventRows.map((e) =>
        [
            e.anonId || anonymizeUid(e.userId),
            e.arm || '',
            e.videoId || '',
            e.lessonId || '',
            e.eventType || '',
            e.watchedRatio ?? '',
            e.positionSec ?? '',
            e.playbackRate ?? '',
            e.isReview ? 1 : 0,
            e.isRequeue ? 1 : 0,
            e.quizCorrect === null || e.quizCorrect === undefined ? '' : e.quizCorrect ? 1 : 0,
            e.rating || '',
            e.durationMs ?? '',
            e.clientTs ? new Date(e.clientTs).toISOString() : '',
        ].join(',')
    );
    downloadCsv(`medtok_events_log_${new Date().toISOString().slice(0, 10)}.csv`, '\uFEFF' + [header, ...rows].join('\r\n'));
});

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

/* ==================== PHÍM TẮT DESKTOP (Space, ↑/↓, ←/→ nhảy 5 giây, giữ → 2×, M tắt tiếng) ==================== */
window.addEventListener('keydown', (e) => {
    if (state.activeTab !== 'feed' || !modal.classList.contains('hidden') || e.altKey || e.ctrlKey || e.metaKey) return;
    const slot = state.feed[state.activeSlotIdx];
    const ref = slot && state.slideRefs.get(slot.slotKey);
    if (!ref) return;

    const cardOpen = ref.srsBar.classList.contains('is-open');
    if (cardOpen && /^[1-6]$/.test(e.key)) {
        ref.srsBar.querySelector(`[data-opt="${e.key - 1}"]`)?.click();
    } else if (cardOpen && e.key === 'Enter' && !e.target.closest('button')) {
        ref.srsBar.querySelector('.vh-btn-primary')?.click();
    } else if (cardOpen && e.code === 'Space') {
        e.preventDefault();
    } else if (cardOpen && /^Arrow(Left|Right)$/.test(e.code)) {
        e.preventDefault();
        stepQuiz(ref, e.code === 'ArrowRight' ? 1 : -1);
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
        const nextEl = scroller.children[state.activeSlotIdx + 1];
        if (nextEl) nextEl.scrollIntoView({ behavior: 'smooth' });
    } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        const prevEl = scroller.children[state.activeSlotIdx - 1];
        if (prevEl) prevEl.scrollIntoView({ behavior: 'smooth' });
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
    saveTaste(state.user?.uid, state.taste);
    const known = new Set(state.taste.known);
    for (const v of state.videos) if (!known.has(v.id) && !state.progressMap[v.id]?.completed) state.fresh.add(v.id);
}

async function bootstrapData() {
    const params = new URLSearchParams(location.search);
    const armParam = params.get('arm');
    state.arm = assignRctArm(state.user?.uid, armParam);

    state.isAdmin = isVideoAdmin(state.user);
    researchTabBtn.style.display = state.isAdmin || params.get('research') === '1' ? 'inline-flex' : 'none';
    addVideoBtn.style.display = state.isAdmin ? 'inline-flex' : 'none';

    updateSyncBadge(state.user ? 'Đang đồng bộ…' : 'Chế độ khách', !!state.user);
    const show = (videos, prog) => {
        state.videos = videos;
        state.videosById = Object.fromEntries(videos.map((v) => [v.id, v]));
        state.progressMap = prog;
        markFresh();
        renderFeed({ lessonFilter: BAI_GOP[lesson] || lesson || null, startVideoId: params.get('v') || null });
    };
    // Danh sách + tiến độ ảnh hưởng thứ tự luồng: giống bản trong máy thì khỏi dựng lại, phim đang phát không bị giật
    const shape = (videos, prog) =>
        videos.map((v) => [v.id, v.videoUrl, v.title, !!prog[v.id]?.completed, !!prog[v.id]?.needsReturn].join()).sort().join('|');
    state.follows = readFollows(state.user?.uid).paths;
    state.taste = readTaste(state.user?.uid);
    state.fresh = new Set();
    const cached = readCachedVideos(state.user);
    cached.videos = applyRoute(cached.videos);
    const lesson = params.get('lesson');
    let shown = null;
    if (cached.videos.length) {
        show(cached.videos, cached.progress);
        shown = shape(cached.videos, cached.progress);
    }
    const [videos, prog, follow] = await Promise.all([
        loadStudyVideos(state.user).then(applyRoute),
        loadUserProgress(state.user?.uid),
        loadFollows(state.user?.uid),
    ]);
    const refollow = follow.paths.join() !== state.follows.join();
    state.follows = follow.paths;
    const active = state.slideRefs.get(state.feed[state.activeSlotIdx]?.slotKey);
    if ((shape(videos, prog) !== shown || refollow) && !(state.touched || active?.video.currentTime > 4)) {
        show(videos, prog);
    } else {
        // Đang xem dở hoặc đang làm câu hỏi: chỉ thay dữ liệu, tập mới sẽ vào luồng ở lần nối thêm kế tiếp
        state.videos = videos;
        state.videosById = Object.fromEntries(videos.map((v) => [v.id, v]));
        state.feed.forEach((x) => { x.video = state.videosById[x.video.id] || x.video; });
        for (const [id, p] of Object.entries(prog)) {
            if ((p.lastWatchedAt || 0) > (state.progressMap[id]?.lastWatchedAt || 0)) state.progressMap[id] = p;
        }
        state.slideRefs.forEach(paintQuizPill);
        const had = state.fresh.size;
        markFresh();
        if ((state.fresh.size > had || refollow) && !ARM_LOCKED) replanTail(); // phim mới đăng hoặc vừa đổi theo dõi ở máy khác: chen vào ngay sau phim đang xem
    }
    if (state.activeTab === 'library') renderLibrary();
    updateDueBadge();
    syncRetentionUI();
    updateSyncBadge(state.user ? 'Firebase OK' : 'Lưu cục bộ', !!state.user);
}

let bootStarted = false;
onSessionUser((u) => {
    const changed = state.user?.uid !== u?.uid;
    if (changed) state.quizzes.clear(), state.touched = false, state.activeSlotIdx = -1; // đổi người: đừng lưu phần xem dở của người trước vào tài khoản mới
    state.user = u;
    if (!bootStarted || changed) {
        bootStarted = true;
        bootstrapData();
    }
});
