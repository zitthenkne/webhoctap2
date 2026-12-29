/**
 * features/video-hoc/feed-rank.js
 * Xếp luồng "Lướt học" theo sở thích: theo dõi môn/trại/bài, nhớ bài nào đang cuốn, thấy chán thì đổi bài.
 * Thuần tính toán, không đụng DOM. Người trong nghiên cứu (link ?arm=) KHÔNG đi qua đây, họ vẫn dùng buildSmartFeed.
 */
import {
    COMPLETION_THRESHOLD, DAY_MS, EARLY_SKIP_MIN_RATIO, INTERLEAVE_REVIEW_EVERY,
    extendFeed, isReviewDue, sameChapter, sortVideosCurriculum,
} from './video-feed-core.js';

/* ---------- Theo dõi: mỗi mục là một đường dẫn "Y4/Nhi/Hô hấp/mã bài/phần", theo dõi mục cha là gồm cả phim đăng sau này ---------- */
export const isFollowed = (follows, path) => follows.some((f) => path === f || path.startsWith(`${f}/`));

/** Bỏ một bài trong khi đang theo dõi cả trại: tách trại ra, giữ lại các bài còn lại */
export function toggleFollow(follows, path, allPaths) {
    const above = follows.find((f) => isFollowed([f], path));
    if (!above) return [...follows.filter((f) => !isFollowed([path], f)), path];
    const next = follows.filter((f) => f !== above);
    const parts = path.split('/');
    for (let n = above.split('/').length + 1; n <= parts.length; n++) {
        const parent = `${parts.slice(0, n - 1).join('/')}/`;
        const level = new Set(allPaths.filter((p) => p.startsWith(parent)).map((p) => p.split('/').slice(0, n).join('/')));
        level.delete(parts.slice(0, n).join('/'));
        next.push(...level);
    }
    return next;
}

/** Phim được lên luồng. Chưa theo dõi gì, hoặc mục theo dõi chưa có phim nào, thì lấy tất cả */
export function followedVideos(videos, follows) {
    const mine = videos.filter((v) => isFollowed(follows, v.path || ''));
    return mine.length ? mine : videos;
}

/* ---------- Sở thích theo bài: [điểm, lúc ghi], nguội dần một nửa sau 4 ngày nên bài từng chán vẫn quay lại ---------- */
const HALF_LIFE_MS = 4 * DAY_MS;
export const tasteOf = (e, nowMs) => (e ? e[0] * 0.5 ** (Math.max(0, nowMs - e[1]) / HALF_LIFE_MS) : 0);
export const bumpTaste = (e, delta, nowMs) => [Math.max(-2, Math.min(3, tasteOf(e, nowMs) + delta)), nowMs];

export const BORED_AT = 2; // bỏ ngang 2 phim liền của một bài (hoặc lướt lia 3 phim) là chán
export const COOL_MS = 45 * 60_000; // chán thì cất bài đó 45 phút

/** Đọc cú lướt đi. gained = phần phim xem được trong lần này. bored: null = xóa đếm, số = cộng vào */
export function readExit({ gained, engaged }) {
    if (engaged) return { taste: 0, bored: null }; // xem hết, thả tim, làm câu hỏi: điểm đã cộng ngay lúc đó
    if (gained >= 0.75) return { taste: 0.2, bored: null };
    return gained >= EARLY_SKIP_MIN_RATIO ? { taste: -0.5, bored: 1 } : { taste: -0.25, bored: 0.7 };
}

/**
 * Xếp thêm thẻ vào sau `feed` (chỉ trả thẻ mới).
 * 1. Phim mới đăng lên đầu (tối đa 3).
 * 2. Chọn bài có điểm cao nhất rồi phát một mạch tối đa 2-5 tập trong cùng phần, xong đổi bài; cứ 2 tập mới chen 1 tập đến hạn ôn.
 * 3. Bài đang chán thì cất đi. Chỉ còn đúng bài đó thì đổi sang phần khác, xen phim đã xem.
 * 4. Hết phim chưa xem thì ôn lại, không bao giờ cạn.
 * quiet = chế độ "Chỉ học bài": trọn bài theo thứ tự, không thẻ ôn, không ngẫu nhiên.
 */
