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

/** Hai tập liền nhau trong cùng một chương (video chưa chia chương thì luôn là không) */
export const sameChapter = (a, b) => !!(a?.chapter && b && a.lessonId === b.lessonId && a.chapter === b.chapter);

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
 * Bộ đo xem thực theo từng LƯỢT XEM (từ đầu tới lúc bấm xem lại).
 * - Giây nào phát qua ít nhất nửa giây mới tính; kéo tới, kéo lui, rê thanh tua đều KHÔNG cộng giây.
 * - Tua lui xem lại một đoạn vẫn là lượt cũ, giây đã xem không cộng hai lần.
 * - "Xem hết" = lượt này đã phủ >= 90% phim. Kéo thẳng tới cuối thì getGaps() chỉ ra đoạn còn thiếu.
 */
export function createWatchTracker(durationSec = 0) {
    let duration = Math.max(0, Number(durationSec) || 0);
    let cover = []; // cover[giây] = số giây đã thật sự phát trong giây đó (lượt này)
    let last = null;
    let lastWall = null;
    let totalWatchSec = 0;
    const seen = (s) => (cover[s] || 0) >= 0.5;
    const total = () => Math.max(1, Math.floor(duration));

    return {
        setDuration(d) {
            if (Number.isFinite(d) && d > 0) duration = d;
        },
        /** Gọi khi tua, tạm dừng, rời phim: nhịp kế tiếp chỉ đặt lại mốc, không cộng giây */
        resetCursor() {
            last = null;
        },
        /** Bắt đầu một lượt xem mới (xem lại từ đầu) */
        startViewing() {
            cover = [];
            last = null;
        },
        /** Gọi trong `timeupdate` khi phim đang phát. nowMs giúp nhận ra máy giật (giờ thật cũng trôi) với tua (giờ thật không trôi) */
        onTimeUpdate(cur, playbackRate = 1, nowMs = null) {
            if (!Number.isFinite(cur) || cur < 0) return this.getRatio();
            if (last !== null) {
                const delta = cur - last;
                const wallMax = nowMs !== null && lastWall !== null ? ((nowMs - lastWall) / 1000) * playbackRate * 1.2 + 0.3 : 0;
                if (delta > 0 && delta <= Math.max(1.5, playbackRate * 1.4, wallMax)) {
                    for (let s = Math.floor(last); s < cur; s++) {
                        cover[s] = (cover[s] || 0) + Math.min(cur, s + 1) - Math.max(last, s);
                    }
                    totalWatchSec += delta / Math.max(0.5, playbackRate);
                }
            }
            last = cur;
            lastWall = nowMs;
            return this.getRatio();
        },
        /** Bản ghi cũ chỉ có tỉ lệ, không có từng đoạn: đành coi là xem từ đầu */
        seedFromRatio(prevRatio) {
            if (duration <= 0 || !Number.isFinite(prevRatio) || prevRatio <= 0) return;
            const n = Math.floor(duration * Math.min(0.89, prevRatio));
            for (let s = 0; s < n; s++) cover[s] = 1;
        },
        /** Các đoạn đã xem của lượt này, dạng "0-12,20-31" (giây cuối không tính) */
        getSegments() {
            const out = [];
            for (let s = 0; s < total(); s++) {
                if (!seen(s)) continue;
                const from = s;
                while (s + 1 < total() && seen(s + 1)) s++;
                out.push(`${from}-${s + 1}`);
            }
            return out.join(',');
        },
        restoreSegments(str) {
            for (const m of String(str || '').matchAll(/(\d+)-(\d+)/g)) {
                for (let s = Number(m[1]); s < Math.min(Number(m[2]), 7200); s++) cover[s] = 1;
            }
        },
        /** Các đoạn chưa xem, bỏ qua mẩu vụn dưới minSec */
        getGaps(minSec = 2) {
            const out = [];
            for (let s = 0; s < total(); s++) {
                if (seen(s)) continue;
                const from = s;
                while (s + 1 < total() && !seen(s + 1)) s++;
                if (s + 1 - from >= minSec) out.push({ from, to: s + 1 });
            }
            return out;
        },
        getRatio() {
            if (duration <= 0) return 0;
            let n = 0;
            for (let s = 0; s < total(); s++) if (seen(s)) n++;
            return n / total();
        },
        getTotalWatchSec() {
            return Math.round(totalWatchSec * 10) / 10;
        },
        hasCompleted() {
            return this.getRatio() >= COMPLETION_THRESHOLD;
        },
    };
}

