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
    groupVideosByLesson,
    insertRequeueCard,
    isReviewDue,
    pickQuestion,
    stickerIndex,
    summarizeRctMetrics,
    tickStreak,
} from './video-feed-core.js';
import {
    isVideoAdmin,
    loadAllResearchData,
    loadStudyVideos,
    readCachedVideos,
    loadUserProgress,
    logResearchEvent,
    saveStudyVideo,
    saveVideoProgress,
} from './video-store.js';

const SPEED_STEPS = [1, 1.25, 1.5, 2];
const HOLD_THRESHOLD_MS = 260;
const DOUBLE_TAP_MS = 240;
const DAILY_GOAL = 5;
const RING_CIRC = 125.7;
const RETENTION_STORAGE_KEY = 'vh_retention_v1';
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
    lessonFilter: null,
    libFilter: 'all',
    retention: loadRetentionState(),
    sessionCombo: 0,
    quizzes: new Map(), // videoId -> { q, chosen }: câu đang làm dở, lướt đi đâu quay lại vẫn còn
    touched: false, // đã đụng vào luồng: không dựng lại từ đầu khi mạng trả dữ liệu về
    trackers: new Map(), // slotKey -> WatchTracker
    slideRefs: new Map(), // slotKey -> { slide, video, ... }
    observer: null,
    toastTimer: null,
    holdKeyActive: false,
};

