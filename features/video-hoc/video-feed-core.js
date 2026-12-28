/**
 * features/video-hoc/video-feed-core.js
 * Lõi thuật toán học Video dọc kiểu TikTok chuẩn NCKH (thuần ES Module, 0 phụ thuộc DOM/Firebase -> unit test 100%).
 *
 * 4 cơ chế cốt lõi:
 *  1. Sắp xếp đúng thứ tự chương trình: Môn -> Bài (lessonOrder) -> Tập (episodeOrder)
 *  2. Cổng chống lướt vô thức < 90%: đo thời lượng XEM THỰC bằng tập giây rời rạc (chống kéo tua gian lận);
 *     nếu lướt qua trước 90% -> đánh dấu needsReturn=true và tự động chèn lại sau 1–2 video!
 *  3. Đường cong lãng quên (Ebbinghaus / SM-2): 1 -> 3 -> 7 -> 14 -> 30 -> 60 ngày,
 *     tự động xen kẽ video cũ đến hạn ôn vào giữa luồng học mới (giữ nguyên thứ tự tập mới!).
 *  4. Hạ tầng RCT 2 nhánh (intervention vs control) + ẩn danh hoá & xuất CSV chạy SPSS/R.
 */

export const COMPLETION_THRESHOLD = 0.9;
export const EARLY_SKIP_MIN_RATIO = 0.04; // lướt dưới 4% (< ~2-3s) coi như mới lướt qua xem tiêu đề, >= 4% mà < 90% tính là xem dở bỏ ngang
export const SRS_INTERVALS_DAYS = [1, 3, 7, 14, 30, 60];
export const DAY_MS = 86_400_000;
export const INTERLEAVE_REVIEW_EVERY = 2; // cứ 2 video mới chèn 1 video cũ đến hạn ôn
export const REQUEUE_AFTER_CARDS = 2;     // video xem dở <90% sẽ quay lại sau 1-2 video

/** Chuẩn hoá và sắp xếp video đúng thứ tự học (Môn -> Thứ tự bài -> Thứ tự tập -> Ngày tạo) */
export function sortVideosCurriculum(videos) {
    return [...(videos || [])].sort((a, b) => {
        const subA = String(a.subject || '');
        const subB = String(b.subject || '');
        const subOrdA = Number.isFinite(a.subjectOrder) ? a.subjectOrder : 9999;
        const subOrdB = Number.isFinite(b.subjectOrder) ? b.subjectOrder : 9999;
        if (subOrdA !== subOrdB) return subOrdA - subOrdB;
        if (subA !== subB) return subA.localeCompare(subB, 'vi');

        const lesOrdA = Number.isFinite(a.lessonOrder) ? a.lessonOrder : 9999;
        const lesOrdB = Number.isFinite(b.lessonOrder) ? b.lessonOrder : 9999;
        if (lesOrdA !== lesOrdB) return lesOrdA - lesOrdB;

        const lesA = String(a.lessonTitle || a.lessonId || '');
        const lesB = String(b.lessonTitle || b.lessonId || '');
        if (lesA !== lesB) return lesA.localeCompare(lesB, 'vi');

        const epA = Number.isFinite(a.episodeOrder) ? a.episodeOrder : 9999;
        const epB = Number.isFinite(b.episodeOrder) ? b.episodeOrder : 9999;
        if (epA !== epB) return epA - epB;

        return String(a.id || '').localeCompare(String(b.id || ''));
    });
}