/** Bộ câu hỏi của một tập: ưu tiên questionBank, chưa có thì dùng câu đố đơn cũ */
export function getQuestionBank(video) {
    const ok = (q) => q && Array.isArray(q.options) && q.options.length >= 2 && Number.isInteger(q.correctIndex);
    if (Array.isArray(video?.questionBank) && video.questionBank.some(ok)) return video.questionBank.filter(ok);
    const mq = video?.microQuiz;
    return ok(mq) ? [{ id: 'mq', question: mq.question, options: mq.options, correctIndex: mq.correctIndex, note: mq.explanation || '' }] : [];
}

/** Đã giải đúng mấy câu của tập này */
export function countSolved(video, prog) {
    const solved = prog?.quizSolved || [];
    const bank = getQuestionBank(video);
    return { solved: bank.filter((q) => solved.includes(q.id)).length, total: bank.length };
}

/** Sao của một tập: xem hết, giải đúng nửa số câu, giải hết câu, mỗi việc một sao. Tập không có câu hỏi thì xem hết là đủ ba */
export function starsOf(video, prog) {
    const { solved, total } = countSolved(video, prog);
    const seen = prog?.completed ? 1 : 0;
    return total ? seen + (solved && solved * 2 >= total ? 1 : 0) + (solved === total ? 1 : 0) : seen * 3;
}

/** Câu cho lượt xem này: câu chưa giải trước, trong đó câu lâu chưa hỏi nhất lên đầu. Giải hết rồi thì xoay vòng để ôn. */
export function pickQuestion(video, prog) {
    const bank = getQuestionBank(video);
    const solved = prog?.quizSolved || [];
    const asked = prog?.quizAsked || [];
    const open = bank.filter((q) => !solved.includes(q.id));
    return (open.length ? open : bank).reduce((best, q) => (best && asked.indexOf(best.id) <= asked.indexOf(q.id) ? best : q), null);
}

/**
 * Ghi một lần trả lời. Lịch ôn chỉ giãn ra khi vừa giải xong câu cuối cùng; sai thì hẹn lại sau 1 ngày.
 * Tập đang đến hạn ôn thì nhớ đúng là đủ để giãn lịch, khỏi xem lại cả phim. Giãn rồi thì hết đến hạn, nên không giãn hai lần.
 */
export function applyQuizAnswer(prev, video, questionId, ok, nowMs = Date.now()) {
    const before = countSolved(video, prev);
    const next = {
        ...prev,
        quizAsked: [...(prev.quizAsked || []).filter((id) => id !== questionId), questionId],
        quizSolved: ok && !(prev.quizSolved || []).includes(questionId) ? [...(prev.quizSolved || []), questionId] : prev.quizSolved || [],
        microQuizAttempts: (Number(prev.microQuizAttempts) || 0) + 1,
        microQuizCorrect: (Number(prev.microQuizCorrect) || 0) + (ok ? 1 : 0),
        lastWatchedAt: nowMs,
    };
    const after = countSolved(video, next);
    const justFinished = after.solved === after.total && before.solved < before.total;
    const rating = !ok ? 'again' : justFinished || isReviewDue(prev, nowMs) ? 'good' : null;
    return { next: rating ? { ...next, ...computeNextForgettingSchedule(prev, rating, nowMs) } : next, rating, justFinished, ...after };
}

const dayNo = (key) => Math.round(Date.parse(`${key}T00:00:00Z`) / DAY_MS);
/** Lỡ một ngày vẫn giữ chuỗi, mỗi 7 ngày cứu được một lần */
const canFreeze = (ret, today) => !ret.freezeAt || dayNo(today) - dayNo(ret.freezeAt) >= 7;

/** Chuỗi ngày đang hiện: còn cứu được thì chưa mất */
export function currentStreak(ret, today) {
    if (!ret?.lastStudy) return 0;
    const gap = dayNo(today) - dayNo(ret.lastStudy);
    return gap <= 1 || (gap === 2 && canFreeze(ret, today)) ? ret.streakDays || 0 : 0;
}