const $ = (sel) => document.querySelector(sel);
const scroller = $('#vh-scroller');
const toastEl = $('#vh-toast');
const syncLabel = $('#vh-sync-label');
const dueBadge = $('#vh-due-badge');
const researchTabBtn = $('#vh-tab-research');
const addVideoBtn = $('#vh-btn-add-video');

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
function resolveMediaUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s) return '';
    const isDeployed = location.protocol === 'https:' && !/^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
    if (isDeployed) {
        const m = s.match(/^https:\/\/github\.com\/zitthenkne\/webhoctap2\/releases\/download\/([^/?#]+)\/([^/?#]+)$/i);
        if (m) return `../../api/video-stream?tag=${encodeURIComponent(m[1])}&file=${encodeURIComponent(m[2])}&v=2`;
    }
    return s;
}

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
    for (const v of state.videos) {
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
    } else {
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
                : isDone
                    ? `<span class="vh-badge vh-badge-done"><i class="fas fa-check"></i> ${doneLabel(v, prog)}</span>`
                    : prog?.maxWatchedRatio ? '' : '<span class="vh-badge vh-badge-new">Chưa xem</span>';

    const isLiked = state.retention.likedIds.includes(v.id);
    const canQuiz = state.arm === 'intervention'; // nhóm chứng chỉ xem phim, không có câu hỏi

    // Video và ảnh bìa CHƯA gắn src ở đây: loadAround() chỉ nạp tập đang xem và hai tập kề
    slide.innerHTML = `
      <div class="vh-stage">
        <video class="vh-video" playsinline webkit-playsinline preload="none"></video>
        <div class="vh-context-strip">${badgeExtra}${canQuiz ? '<button type="button" class="vh-quiz-pill js-srs"></button>' : ''}</div>
        <div class="vh-speed-pill"><i class="fas fa-forward" aria-hidden="true"></i> Đang tua 2×</div>
        <div class="vh-pause-icon"><i class="fas fa-play" aria-hidden="true"></i></div>
        <button type="button" class="vh-unmute-banner hidden"><i class="fas fa-volume-high" aria-hidden="true"></i> Chạm để bật tiếng</button>
      </div>

      <div class="vh-srs-bar js-srs-bar" role="dialog" aria-label="Chốt bài">
        <div class="vh-srs-head">
          <span class="js-end-head"></span>
          <button type="button" class="vh-icon-btn js-srs-close" aria-label="Đóng"><i class="fas fa-times" aria-hidden="true"></i></button>
        </div>
        <div class="js-end-body"></div>
      </div>

      <div class="vh-bottom-dock">
        <div class="vh-progress-wrap js-scrub" title="Kéo để tua. Chỉ giây xem thật mới tính vào mốc 90%">
          <div class="vh-progress-track">
            <div class="vh-progress-watched js-watched-bar"></div>
            <div class="vh-progress-play js-play-bar"></div>
            <div class="vh-mark-90 js-mark-90" title="Mốc hoàn thành 90%"></div>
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
        watchedBar: slide.querySelector('.js-watched-bar'),
        playBar: slide.querySelector('.js-play-bar'),
        mark90: slide.querySelector('.js-mark-90'),
        ringWrap: slide.querySelector('.js-ring'),
        quizPill: slide.querySelector('.vh-quiz-pill'),
        ringFg: slide.querySelector('.js-ring-fg'),
        timeLabel: slide.querySelector('.js-time-label'),
        srsBar: slide.querySelector('.js-srs-bar'),
        unmuteBanner: slide.querySelector('.vh-unmute-banner'),
    };
    state.slideRefs.set(slot.slotKey, ref);
    paintQuizPill(ref);

    videoEl.addEventListener('loadedmetadata', () => {
        if (videoEl.duration && Number.isFinite(videoEl.duration)) {
            tracker.setDuration(videoEl.duration);
            paintSeen(ref);
            // Xem dở thì mở lại đúng chỗ (-2s): thẻ nhắc xem nốt, tập vừa thoát giữa chừng, hoặc phim bị gỡ khi lướt xa
            const last = state.progressMap[v.id];
            if (last && !last.completed && last.lastPositionSec > 3 && last.lastPositionSec < videoEl.duration - 4) {
                videoEl.currentTime = last.lastPositionSec - 2;
            }
        }
    });

    videoEl.addEventListener('timeupdate', () => {
        const dur = videoEl.duration || v.durationSec || 1;
        const cur = videoEl.currentTime || 0;
        if (!videoEl.paused && !videoEl.seeking && !ref.scrubbing) {
            // Đã xem hết mà phát lại từ đầu: đó là một lượt xem mới. Tua lui giữa chừng thì vẫn là lượt cũ.
            if (cur < 1.5 && tracker.hasCompleted()) startNewViewing(ref);
            tracker.onTimeUpdate(cur, videoEl.playbackRate || 1, performance.now());
        }
        ref.playBar.style.width = `${Math.min(100, (cur / dur) * 100)}%`;
        ref.timeLabel.textContent = `${fmtTime(cur)} / ${fmtTime(dur)}`;
        paintSeen(ref);

        if (tracker.hasCompleted() && !ref.completedFired) {
            ref.completedFired = true;
            onVideoReached90(ref);
        }
        if (ref.fillTo !== null && !videoEl.paused && !videoEl.seeking && cur >= ref.fillTo) fillNextGap(ref);
    });
    // Mọi cú tua (kéo thanh, phím, nút của trình duyệt) đều đi qua đây: cắt mốc để không cộng đoạn bị nhảy qua
    videoEl.addEventListener('seeking', () => tracker.resetCursor());

    // Hết phim mới mở thẻ chốt bài (không che đoạn cuối); nhóm chứng thì phát lại như cũ
    videoEl.addEventListener('ended', () => {
        if (state.arm === 'intervention') {
            openEndCard(ref);
        } else {
            tracker.resetCursor();
            videoEl.currentTime = 0;
            videoEl.play().catch(() => {});
        }
    });

    // Kéo thanh tiến trình (không cộng gian lận vào watchedBuckets nhờ createWatchTracker!)
    const scrub = slide.querySelector('.js-scrub');
    const seekTo = (e) => {
        const rect = scrub.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const dur = videoEl.duration || 0;
        if (dur > 0) {
            tracker.resetCursor();
            videoEl.currentTime = dur * frac;
            ref.playBar.style.width = `${frac * 100}%`;
        }
    };
    scrub.addEventListener('pointerdown', (e) => {
        scrub.setPointerCapture(e.pointerId);
        ref.scrubbing = true;
        ref.fillTo = null;
        seekTo(e);
    });
    scrub.addEventListener('lostpointercapture', () => {
        ref.scrubbing = false;
        tracker.resetCursor();
    });
    scrub.addEventListener('pointermove', (e) => {
        if (scrub.hasPointerCapture(e.pointerId)) seekTo(e);
    });

    // Cử chỉ TikTok chuẩn: Chạm đơn = Pause/Play · Chạm đúp = Thả tim "Thấm" · Nhấn giữ >= 260ms = Tua 2×
    const stage = slide.querySelector('.vh-stage');
    let ptrDown = null;
    let holdTimer = null;
    let singleTapTimer = null;
    let lastTapAt = 0;
    let isHolding2x = false;
    let holdStartAt = 0;

    const endHold2x = () => {
        clearTimeout(holdTimer);
        holdTimer = null;
        if (isHolding2x) {
            isHolding2x = false;
            slide.classList.remove('is-holding-2x');
            videoEl.playbackRate = state.baseSpeed;
            const heldMs = Math.max(0, Date.now() - holdStartAt);
            recordHold2x(v, heldMs, tracker.getRatio(), videoEl.currentTime, slot);
        }
    };

    stage.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button, a, .vh-progress-wrap, .vh-srs-bar')) return;
        ptrDown = { x: e.clientX, y: e.clientY, t: Date.now() };
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
            if (!ptrDown) return;
            clearTimeout(singleTapTimer);
            isHolding2x = true;
            holdStartAt = Date.now();
            videoEl.playbackRate = 2.0;
            if (videoEl.paused) videoEl.play().catch(() => {});
            slide.classList.remove('is-paused');
            slide.classList.add('is-holding-2x');
            try { navigator.vibrate?.(12); } catch (_) {}
        }, HOLD_THRESHOLD_MS);
    });

    stage.addEventListener('pointermove', (e) => {
        if (!ptrDown) return;
        if (Math.hypot(e.clientX - ptrDown.x, e.clientY - ptrDown.y) > 12) {
            clearTimeout(holdTimer);
            holdTimer = null;
            if (!isHolding2x) ptrDown = null;
        }
    });

    stage.addEventListener('pointerup', (e) => {
        if (isHolding2x) {
            endHold2x();
            ptrDown = null;
            return;
        }
        clearTimeout(holdTimer);
        holdTimer = null;
        if (!ptrDown) return;
        const now = Date.now();
        const dt = now - ptrDown.t;
        const dist = Math.hypot(e.clientX - ptrDown.x, e.clientY - ptrDown.y);
        ptrDown = null;
        if (dt < HOLD_THRESHOLD_MS && dist < 12) {
            if (now - lastTapAt < DOUBLE_TAP_MS) {
                clearTimeout(singleTapTimer);
                lastTapAt = 0;
                const box = stage.getBoundingClientRect();
                if (e.clientX - box.left < box.width / 3) skipBack(ref);
                else toggleLikeVideo(v, slide, true, { x: e.clientX, y: e.clientY });
            } else {
                lastTapAt = now;
                singleTapTimer = setTimeout(() => {
                    lastTapAt = 0;
                    if (ref.srsBar.classList.contains('is-open')) closeEndCard();
                    else togglePlay(ref);
                }, DOUBLE_TAP_MS);
            }
        }
    });

    stage.addEventListener('pointercancel', () => {
        clearTimeout(singleTapTimer);
        endHold2x();
        ptrDown = null;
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
            if (has) return;
            const poster = resolveMediaUrl(slot.video.posterUrl);
            if (poster) ref.video.poster = poster;
            ref.video.preload = i < idx ? 'metadata' : 'auto';
            ref.video.src = resolveMediaUrl(slot.video.videoUrl);
        } else if (has && gap > 2) {
            ref.video.removeAttribute('src');
            ref.video.load();
        }
    });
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
    const stops = ref.tracker.getSegments().split(',').filter(Boolean).flatMap((x) => {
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
    nextQuestion(ref.slot.video.id);
}

/** Câu đã trả lời thì lượt sau hỏi câu khác; câu chưa trả lời thì giữ nguyên */
function nextQuestion(videoId) {
    if (state.quizzes.get(videoId)?.chosen != null) state.quizzes.delete(videoId);
}

function skipBack(ref) {
    ref.tracker.resetCursor();
    ref.video.currentTime = Math.max(0, ref.video.currentTime - 5);
    showToast('Lùi 5 giây', 900);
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
    ref.tracker.resetCursor();
    ref.video.currentTime = sec;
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

    if (!state.quizzes.has(v.id)) state.quizzes.set(v.id, { q: pickQuestion(v, state.progressMap[v.id]), chosen: null });
    const { q, chosen, justFinished } = state.quizzes.get(v.id);
    const done = chosen !== null;
    const ok = chosen === q.correctIndex;
    const c = countSolved(v, state.progressMap[v.id]);
    const left = c.total - c.solved;
    head.innerHTML = `Đã giải ${c.solved}/${c.total} <span class="vh-pips" aria-hidden="true">${Array.from({ length: c.total }, (_, i) => `<i class="${i < c.solved ? 'on' : ''}"></i>`).join('')}</span>`;
    const gift = justFinished ? stickerOf(v) : null;
    body.innerHTML = `
      ${gift ? `<div class="vh-gift"><img src="${STICKER_DIR}${gift[0]}.webp" alt=""><div><b>${esc(gift[1])} về đội bạn!</b><span>Giải hết ${c.total} câu của tập này. Xem cả đội ở tab Theo bài.</span></div></div>` : ''}
      ${q.tag ? `<span class="vh-mq-tag">${esc(q.tag)}</span>` : ''}
      <div class="vh-mq-q ${q.question.length > 150 ? 'is-long' : ''}">${rich(q.question)}</div>
      ${done ? `<div class="vh-mq-verdict ${ok ? 'ok' : 'no'}" role="status">${ok ? 'Đúng rồi!' : `Chưa đúng. Đáp án là ${String.fromCharCode(65 + q.correctIndex)}.`}</div>` : ''}
      <div class="vh-mq-opts">
        ${q.options.map((opt, i) => `<button type="button" class="vh-mq-opt ${done ? (i === q.correctIndex ? 'correct' : i === chosen ? 'wrong' : 'dim') : ''}" data-opt="${i}" ${done ? 'aria-disabled="true"' : ''}>
          <b>${String.fromCharCode(65 + i)}</b><span>${esc(opt)}${done && q.why?.[i] ? `<small>${rich(q.why[i])}</small>` : ''}</span></button>`).join('')}
      </div>
      ${done ? `
        ${q.note ? `<div class="vh-mq-note">${rich(q.note)}</div>` : ''}
        ${q.source ? `<div class="vh-src">Nguồn: ${esc(q.source)}</div>` : ''}
        ${!ok && q.at ? btn('scene', `Xem lại đoạn có đáp án (${fmtTime(q.at)})`, false) : ''}
        ${left ? btn('more', `Câu kế · còn ${left}`, true) : ''}
        ${btn('next', nextLbl, !left)}
        ${btn('replay', 'Xem lại phim từ đầu', false)}` : `
        ${seenAll || ref.video.currentTime > 1 ? '' : btn('resume', 'Xem phim trước đã', false)}
        <button type="button" class="vh-skip-q" data-end="next">Lướt tiếp, để câu này sau</button>`}
      ${watchNote}`;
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
        const quiz = state.quizzes.get(v.id);
        if (!quiz || quiz.chosen !== null) return;
        quiz.chosen = Number(b.dataset.opt);
        const saving = recordQuizAnswer(ref, quiz);
        renderEndCard(ref);
        ref.srsBar.querySelector('.vh-mq-verdict')?.scrollIntoView({ block: 'nearest' });
        return saving;
    }
    switch (b.dataset.end) {
        case 'fill': return fillNextGap(ref);
        case 'resume': return playFrom(ref, ref.video.ended ? 0 : ref.video.currentTime);
        case 'scene': return playFrom(ref, state.quizzes.get(v.id).q.at);
        case 'more':
            nextQuestion(v.id);
            return openEndCard(ref);
        case 'replay': return playFrom(ref, 0);
        case 'next': return goNext(ref.slide);
    }
}

/** Con vật, cơ quan tặng khi giải hết câu của một tập */
const stickerOf = (v) => STICKERS[stickerIndex(v, STICKERS.length)];

function goNext(slide) {
    nextQuestion(state.feed[Number(slide.dataset.idx)]?.video.id);
    slide.querySelector('.js-srs-bar').classList.remove('is-open');
    const nextEl = scroller.children[Number(slide.dataset.idx) + 1];
    if (nextEl) nextEl.scrollIntoView({ behavior: 'smooth' });
    else switchTab('library');
}

function togglePlay(ref) {
    // Đang phát câm do trình duyệt chặn tiếng: cú chạm đầu tiên là bật tiếng, không phải dừng
    if (state.autoplayMutedFallback && !ref.video.paused) return setMuted(false);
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
    };
    render();
    sheet.querySelector('.js-sheet-ctl').onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.speed) {
            state.baseSpeed = Number(b.dataset.speed);
            ref.video.playbackRate = state.baseSpeed;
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
    state.sessionCombo += 1;
    const bonusXp = state.sessionCombo >= 2 ? 15 : 10;
    const xpLbl = state.arm === 'intervention' ? `Ôn lại sau ${res.nextProgress.intervalDays} ngày` : 'Đạt mốc 90%';
    awardXp(ref.slide.querySelector('.vh-stage'), bonusXp, xpLbl, v.id);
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

async function onSlideLeave(prevIdx) {
    const prevSlot = state.feed[prevIdx];
    if (!prevSlot) return;
    const ref = state.slideRefs.get(prevSlot.slotKey);
    if (!ref) return;

    ref.video.pause();
    ref.tracker.resetCursor();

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

    if (res.shouldRequeue) {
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
        showToast(`Mới xem ${pct}%, 2 video nữa nhắc lại nha`, 3200);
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

    ref.video.playbackRate = state.baseSpeed;
    ref.video.muted = state.muted;
    ref.slide.classList.remove('is-paused');
    closeSheet();
    growFeed(idx);
    loadAround(idx);
    if (idx > 0) state.touched = true;

    // Quay lại thẻ đang làm dở, tập đã xem hết, hoặc tập ôn (nhớ lại trước rồi mới xem): mở câu hỏi, không phát lại từ đầu
    const c = countSolved(slot.video, state.progressMap[slot.video.id]);
    const askFirst = !ref.asked && /review|rewatch/.test(slot.slotType) && !slot.slotKey.endsWith('__direct') && (slot.slotType === 'review' || c.solved < c.total);
    const backToEnd = ref.completedFired && (ref.video.ended || ref.video.currentTime < 1);
    ref.asked = true;
    const cardFirst = state.arm === 'intervention' && c.total > 0 && (ref.srsBar.classList.contains('is-open') || askFirst || backToEnd);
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

    renderDesktopSide(slot);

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

/** Gần cuối luồng thì nối thêm: tập chưa xem trước, rồi tập cũ còn câu chưa giải. Không bao giờ hết phim. */
function growFeed(idx) {
    if (idx < state.feed.length - 3) return;
    const from = state.feed.length;
    state.feed = extendFeed(state.feed, { videos: state.videos, progressMap: state.progressMap, arm: state.arm, lessonFilter: state.lessonFilter });
    state.feed.slice(from).forEach((slot, i) => {
        const el = createSlideElement(slot, from + i);
        scroller.appendChild(el);
        state.observer?.observe(el);
    });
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

async function recordQuizAnswer(ref, quiz) {
    const ok = quiz.chosen === quiz.q.correctIndex;
    const { video, slotType } = ref.slot;
    const res = applyQuizAnswer(state.progressMap[video.id] || blankProgress(video, ref.slot), video, quiz.q.id, ok);
    quiz.justFinished = res.justFinished;
    state.progressMap[video.id] = res.next;
    if (ok) awardXp(ref.slide.querySelector('.vh-stage'), res.justFinished ? 30 : 15, res.justFinished ? 'Giải hết tập này!' : 'Giải đúng');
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
    state.feed = buildSmartFeed({
        videos: state.videos,
        progressMap: state.progressMap,
        arm: state.arm,
        lessonFilter,
        startVideoId,
    });

    if (state.observer) state.observer.disconnect();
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
                if (ent.isIntersecting && ent.intersectionRatio >= 0.72) {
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
        { root: scroller, threshold: [0.72] }
    );

    state.feed.forEach((slot, idx) => {
        const el = createSlideElement(slot, idx);
        scroller.appendChild(el);
        state.observer.observe(el);
    });

    scroller.scrollTop = 0;
    // Kích hoạt ngay slide đầu tiên
    state.activeSlotIdx = 0;
    onSlideEnter(0);
}

function renderDesktopSide(slot) {
    const v = slot.video;
    const prog = state.progressMap[v.id];
    const claimsHtml = Array.isArray(v.claims) && v.claims.length
        ? `<div class="vh-src">Nguồn: ${esc(v.claims.join(' · '))}</div>`
        : '';
    $('#vh-side-current').innerHTML = `
      <div style="font-weight:700;color:var(--vh-ink);font-size:15px;margin-bottom:4px;line-height:1.35">${esc(v.title)}</div>
      <div style="font-size:12.5px;margin-bottom:6px;color:var(--vh-ink-2)">${esc(v.subject)} · <b style="color:var(--vh-ink)">${esc(v.lessonTitle)}</b> (Tập ${v.episodeOrder}${v.episodeTotal ? '/' + v.episodeTotal : ''})</div>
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
    return [c.solved < c.total ? `Đã xem · ${c.solved}/${c.total}` : '✓ Thuộc'];
}

function renderEpisodeRows(epWrap, v) {
    const sameLesson = state.videos
        .filter((x) => x.lessonId === v.lessonId)
        .sort((a, b) => (a.episodeOrder || 0) - (b.episodeOrder || 0));
    epWrap.innerHTML = sameLesson
        .map((ep) => {
            const p = state.progressMap[ep.id];
            const pct = Math.round((p?.maxWatchedRatio || 0) * 100);
            const isCur = ep.id === v.id;
            const cls = [p?.completed ? 'is-done' : p?.needsReturn ? 'is-requeue' : '', isCur ? 'is-current' : ''].filter(Boolean).join(' ');
            return `<button type="button" class="vh-ep-row ${cls}" data-jump="${esc(ep.id)}">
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
function renderLibrary() {
    const now = Date.now();
    const groups = groupVideosByLesson(state.videos, state.progressMap, now);
    let totalDone = 0, totalDue = 0;
    for (const v of state.videos) {
        const p = state.progressMap[v.id];
        if (p?.completed) totalDone++;
        if (isReviewDue(p, now)) totalDue++;
    }

    const unseen = state.videos.length - totalDone;
    const team = new Set(state.videos.filter((v) => { const c = countSolved(v, state.progressMap[v.id]); return c.total && c.solved === c.total; }).map((v) => stickerOf(v)[0]));
    $('#vh-n-unseen').textContent = unseen ? `(${unseen})` : '';
    $('#vh-hero-stats').innerHTML = `
      <div class="vh-stat-box">
        <div class="vh-stat-num" style="color:var(--vh-primary)">${unseen}</div>
        <div class="vh-stat-lbl">Tập chưa xem hết</div>
      </div>
      <div class="vh-stat-box">
        <div class="vh-stat-num" style="color:var(--vh-mint)">${totalDone}/${state.videos.length}</div>
        <div class="vh-stat-lbl">Tập đã xem hết</div>
      </div>
      <div class="vh-stat-box">
        <div class="vh-stat-num" style="color:var(--vh-lav)">${totalDue}</div>
        <div class="vh-stat-lbl">Đến hạn ôn hôm nay</div>
      </div>
      ${state.arm === 'intervention' ? `<div class="vh-team">
        <b>Đội của bạn ${team.size}/${STICKERS.length}</b><span>Giải hết câu của một tập là có thêm một bạn</span>
        <div>${STICKERS.map(([f, n]) => `<img src="${STICKER_DIR}${f}.webp" alt="${team.has(f) ? esc(n) : 'Chưa có'}" title="${team.has(f) ? esc(n) : 'Chưa có'}" loading="lazy" class="${team.has(f) ? '' : 'is-off'}">`).join('')}</div>
      </div>` : ''}
    `;

    const filteredGroups = groups
        .map((g) => ({
            ...g,
            lessons: g.lessons
                .map((les) => ({
                    ...les,
                    episodes: les.episodes.filter((ep) => {
                        if (state.libFilter === 'due') return ep.isDue;
                        if (state.libFilter === 'unseen') return !ep.completed;
                        if (state.libFilter === 'done') return ep.completed;
                        return true;
                    }),
                }))
                .filter((les) => les.episodes.length > 0),
        }))
        .filter((g) => g.lessons.length > 0);

    const listEl = $('#vh-library-list');
    if (filteredGroups.length === 0) {
        listEl.innerHTML = `<div class="vh-lesson-card" style="text-align:center;padding:34px;color:var(--vh-ink-2)">Không có tập video nào trong bộ lọc này.</div>`;
        return;
    }

    listEl.innerHTML = filteredGroups
        .map(
            (g) => `
          <h2 class="vh-subject-title"><i class="fas fa-book-medical" style="color:var(--vh-primary)" aria-hidden="true"></i> ${esc(g.subject)}</h2>
          ${g.lessons
              .map(
                  (les) => {
                      const pctLesson = les.episodes.length ? Math.round((les.completedCount / les.episodes.length) * 100) : 0;
                      return `
                <div class="vh-lesson-card">
                  <div class="vh-lesson-head">
                    <div>
                      <h3 class="vh-lesson-name">${esc(les.lessonTitle)}</h3>
                      <div style="font-size:12.5px;color:var(--vh-ink-2);margin-top:2px">
                        ${les.completedCount}/${les.episodes.length} tập đã xem hết
                        ${les.dueCount ? ` · <b style="color:var(--vh-lav)">${les.dueCount} tập đến hạn ôn</b>` : ''}
                        ${les.needsReturnCount ? ` · <b style="color:var(--vh-primary)">${les.needsReturnCount} tập xem dở</b>` : ''}
                      </div>
                    </div>
                    <button type="button" class="vh-btn vh-btn-soft js-play-lesson" data-lesson="${esc(les.lessonId)}" style="min-height:40px;padding:0 14px;font-size:13.5px">
                      <i class="fas fa-play" aria-hidden="true"></i> Học bài này
                    </button>
                  </div>
                  <div class="vh-lesson-bar"><div style="width:${pctLesson}%"></div></div>
                  <div class="vh-grid">
                    ${les.episodes
                        .map((ep) => {
                            const poster = resolveMediaUrl(ep.posterUrl);
                            const tag = ep.isDue ? ['due', 'Ôn hôm nay'] : ep.completed ? ['done', ...chipDone(ep)] : ep.watchedPct > 0 ? ['requeue', `Dở ${ep.watchedPct}%`] : ['new', 'Chưa xem'];
                            return `<button type="button" class="vh-card js-play-ep ${ep.completed ? 'is-seen' : ''}" data-lesson="${esc(les.lessonId)}" data-ep="${esc(ep.id)}">
                              <span class="vh-card-img">
                                ${poster ? `<img src="${esc(poster)}" alt="" loading="lazy" decoding="async">` : ''}
                                <b class="vh-card-num">${ep.episodeOrder || 1}</b>
                                <span class="vh-chip vh-chip-${tag[0]}">${tag[1]}</span>
                                <span class="vh-card-time">${fmtTime(ep.durationSec)}</span>
                                <span class="vh-card-bar"><span style="width:${ep.completed ? 100 : ep.watchedPct}%"></span></span>
                              </span>
                              <span class="vh-card-title">${esc(ep.title)}</span>
                            </button>`;
                        })
                        .join('')}
                  </div>
                </div>`;
                  }
              )
              .join('')}
        `
        )
        .join('');

    listEl.querySelectorAll('.js-play-lesson').forEach((btn) => {
        btn.addEventListener('click', () => {
            switchTab('feed');
            renderFeed({ lessonFilter: btn.dataset.lesson });
        });
    });

    listEl.querySelectorAll('.js-play-ep').forEach((btn) => {
        btn.addEventListener('click', () => {
            switchTab('feed');
            renderFeed({ lessonFilter: btn.dataset.lesson, startVideoId: btn.dataset.ep });
        });
    });
}

$('#vh-btn-resume-smart').addEventListener('click', () => {
    switchTab('feed');
    renderFeed({ lessonFilter: null });
});

$('#vh-btn-prev')?.addEventListener('click', () => {
    const prevEl = scroller.children[state.activeSlotIdx - 1];
    if (prevEl) prevEl.scrollIntoView({ behavior: 'smooth' });
});

$('#vh-btn-next')?.addEventListener('click', () => {
    const nextEl = scroller.children[state.activeSlotIdx + 1];
    if (nextEl) nextEl.scrollIntoView({ behavior: 'smooth' });
});

document.querySelectorAll('#vh-lib-filters .vh-filter-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
        state.libFilter = chip.dataset.filter || 'all';
        document.querySelectorAll('#vh-lib-filters .vh-filter-chip').forEach((c) => c.classList.toggle('is-active', c === chip));
        renderLibrary();
    });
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

/* ==================== PHÍM TẮT DESKTOP (Space, ↑/↓, Giữ → tua 2×) ==================== */
window.addEventListener('keydown', (e) => {
    if (state.activeTab !== 'feed' || !modal.classList.contains('hidden')) return;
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
    } else if (e.code === 'ArrowLeft') {
        skipBack(ref);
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
    } else if (e.code === 'ArrowRight' && !state.holdKeyActive) {
        state.holdKeyActive = true;
        ref.video.playbackRate = 2.0;
        ref.slide.classList.add('is-holding-2x');
    }
});

window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowRight' && state.holdKeyActive) {
        state.holdKeyActive = false;
        const slot = state.feed[state.activeSlotIdx];
        const ref = slot && state.slideRefs.get(slot.slotKey);
        if (ref) {
            ref.video.playbackRate = state.baseSpeed;
            ref.slide.classList.remove('is-holding-2x');
        }
    }
});

/* ==================== KHỞI ĐỘNG & ĐỒNG BỘ FIREBASE ==================== */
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
        renderFeed({ lessonFilter: params.get('lesson') || null, startVideoId: params.get('v') || null });
    };
    // Danh sách + tiến độ ảnh hưởng thứ tự luồng: giống bản trong máy thì khỏi dựng lại, phim đang phát không bị giật
    const shape = (videos, prog) =>
        videos.map((v) => [v.id, v.videoUrl, v.title, !!prog[v.id]?.completed, !!prog[v.id]?.needsReturn].join()).sort().join('|');
    const cached = readCachedVideos(state.user);
    let shown = null;
    if (cached.videos.length) {
        show(cached.videos, cached.progress);
        shown = shape(cached.videos, cached.progress);
    }
    const [videos, prog] = await Promise.all([
        loadStudyVideos(state.user),
        loadUserProgress(state.user?.uid),
    ]);
    const active = state.slideRefs.get(state.feed[state.activeSlotIdx]?.slotKey);
    if (shape(videos, prog) !== shown && !(state.touched || active?.video.currentTime > 4)) {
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
    }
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