/** Gom nhóm video gọn gàng theo Môn -> Bài -> Tập theo thứ tự (cho Tab Thư viện) */
export function groupVideosByLesson(videos, progressMap = {}, nowMs = Date.now()) {
    const sorted = sortVideosCurriculum(videos);
    const subjectsMap = new Map();

    for (const v of sorted) {
        const subject = v.subject || 'Chưa phân môn';
        if (!subjectsMap.has(subject)) {
            subjectsMap.set(subject, {
                subject,
                subjectOrder: Number.isFinite(v.subjectOrder) ? v.subjectOrder : 9999,
                lessonsMap: new Map(),
            });
        }
        const subObj = subjectsMap.get(subject);
        const lessonKey = v.lessonId || v.lessonTitle || 'chung';
        if (!subObj.lessonsMap.has(lessonKey)) {
            subObj.lessonsMap.set(lessonKey, {
                lessonId: lessonKey,
                lessonTitle: v.lessonTitle || 'Bài học chung',
                lessonOrder: Number.isFinite(v.lessonOrder) ? v.lessonOrder : 9999,
                subject,
                episodes: [],
                completedCount: 0,
                dueCount: 0,
                needsReturnCount: 0,
            });
        }
        const les = subObj.lessonsMap.get(lessonKey);
        const prog = progressMap[v.id] || null;
        const completed = !!(prog && (prog.completed || (prog.maxWatchedRatio || 0) >= COMPLETION_THRESHOLD));
        const isDue = isReviewDue(prog, nowMs);
        const needsReturn = !!(prog && prog.needsReturn && !completed);

        if (completed) les.completedCount++;
        if (isDue) les.dueCount++;
        if (needsReturn) les.needsReturnCount++;

        les.episodes.push({
            ...v,
            progress: prog,
            completed,
            isDue,
            needsReturn,
            watchedPct: Math.round(Math.min(1, prog?.maxWatchedRatio || 0) * 100),
        });
    }

    return Array.from(subjectsMap.values())
        .sort((a, b) => a.subjectOrder - b.subjectOrder || a.subject.localeCompare(b.subject, 'vi'))
        .map((s) => ({
            subject: s.subject,
            lessons: Array.from(s.lessonsMap.values()).sort(
                (a, b) => a.lessonOrder - b.lessonOrder || a.lessonTitle.localeCompare(b.lessonTitle, 'vi')
            ),
        }));
}

/** Kiểm tra 1 video đã học xong có đến hạn ôn theo đường cong lãng quên chưa */
export function isReviewDue(prog, nowMs = Date.now()) {
    if (!prog || !prog.completed) return false;
    const due = typeof prog.dueAt === 'number' ? prog.dueAt : null;
    return due !== null && due <= nowMs;
}

/**
 * Tính lịch Đường Cong Lãng Quên tiếp theo khi hoàn tất >= 90% hoặc bấm đánh giá / làm Micro-Quiz.
 * rating: 'again' (quên -> 1 ngày) | 'hard' (hơi mờ -> giữ hoặc +1 bậc chậm) | 'good' (nhớ -> +1 bậc chuẩn) | 'easy' (rất rõ -> +2 bậc)
 */
export function computeNextForgettingSchedule(prevProg, rating = 'good', nowMs = Date.now()) {
    const prevStage = Number.isInteger(prevProg?.srsStage) ? prevProg.srsStage : 0;
    let nextStage = prevStage;

    if (rating === 'again') {
        nextStage = 1; // quay lại mốc 1 ngày
    } else if (rating === 'hard') {
        nextStage = Math.max(1, prevStage); // giữ nguyên chu kỳ hiện tại để củng cố
    } else if (rating === 'easy') {
        nextStage = Math.min(SRS_INTERVALS_DAYS.length, prevStage + 2);
    } else {
        // 'good' mặc định
        nextStage = Math.min(SRS_INTERVALS_DAYS.length, prevStage + 1);
    }

    const idx = Math.max(0, Math.min(SRS_INTERVALS_DAYS.length - 1, nextStage - 1));
    const intervalDays = SRS_INTERVALS_DAYS[idx];
    return {
        srsStage: nextStage,
        intervalDays,
        dueAt: nowMs + intervalDays * DAY_MS,
        lastRating: rating,
    };
}