/** Gọi khi có việc học thật (xem đủ một tập hoặc giải đúng một câu). Chỉ mở trang thì không tính. */
export function tickStreak(ret, today) {
    if (ret.lastStudy === today) return ret;
    const kept = currentStreak(ret, today);
    const saved = kept > 0 && dayNo(today) - dayNo(ret.lastStudy) === 2;
    return { ...ret, streakDays: kept + 1, lastStudy: today, freezeAt: saved ? today : ret.freezeAt || null };
}

const gopMang = (a, b) => [...new Set([...(a || []), ...(b || [])])].sort();
/** Gộp hai bảng { khóa: giá trị }, trùng khóa thì chon(x, y) quyết */
const gopBang = (a = {}, b = {}, chon) => {
    const ra = { ...a };
    for (const k in b) ra[k] = k in ra ? chon(ra[k], b[k]) : b[k];
    return ra;
};
const lonHon = (x, y) => (Math.abs(y) > Math.abs(x) ? y : x);
const moiHon = (x, y) => (!x || (y?.[1] || 0) > (x[1] || 0) ? y ?? x : x); // cặp [giá trị, lúc ghi]

function gopChuoi(a = {}, b = {}) {
    const [cu, moi] = (a.lastStudy || '') > (b.lastStudy || '') ? [b, a] : [a, b];
    const cach = cu.lastStudy ? dayNo(moi.lastStudy) - dayNo(cu.lastStudy) : Infinity;
    const likeAt = gopBang(a.likeAt, b.likeAt, lonHon);
    const lastDate = (a.lastDate || '') > (b.lastDate || '') ? a.lastDate : b.lastDate || null;
    return {
        lastDate,
        lastStudy: moi.lastStudy || null,
        freezeAt: moi.freezeAt || null,
        // Học máy này rồi học tiếp máy kia: hai chuỗi liền ngày nhau thì nối lại
        streakDays: cach <= (moi.streakDays || 0) ? Math.max(moi.streakDays || 0, (cu.streakDays || 0) + cach) : moi.streakDays || 0,
        todayDoneIds: gopMang(...[a, b].map((r) => (r.lastDate === lastDate ? r.todayDoneIds : []))),
        xp: Math.max(a.xp || 0, b.xp || 0),
        likedIds: gopMang(a.likedIds, b.likedIds).filter((id) => !(likeAt[id] < 0)),
        likeAt, // lúc bấm tim, số âm = lúc bỏ tim
    };
}

/** Gộp phần học của một người giữa hai máy: { ret, game, taste }. Gộp mấy lần, theo thứ tự nào cũng ra một kết quả */
export function gopHoc(a = {}, b = {}) {
    const [ga, gb, ta, tb] = [a.game || {}, b.game || {}, a.taste || {}, b.taste || {}];
    const known = ta.known || tb.known ? gopMang(ta.known, tb.known) : null;
    return {
        ret: gopChuoi(a.ret, b.ret),
        game: {
            open: gopMang(ga.open, gb.open),
            hero: ((gb.heroAt || 0) > (ga.heroAt || 0) ? gb.hero : ga.hero || gb.hero) || null,
            heroAt: Math.max(ga.heroAt || 0, gb.heroAt || 0),
            at: gopBang(ga.at, gb.at, lonHon),
            hit: gopBang(ga.hit, gb.hit, lonHon),
        },
        taste: { taste: gopBang(ta.taste, tb.taste, moiHon), known, mode: moiHon(ta.mode, tb.mode) || null },
    };
}