export function planFeed({
    videos, progressMap = {}, feed = [], taste = {}, cooled = {}, fresh = new Set(),
    quiet = false, count = 6, nowMs = Date.now(), rng = Math.random,
}) {
    const ordered = sortVideosCurriculum(videos);
    if (!ordered.length) return [];
    const out = [];
    const used = new Set(feed.map((s) => s.video.id));
    const push = (video, slotType, badgeText = null) => {
        used.add(video.id);
        out.push({ video, slotType, badgeText, slotKey: `${video.id}__p_${feed.length + out.length}` });
    };
    const prog = (v) => progressMap[v.id];
    const done = (v) => !!prog(v)?.completed || (prog(v)?.maxWatchedRatio || 0) >= COMPLETION_THRESHOLD;
    const isCool = (id) => (cooled[id]?.until || 0) > nowMs;
    const pushUnseen = (v) => {
        const p = prog(v);
        push(v, p?.needsReturn ? 'requeue' : 'new', p?.needsReturn ? `Xem nốt · mới xem ${Math.round((p.maxWatchedRatio || 0) * 100)}%` : null);
    };

    if (!quiet) ordered.filter((v) => fresh.has(v.id) && !used.has(v.id) && !done(v) && !isCool(v.lessonId)).slice(0, 3).forEach(pushUnseen);

    const lessons = new Map(); // mã bài -> { queue: tập chưa xem chưa lên luồng, all, seen, lastAt, i }
    for (const v of ordered) {
        if (!lessons.has(v.lessonId)) lessons.set(v.lessonId, { id: v.lessonId, queue: [], all: 0, seen: 0, lastAt: 0, i: lessons.size });
        const l = lessons.get(v.lessonId);
        l.all++;
        if (done(v)) l.seen++;
        else if (!used.has(v.id)) l.queue.push(v);
        l.lastAt = Math.max(l.lastAt, prog(v)?.lastWatchedAt || 0);
    }
    const recentAt = Math.max(1, ...[...lessons.values()].map((l) => l.lastAt));
    const due = quiet ? [] : ordered.filter((v) => isReviewDue(prog(v), nowMs) && !used.has(v.id) && !isCool(v.lessonId)).sort((a, b) => prog(a).dueAt - prog(b).dueAt);
    const pushDue = () => push(due.shift(), 'review', 'Đến hạn ôn');

    const score = (l, last, lately) =>
        tasteOf(taste[l.id], nowMs)
        + (l.lastAt === recentAt && nowMs - l.lastAt < 2 * DAY_MS ? 0.6 : 0) // nối tiếp bài đang học dở
        + (l.seen / l.all >= 0.7 ? 0.4 : 0) // gần xong cả bài
        + (prog(l.queue[0])?.maxWatchedRatio >= 0.4 ? 0.3 : 0) // tập kế đang xem dở quá nửa
        - (l.id === last ? 1.2 : lately.has(l.id) ? 0.9 : 0) // mới lên gần đây thì nhường, khỏi đảo qua lại hai bài
        - l.i * 0.05
        + (quiet ? 0 : rng() * 0.5); // chừa chỗ cho bài ít gặp

    let sinceDue = 0;
    while (out.length < count) {
        const open = [...lessons.values()].filter((l) => l.queue.length && !isCool(l.id));
        if (!open.length) break;
        const last = (out[out.length - 1] || feed[feed.length - 1])?.video.lessonId;
        const lately = new Set([...feed.slice(-8), ...out].slice(-8).map((s) => s.video.lessonId));
        const best = open.map((l) => ({ l, s: score(l, last, lately) })).reduce((a, b) => (b.s > a.s ? b : a)).l;
        const t = tasteOf(taste[best.id], nowMs);
        const run = quiet ? Infinity : t > 0.8 ? 5 : t < 0 ? 2 : 3;
        for (let n = 0; n < run && best.queue.length; n++) {
            const v = best.queue.shift();
            pushUnseen(v);
            sinceDue++;
            if (!quiet && !sameChapter(v, best.queue[0])) break;
        }
        for (; sinceDue >= INTERLEAVE_REVIEW_EVERY && due.length; sinceDue -= INTERLEAVE_REVIEW_EVERY) pushDue();
        sinceDue = Math.min(sinceDue, INTERLEAVE_REVIEW_EVERY - 1);
    }
    while (out.length < count && due.length) pushDue();

    // Mọi bài còn phim mới đều đang chán: lấy bài chán lâu nhất, đổi sang phần khác và xen phim đã xem
    const tired = [...lessons.values()].filter((l) => l.queue.length).sort((a, b) => cooled[a.id]?.until - cooled[b.id]?.until)[0];
    if (out.length < count && tired) {
        const near = new Set(feed.slice(-5).map((s) => s.video.id));
        const other = tired.queue.filter((v) => v.chapter !== cooled[tired.id].chapter);
        const same = tired.queue.filter((v) => !other.includes(v));
        const again = ordered.filter((v) => done(v) && !near.has(v.id) && !out.some((s) => s.video.id === v.id)).sort((a, b) => (prog(a).lastWatchedAt || 0) - (prog(b).lastWatchedAt || 0));
        while (out.length < count && (other.length || again.length || same.length)) {
            const v = other.shift();
            if (v) pushUnseen(v);
            if (again.length) push(again.shift(), 'rewatch', quiet ? null : 'Xem lại cho chắc');
            else if (!v) pushUnseen(same.shift());
        }
    }
    if (out.length < count) {
        const warm = ordered.filter((v) => !isCool(v.lessonId));
        const all = [...feed, ...out];
        extendFeed(all, { videos: warm.length ? warm : ordered, progressMap, nowMs, count: count - out.length })
            .slice(all.length).forEach((s) => push(s.video, s.slotType, quiet ? null : s.badgeText));
    }
    return out;
}