/**
 * Bộ đo thời gian xem thực theo từng giây rời rạc (Anti-Seek-Cheat Watch Tracker).
 * Chỉ tính những giây thực sự đã phát qua (không cho kéo thanh tua vọt lên 95% để qua cổng 90%!).
 */
export function createWatchTracker(durationSec = 0) {
    let duration = Math.max(0, Number(durationSec) || 0);
    const watchedBuckets = new Set();
    let lastTickTime = null;
    let totalWatchSec = 0;

    return {
        setDuration(d) {
            if (Number.isFinite(d) && d > 0) duration = d;
        },
        resetCursor() {
            lastTickTime = null;
        },
        /** Gọi liên tục trong sự kiện `timeupdate` khi video đang phát (không paused) */
        onTimeUpdate(currentTimeSec, playbackRate = 1) {
            if (!Number.isFinite(currentTimeSec) || currentTimeSec < 0) return this.getRatio();
            if (lastTickTime !== null) {
                const delta = currentTimeSec - lastTickTime;
                // Cho phép bước nhảy tự nhiên theo tốc độ phát (tối đa ~2.5s khi tua 2x); nhảy lớn hơn coi là kéo thanh tua!
                const maxNaturalDelta = Math.max(1.5, playbackRate * 1.4);
                if (delta > 0 && delta <= maxNaturalDelta) {
                    const startSec = Math.floor(lastTickTime);
                    const endSec = Math.floor(currentTimeSec);
                    for (let s = startSec; s <= endSec; s++) {
                        if (s >= 0 && (duration <= 0 || s < Math.ceil(duration))) {
                            watchedBuckets.add(s);
                        }
                    }
                    totalWatchSec += delta / Math.max(0.5, playbackRate);
                }
            } else {
                watchedBuckets.add(Math.floor(currentTimeSec));
            }
            lastTickTime = currentTimeSec;
            return this.getRatio();
        },
        /** Khôi phục phần đã xem trước đó (khi user quay lại xem nốt) */
        seedFromRatio(prevRatio) {
            if (duration <= 0 || !Number.isFinite(prevRatio) || prevRatio <= 0) return;
            const capped = Math.min(0.89, prevRatio); // chưa xong thì tối đa seed tới 89%
            const n = Math.floor(duration * capped);
            for (let s = 0; s < n; s++) watchedBuckets.add(s);
        },
        getRatio() {
            if (duration <= 0) return 0;
            const totalBuckets = Math.max(1, Math.floor(duration));
            return Math.min(1, watchedBuckets.size / totalBuckets);
        },
        getTotalWatchSec() {
            return Math.round(totalWatchSec * 10) / 10;
        },
        hasCompleted() {
            return this.getRatio() >= COMPLETION_THRESHOLD;
        },
    };
}

/**
 * Xử lý trạng thái khi người học lướt rời khỏi 1 video (hoặc xem xong >= 90%).
 * Trả về object tiến độ mới + loại sự kiện telemetry NCKH cần ghi.
 */