/** Một tập xem cả lúc là khách lẫn trong tài khoản: lấy lần sau cùng, nhưng không để mất phần đã học */
export function gopTienDo(a, b) {
    if (!a || !b) return a || b;
    const [cu, moi] = (a.lastWatchedAt || 0) > (b.lastWatchedAt || 0) ? [b, a] : [a, b];
    const max = (k) => Math.max(cu[k] || 0, moi[k] || 0);
    const { srsStage, intervalDays, dueAt, lastRating } = (cu.srsStage || 0) > (moi.srsStage || 0) ? cu : moi;
    const { microQuizAttempts = 0, microQuizCorrect = 0 } = (cu.microQuizAttempts || 0) > (moi.microQuizAttempts || 0) ? cu : moi;
    return {
        ...moi, srsStage, intervalDays, dueAt, lastRating, microQuizAttempts, microQuizCorrect,
        completed: !!(cu.completed || moi.completed),
        needsReturn: !!moi.needsReturn && !cu.completed,
        maxWatchedRatio: max('maxWatchedRatio'), completedCount: max('completedCount'), totalWatchSec: max('totalWatchSec'),
        quizSolved: [...new Set([...(cu.quizSolved || []), ...(moi.quizSolved || [])])],
    };
}

/** Bạn sưu tầm của một tập (tính theo số tập gốc, đổi lộ trình không đổi bạn): cố định theo bài và số tập nên máy nào cũng ra giống nhau, trong một bài không trùng (n không chia hết cho 7) */
export function stickerIndex(video, n) {
    const { lessonId, episodeOrder } = video.origin || video;
    let h = 0;
    for (const c of String(lessonId || '')) h = (h * 31 + c.charCodeAt(0)) % 100003;
    return (h + (episodeOrder || 1) * 7) % n;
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
    seenSegs = '',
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
        if (!alreadyCompleted || isReviewDue(prev, nowMs)) {
            srs = computeNextForgettingSchedule(prev, 'good', nowMs);
        }
    } else if (!alreadyCompleted && safeRatio >= EARLY_SKIP_MIN_RATIO && safeRatio < COMPLETION_THRESHOLD) {
        // Vô thức lướt đi khi chưa xem đủ 90%!
        // Đã giải hết câu hỏi của tập thì hiểu bài rồi, không nhắc xem nốt
        const quiz = countSolved(video, prev);
        needsReturn = !(quiz.total > 0 && quiz.solved === quiz.total);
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
        quizSolved: prev.quizSolved || [],
        quizAsked: prev.quizAsked || [],
        seenSegs: isNowCompleted ? '' : seenSegs || prev.seenSegs || '',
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
            // Giữ nguyên thứ tự bài (không xoay vòng): vuốt xuống là tập trước, vuốt lên là tập kế. Trang tự cuộn tới tập được chọn.
            return ordered.map((v) => ({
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

        // Cứ 2 video mới thì có 1 video cũ ĐẾN HẠN ÔN. Có chia chương thì dồn vào cuối chương để không cắt ngang mạch bài.
        if (sameChapter(v, primaryLine[i + 1])) continue;
        while (sinceLastReview >= INTERLEAVE_REVIEW_EVERY && revIdx < dueReviewQueue.length) {
            const rv = dueReviewQueue[revIdx++];
            const rp = progressMap[rv.id];
            feed.push({
                video: rv,
                slotType: 'review',
                badgeText: `Ôn đường cong lãng quên · Chu kỳ ${rp?.intervalDays || 1} ngày`,
                slotKey: `${rv.id}__rev_${revIdx}`,
            });
            sinceLastReview -= INTERLEAVE_REVIEW_EVERY;
        }
        sinceLastReview = Math.min(sinceLastReview, INTERLEAVE_REVIEW_EVERY - 1);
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
        const left = (v) => { const c = countSolved(v, progressMap[v.id]); return c.total - c.solved; };
        upcomingQueue.sort((a, b) => (left(b) > 0) - (left(a) > 0)); // tập còn câu chưa giải lên trước, giữ nguyên thứ tự sắp quên
        for (let i = 0; i < upcomingQueue.length; i++) {
            const uv = upcomingQueue[i];
            const up = progressMap[uv.id];
            feed.push({
                video: uv,
                slotType: 'rewatch',
                badgeText: left(uv) ? `Còn ${left(uv)} câu chưa giải` : up?.intervalDays ? `Đã thuộc · Ôn định kỳ ${up.intervalDays} ngày` : 'Xem lại',
                slotKey: `${uv.id}__up_${i}`,
            });
        }
    }

    return feed;
}

/**
 * Luồng không bao giờ hết: gần cuối thì nối thêm. Tập chưa xem luôn lên trước (kể cả bài khác, kể cả tập vừa đăng),
 * rồi tới tập đến hạn ôn, tập còn câu chưa giải, cuối cùng là tập sắp quên nhất. Không lặp tập vừa mới lướt.
 */
export function extendFeed(feed, { videos, progressMap = {}, arm = 'intervention', lessonFilter = null, nowMs = Date.now(), count = 6 }) {
    const ordered = sortVideosCurriculum(videos);
    if (!ordered.length) return feed;
    const slot = (video, slotType, badgeText, i) => ({ video, slotType, badgeText, slotKey: `${video.id}__more_${feed.length + i}` });
    if (arm === 'control') {
        const from = ordered.findIndex((v) => v.id === feed[feed.length - 1]?.video.id) + 1;
        return [...feed, ...Array.from({ length: Math.min(count, ordered.length) }, (_, i) => slot(ordered[(from + i) % ordered.length], 'playlist', null, i))];
    }
    const left = (v) => { const c = countSolved(v, progressMap[v.id]); return c.total - c.solved; };
    const inFeed = new Set(feed.map((s) => s.video.id));
    const recent = feed.slice(-Math.min(5, ordered.length - 1)).map((s) => s.video.id);
    const rank = (v) => {
        const p = progressMap[v.id];
        if (!p?.completed) return inFeed.has(v.id) ? 1 : 0;
        return isReviewDue(p, nowMs) ? 2 : left(v) ? 3 : 4;
    };
    const lastSeen = (v) => progressMap[v.id]?.lastWatchedAt || 0;
    const picks = ordered
        .map((v, i) => ({ v, i, r: rank(v), other: lessonFilter && v.lessonId !== lessonFilter ? 1 : 0 }))
        .filter((x) => ordered.length === 1 || !recent.includes(x.v.id))
        .sort((a, b) => a.r - b.r || a.other - b.other || (a.r > 1 ? lastSeen(a.v) - lastSeen(b.v) : 0) || a.i - b.i)
        .slice(0, count);
    return [...feed, ...picks.map(({ v, r }, i) =>
        r === 0 ? slot(v, 'new', null, i)
            : r === 1 ? slot(v, 'requeue', 'Chưa xem hết, xem nốt nha', i)
                : r === 2 ? slot(v, 'review', 'Đến hạn ôn', i)
                    : slot(v, 'rewatch', left(v) ? `Còn ${left(v)} câu chưa giải` : 'Xem lại cho chắc', i))];
}

/**
 * Chèn trực tiếp 1 video vừa bị lướt sớm (<90%) quay lại vào danh sách Feed đang chạy sau `offset` thẻ (mặc định 2 thẻ).
 * Không chèn trùng nếu video đó đã có mặt ở phía trước trong khoảng gần.
 */
export function insertRequeueCard(feed, currentIndex, video, watchedRatio, offset = REQUEUE_AFTER_CARDS) {
    if (!Array.isArray(feed) || !video) return feed;
    let insertAt = Math.min(feed.length, currentIndex + Math.max(1, offset) + 1);
    while (sameChapter(feed[insertAt - 1]?.video, feed[insertAt]?.video)) insertAt++; // đang giữa chương: đợi hết chương mới nhắc
    const lookAheadEnd = Math.min(feed.length, insertAt + 3);
    for (let i = currentIndex + 1; i < lookAheadEnd; i++) {
        if (feed[i]?.video?.id === video.id && feed[i]?.slotType === 'requeue') {
            return feed; // đã có thẻ nhắc phía trước rồi
        }
    }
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

/** Phim trong GitHub Releases -> bản ở GitHub Pages, chia đều 3 kho phim-hoc-1..3. Công thức phải giống dang.yml trong 3 kho đó */
export function phimPages(url) {
    const ten = /^https:\/\/github\.com\/zitthenkne\/webhoctap2\/releases\/download\/[^/?#]+\/([^/?#]+\.mp4)$/.exec(url)?.[1];
    if (!ten) return url;
    const kho = [...ten].reduce((a, k) => a + k.charCodeAt(0), 0) % 3 + 1;
    return `https://zitthenkne.github.io/phim-hoc-${kho}/${ten}`;
}