export function evaluateVideoExit({
    prevProg,
    video,
    sessionRatio,
    positionSec,
    wasRequeue = false,
    wasReview = false,
    arm = 'intervention',
    sessionWatchSec = 0,
    nowMs = Date.now(),
}) {
    const prev = prevProg || {};
    const safeRatio = Math.max(0, Math.min(1, Number(sessionRatio) || 0));
    const maxWatchedRatio = Math.max(Number(prev.maxWatchedRatio) || 0, safeRatio);
    const alreadyCompleted = !!prev.completed;
    const reached90Now = safeRatio >= COMPLETION_THRESHOLD;
    const isNowCompleted = alreadyCompleted || reached90Now;

    let eventType = null;
    let needsReturn = !!prev.needsReturn;
    let skippedEarlyCount = Number(prev.skippedEarlyCount) || 0;
    let completedCount = Number(prev.completedCount) || 0;
    let requeueCompletedCount = Number(prev.requeueCompletedCount) || 0;
    let srs = {
        srsStage: Number(prev.srsStage) || 0,
        intervalDays: Number(prev.intervalDays) || 0,
        dueAt: typeof prev.dueAt === 'number' ? prev.dueAt : null,
        lastRating: prev.lastRating || null,
    };

    if (reached90Now) {
        needsReturn = false;
        completedCount += 1;
        if (wasRequeue) {
            requeueCompletedCount += 1;
            eventType = 'requeue_complete';
        } else if (wasReview) {
            eventType = 'review_complete';
        } else {
            eventType = 'complete_90';
        }
        // Lần đầu hoàn thành hoặc đang ôn tập đến hạn -> cập nhật Đường cong lãng quên!
        if (!alreadyCompleted || wasReview || isReviewDue(prev, nowMs)) {
            srs = computeNextForgettingSchedule(prev, 'good', nowMs);
        }
    } else if (!alreadyCompleted && safeRatio >= EARLY_SKIP_MIN_RATIO && safeRatio < COMPLETION_THRESHOLD) {
        // Vô thức lướt đi khi chưa xem đủ 90%!
        needsReturn = true;
        skippedEarlyCount += 1;
        eventType = 'early_skip';
    }

    const nextProgress = {
        videoId: video.id,
        lessonId: video.lessonId || '',
        arm,
        maxWatchedRatio: Math.round(maxWatchedRatio * 1000) / 1000,
        lastPositionSec: reached90Now ? 0 : Math.round((Number(positionSec) || 0) * 10) / 10,
        completed: isNowCompleted,
        needsReturn,
        completedCount,
        skippedEarlyCount,
        requeueCompletedCount,
        srsStage: srs.srsStage,
        intervalDays: srs.intervalDays,
        dueAt: srs.dueAt,
        lastRating: srs.lastRating,
        hold2xMs: Number(prev.hold2xMs) || 0,
        hold2xCount: Number(prev.hold2xCount) || 0,
        totalWatchSec: Math.round(((Number(prev.totalWatchSec) || 0) + (Number(sessionWatchSec) || 0)) * 10) / 10,
        microQuizAttempts: Number(prev.microQuizAttempts) || 0,
        microQuizCorrect: Number(prev.microQuizCorrect) || 0,
        lastWatchedAt: nowMs,
    };

    return {
        nextProgress,
        shouldRequeue: arm === 'intervention' && needsReturn && !isNowCompleted,
        reached90Now,
        eventType,
    };
}

/**
 * Xây dựng luồng Feed Trang Chính:
 * - Nhánh `control` (Nhóm chứng RCT): giữ nguyên thứ tự bài học thuần tuý, KHÔNG chèn lại <90%, KHÔNG xen kẽ đường cong lãng quên.
 * - Nhánh `intervention` (Feed thông minh):
 *   + Mạch chính giữ ĐÚNG THỨ TỰ bài -> tập (`Tập 1 -> 2 -> 3...`) để hiểu logic liên kết.
 *   + Video xem dở <90% (`needsReturn`) được ưu tiên đưa lên nhắc xem nốt (hoặc chèn sau 1-2 video).
 *   + Video cũ đã học xong và ĐẾN HẠN ÔN (`dueAt <= nowMs`) được tự động xen kẽ đều đặn sau mỗi `INTERLEAVE_REVIEW_EVERY` video mới!
 *   + Nếu đã xem hết toàn bộ video mới -> tự động chuyển sang vòng ôn tập theo mức độ sắp quên nhất (`dueAt` nhỏ nhất trước).
 */
export function buildSmartFeed({
    videos,
    progressMap = {},
    arm = 'intervention',
    lessonFilter = null,
    startVideoId = null,
    nowMs = Date.now(),
}) {
    let ordered = sortVideosCurriculum(videos);
    if (lessonFilter) {
        ordered = ordered.filter((v) => v.lessonId === lessonFilter);
    }
    if (ordered.length === 0) return [];

    // Nếu người học chọn đích danh 1 tập từ Tab Thư viện -> phát bắt đầu từ đúng tập đó theo thứ tự bài
    if (startVideoId) {
        const idx = ordered.findIndex((v) => v.id === startVideoId);
        if (idx >= 0) {
            const tail = ordered.slice(idx);
            const head = ordered.slice(0, idx);
            return [...tail, ...head].map((v) => ({
                video: v,
                slotType: progressMap[v.id]?.completed ? 'rewatch' : 'new',
                badgeText: null,
                slotKey: `${v.id}__direct`,
            }));
        }
    }

    // Nhóm Chứng RCT (Control): danh sách tuần tự thuần túy
    if (arm === 'control') {
        return ordered.map((v) => ({
            video: v,
            slotType: 'playlist',
            badgeText: null,
            slotKey: `${v.id}__ctrl`,
        }));
    }

    // Nhóm Can Thiệp (Smart Feed): chia 3 hàng đợi rõ ràng
    const needsReturnQueue = []; // video chưa đủ 90% bị lướt ngang trước đó
    const newOrderedQueue = [];  // video mới CHƯA hoàn thành (giữ ĐÚNG THỨ TỰ Môn -> Bài -> Tập!)
    const dueReviewQueue = [];   // video đã thuộc và ĐẾN HẠN ÔN theo đường cong lãng quên
    const upcomingQueue = [];    // video đã thuộc chưa đến hạn (dùng nối đuôi khi hết video mới)

    for (const v of ordered) {
        const p = progressMap[v.id];
        const done = !!(p && (p.completed || (p.maxWatchedRatio || 0) >= COMPLETION_THRESHOLD));
        if (!done) {
            if (p && p.needsReturn) {
                needsReturnQueue.push(v);
            }
            // Vẫn giữ đúng mạch thứ tự bài học; tránh lặp ngay lập tức
            if (!(p && p.needsReturn)) {
                newOrderedQueue.push(v);
            }
        } else if (isReviewDue(p, nowMs)) {
            dueReviewQueue.push(v);
        } else {
            upcomingQueue.push(v);
        }
    }

    // Sắp hàng đợi ôn theo độ gấp (quá hạn lâu nhất lên trước)
    dueReviewQueue.sort((a, b) => (progressMap[a.id]?.dueAt || 0) - (progressMap[b.id]?.dueAt || 0));
    upcomingQueue.sort((a, b) => (progressMap[a.id]?.dueAt || 0) - (progressMap[b.id]?.dueAt || 0));

    const feed = [];
    // Đưa các video xem dở <90% xen ở vị trí rất sớm (sau 0 hoặc 1 tập) để giữ thứ tự bài mà vẫn nhắc xem nốt
    const primaryLine = [...needsReturnQueue, ...newOrderedQueue];
    // Đảm bảo nếu cả tập 1 đang needsReturn và tập 2 chưa xem -> tập 1 luôn đứng TRƯỚC tập 2 (đúng thứ tự!)
    primaryLine.sort((a, b) => {
        const ia = ordered.findIndex((x) => x.id === a.id);
        const ib = ordered.findIndex((x) => x.id === b.id);
        return ia - ib;
    });

    let revIdx = 0;
    let sinceLastReview = 0;

    for (let i = 0; i < primaryLine.length; i++) {
        const v = primaryLine[i];
        const p = progressMap[v.id];
        const isRequeue = !!(p && p.needsReturn && !p.completed);
        feed.push({
            video: v,
            slotType: isRequeue ? 'requeue' : 'new',
            badgeText: isRequeue
                ? `Nhắc xem nốt · mới xem ${Math.round((p.maxWatchedRatio || 0) * 100)}%`
                : null,
            slotKey: `${v.id}__${isRequeue ? 'req' : 'new'}_${i}`,
        });
        sinceLastReview++;

        // Cứ sau mỗi 2 video mới, tự động xen kẽ 1 video cũ ĐẾN HẠN ÔN theo đường cong lãng quên!
        if (sinceLastReview >= INTERLEAVE_REVIEW_EVERY && revIdx < dueReviewQueue.length) {
            const rv = dueReviewQueue[revIdx++];
            const rp = progressMap[rv.id];
            feed.push({
                video: rv,
                slotType: 'review',
                badgeText: `Ôn đường cong lãng quên · Chu kỳ ${rp?.intervalDays || 1} ngày`,
                slotKey: `${rv.id}__rev_${revIdx}`,
            });
            sinceLastReview = 0;
        }
    }

    // Nếu còn video đến hạn ôn chưa chèn hết -> thêm tiếp ngay sau đó
    while (revIdx < dueReviewQueue.length) {
        const rv = dueReviewQueue[revIdx++];
        const rp = progressMap[rv.id];
        feed.push({
            video: rv,
            slotType: 'review',
            badgeText: `Ôn đường cong lãng quên · Chu kỳ ${rp?.intervalDays || 1} ngày`,
            slotKey: `${rv.id}__rev_${revIdx}`,
        });
    }

    // Nếu người học đã thuộc hết mọi video -> nối vòng ôn củng cố theo thứ tự sắp quên nhất
    if (feed.length === 0) {
        for (let i = 0; i < upcomingQueue.length; i++) {
            const uv = upcomingQueue[i];
            const up = progressMap[uv.id];
            feed.push({
                video: uv,
                slotType: 'rewatch',
                badgeText: up?.intervalDays ? `Đã thuộc · Ôn định kỳ ${up.intervalDays} ngày` : 'Xem lại',
                slotKey: `${uv.id}__up_${i}`,
            });
        }
    }

    return feed;
}

/**
 * Chèn trực tiếp 1 video vừa bị lướt sớm (<90%) quay lại vào danh sách Feed đang chạy sau `offset` thẻ (mặc định 2 thẻ).
 * Không chèn trùng nếu video đó đã có mặt ở phía trước trong khoảng gần.
 */
export function insertRequeueCard(feed, currentIndex, video, watchedRatio, offset = REQUEUE_AFTER_CARDS) {
    if (!Array.isArray(feed) || !video) return feed;
    const lookAheadEnd = Math.min(feed.length, currentIndex + offset + 3);
    for (let i = currentIndex + 1; i < lookAheadEnd; i++) {
        if (feed[i]?.video?.id === video.id && feed[i]?.slotType === 'requeue') {
            return feed; // đã có thẻ nhắc phía trước rồi
        }
    }
    const insertAt = Math.min(feed.length, currentIndex + Math.max(1, offset) + 1);
    const pct = Math.round(Math.min(0.89, watchedRatio || 0) * 100);
    const card = {
        video,
        slotType: 'requeue',
        badgeText: `Nhắc xem nốt · lúc nãy mới xem ${pct}%`,
        slotKey: `${video.id}__requeue_${Date.now()}_${insertAt}`,
    };
    const next = [...feed];
    next.splice(insertAt, 0, card);
    return next;
}

/** Phân nhánh RCT ngẫu nhiên ổn định 1:1 theo UID (deterministic FNV-1a hash -> cùng 1 người luôn giữ nguyên 1 nhánh!) */
export function assignRctArm(uid, explicitParam = null) {
    if (explicitParam === 'intervention' || explicitParam === 'control') return explicitParam;
    if (explicitParam !== 'auto') return 'intervention'; // mặc định học cá nhân là Smart Feed
    const str = String(uid || 'guest');
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % 2 === 0 ? 'intervention' : 'control';
}

/** Tạo mã ẩn danh ổn định `P-XXXXXX` từ UID cho bộ dữ liệu NCKH (không lộ email / tên thật khi xuất CSV!) */
export function anonymizeUid(uid) {
    const str = `medtok-rct-2026::${String(uid || 'anon')}`;
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return `P-${(h >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 6)}`;
}

function csvCell(val) {
    const s = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
}

/** Xuất bảng CSV chuẩn UTF-8 BOM (mở thẳng Excel / SPSS / R / Jamovi) từ mảng progress docs */
export function buildProgressCsv(progressRows, videosById = {}) {
    const header = [
        'participant_anon_id',
        'rct_arm',
        'video_id',
        'subject',
        'lesson_id',
        'episode_order',
        'duration_sec',
        'max_watched_ratio',
        'completed_90pct',
        'completed_count',
        'skipped_early_count',
        'requeue_completed_count',
        'total_watch_sec',
        'hold_2x_count',
        'hold_2x_ms',
        'srs_stage',
        'interval_days',
        'last_rating',
        'micro_quiz_attempts',
        'micro_quiz_correct',
        'last_watched_iso',
    ];
    const lines = [header.join(',')];
    for (const r of progressRows || []) {
        const v = videosById[r.videoId] || {};
        lines.push(
            [
                r.anonId || anonymizeUid(r.userId),
                r.arm || 'intervention',
                r.videoId || '',
                v.subject || '',
                r.lessonId || v.lessonId || '',
                v.episodeOrder ?? '',
                v.durationSec ?? '',
                r.maxWatchedRatio ?? 0,
                r.completed ? 1 : 0,
                r.completedCount ?? 0,
                r.skippedEarlyCount ?? 0,
                r.requeueCompletedCount ?? 0,
                r.totalWatchSec ?? 0,
                r.hold2xCount ?? 0,
                r.hold2xMs ?? 0,
                r.srsStage ?? 0,
                r.intervalDays ?? 0,
                r.lastRating || '',
                r.microQuizAttempts ?? 0,
                r.microQuizCorrect ?? 0,
                r.lastWatchedAt ? new Date(r.lastWatchedAt).toISOString() : '',
            ]
                .map(csvCell)
                .join(',')
        );
    }
    return '\uFEFF' + lines.join('\r\n');
}

/** Tổng hợp KPI nghiên cứu theo từng nhánh RCT (Intervention vs Control) */
export function summarizeRctMetrics(progressRows) {
    const init = () => ({
        participants: new Set(),
        records: 0,
        completed: 0,
        earlySkips: 0,
        requeueCompleted: 0,
        hold2xCount: 0,
        totalWatchSec: 0,
        quizAttempts: 0,
        quizCorrect: 0,
    });
    const arms = { intervention: init(), control: init() };

    for (const r of progressRows || []) {
        const key = r.arm === 'control' ? 'control' : 'intervention';
        const b = arms[key];
        b.participants.add(r.anonId || anonymizeUid(r.userId));
        b.records++;
        if (r.completed) b.completed++;
        b.earlySkips += Number(r.skippedEarlyCount) || 0;
        b.requeueCompleted += Number(r.requeueCompletedCount) || 0;
        b.hold2xCount += Number(r.hold2xCount) || 0;
        b.totalWatchSec += Number(r.totalWatchSec) || 0;
        b.quizAttempts += Number(r.microQuizAttempts) || 0;
        b.quizCorrect += Number(r.microQuizCorrect) || 0;
    }

    const finalize = (b) => ({
        participants: b.participants.size,
        records: b.records,
        completionRatePct: b.records ? Math.round((b.completed / b.records) * 1000) / 10 : 0,
        earlySkips: b.earlySkips,
        requeueRecoveryPct: b.earlySkips ? Math.round((b.requeueCompleted / b.earlySkips) * 1000) / 10 : 0,
        hold2xCount: b.hold2xCount,
        totalWatchMin: Math.round((b.totalWatchSec / 60) * 10) / 10,
        quizAccuracyPct: b.quizAttempts ? Math.round((b.quizCorrect / b.quizAttempts) * 1000) / 10 : null,
    });

    return {
        intervention: finalize(arms.intervention),
        control: finalize(arms.control),
    };
}
