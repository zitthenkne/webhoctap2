import { gopHoc, gopTienDo } from '../video-feed-core.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    COMPLETION_THRESHOLD,
    DAY_MS,
    anonymizeUid,
    applyQuizAnswer,
    assignRctArm,
    buildProgressCsv,
    buildSmartFeed,
    computeNextForgettingSchedule,
    createWatchTracker,
    currentStreak,
    evaluateVideoExit,
    extendFeed,
    groupVideosByLesson,
    insertRequeueCard,
    phimPages,
    pickQuestion,
    sortVideosCurriculum,
    stickerIndex,
    summarizeRctMetrics,
    tickStreak,
} from '../video-feed-core.js';
import { LO_TRINH, applyRoute } from '../lo-trinh.js';

const SAMPLE_VIDEOS = [
    { id: 'v3', subject: 'Nhi khoa Y4', lessonId: 'tcc', lessonTitle: 'Tiêu chảy cấp', lessonOrder: 1, episodeOrder: 3, title: 'Tập 3', durationSec: 60 },
    { id: 'v1', subject: 'Nhi khoa Y4', lessonId: 'tcc', lessonTitle: 'Tiêu chảy cấp', lessonOrder: 1, episodeOrder: 1, title: 'Tập 1', durationSec: 68 },
    { id: 'v2', subject: 'Nhi khoa Y4', lessonId: 'tcc', lessonTitle: 'Tiêu chảy cấp', lessonOrder: 1, episodeOrder: 2, title: 'Tập 2', durationSec: 70 },
    { id: 'v4', subject: 'Nhi khoa Y4', lessonId: 'tcc', lessonTitle: 'Tiêu chảy cấp', lessonOrder: 1, episodeOrder: 4, title: 'Tập 4', durationSec: 65 },
    { id: 'v5', subject: 'Nhi khoa Y4', lessonId: 'sxh', lessonTitle: 'Sốt xuất huyết', lessonOrder: 2, episodeOrder: 1, title: 'SXH Tập 1', durationSec: 80 },
];

test('sortVideosCurriculum: luôn giữ đúng thứ tự Môn -> Bài -> Tập', () => {
    const sorted = sortVideosCurriculum(SAMPLE_VIDEOS);
    assert.deepEqual(sorted.map((v) => v.id), ['v1', 'v2', 'v3', 'v4', 'v5']);
});

test('createWatchTracker: đo thời lượng xem thực từng giây, chống kéo thanh tua gian lận', () => {
    const tr = createWatchTracker(60);
    // Kéo nhảy cóc từ 0 -> 58s không được tính là đã xem 90%!
    tr.onTimeUpdate(0, 1);
    tr.onTimeUpdate(58, 1);
    assert.ok(tr.getRatio() < 0.1, `Kéo tua phải bị chặn, nhận: ${tr.getRatio()}`);
    assert.equal(tr.hasCompleted(), false);

    // Phát liên tục ở tốc độ 2x (bước 0.8s mỗi lần timeupdate) -> tính đủ 90%+
    const tr2 = createWatchTracker(60);
    for (let t = 0; t <= 55; t += 0.8) {
        tr2.onTimeUpdate(t, 2);
    }
    assert.ok(tr2.getRatio() >= COMPLETION_THRESHOLD, `Xem thực 55/60s phải >= 90%, nhận: ${tr2.getRatio()}`);
    assert.equal(tr2.hasCompleted(), true);
});

test('evaluateVideoExit: lướt đi khi <90% gắn needsReturn=true và tự chèn lại sau 2 video', () => {
    const now = 1_700_000_000_000;
    const res = evaluateVideoExit({
        prevProg: null,
        video: SAMPLE_VIDEOS[1], // v1
        sessionRatio: 0.38,
        positionSec: 25.8,
        arm: 'intervention',
        sessionWatchSec: 25.8,
        nowMs: now,
    });
    assert.equal(res.nextProgress.completed, false);
    assert.equal(res.nextProgress.needsReturn, true);
    assert.equal(res.nextProgress.skippedEarlyCount, 1);
    assert.equal(res.shouldRequeue, true);
    assert.equal(res.eventType, 'early_skip');

    // Chèn thẻ nhắc xem nốt sau 2 video
    const baseFeed = buildSmartFeed({ videos: SAMPLE_VIDEOS, progressMap: {}, arm: 'intervention', nowMs: now });
    const nextFeed = insertRequeueCard(baseFeed, 0, SAMPLE_VIDEOS[1], 0.38, 2);
    assert.equal(nextFeed[3].video.id, 'v1');
    assert.equal(nextFeed[3].slotType, 'requeue');
    assert.match(nextFeed[3].badgeText, /38%/);

    // Khi quay lại xem nốt đủ >= 90% -> gỡ needsReturn, ghi requeue_complete và đặt lịch +1 ngày!
    const resDone = evaluateVideoExit({
        prevProg: res.nextProgress,
        video: SAMPLE_VIDEOS[1],
        sessionRatio: 0.94,
        positionSec: 64,
        wasRequeue: true,
        arm: 'intervention',
        sessionWatchSec: 39,
        nowMs: now + 60_000,
    });
    assert.equal(resDone.nextProgress.completed, true);
    assert.equal(resDone.nextProgress.needsReturn, false);
    assert.equal(resDone.nextProgress.requeueCompletedCount, 1);
    assert.equal(resDone.nextProgress.srsStage, 1);
    assert.equal(resDone.nextProgress.intervalDays, 1);
    assert.equal(resDone.eventType, 'requeue_complete');
});

test('computeNextForgettingSchedule: tăng bậc 1 -> 3 -> 7 -> 14 -> 30 -> 60 và reset khi quên', () => {
    const now = 1_700_000_000_000;
    let p = { srsStage: 0 };
    const got = [];
    for (let i = 0; i < 6; i++) {
        p = computeNextForgettingSchedule(p, 'good', now);
        got.push(p.intervalDays);
    }
    assert.deepEqual(got, [1, 3, 7, 14, 30, 60]);

    const reset = computeNextForgettingSchedule(p, 'again', now);
    assert.equal(reset.srsStage, 1);
    assert.equal(reset.intervalDays, 1);
});

test('buildSmartFeed: giữ ĐÚNG thứ tự tập mới và xen kẽ video cũ ĐẾN HẠN ôn theo đường cong lãng quên', () => {
    const now = 1_700_000_000_000;
    const progressMap = {
        v1: { completed: true, maxWatchedRatio: 0.98, srsStage: 2, intervalDays: 3, dueAt: now - 1000 }, // đến hạn ôn!
        v2: { completed: false, maxWatchedRatio: 0.4, needsReturn: true }, // xem dở <90%
    };
    const feed = buildSmartFeed({ videos: SAMPLE_VIDEOS, progressMap, arm: 'intervention', nowMs: now });
    // Thứ tự mới phải là v2 (nhắc xem nốt) -> v3 -> XEN KẼ v1 (ôn đường cong lãng quên!) -> v4 -> v5
    assert.deepEqual(feed.map((f) => `${f.video.id}:${f.slotType}`), [
        'v2:requeue',
        'v3:new',
        'v1:review',
        'v4:new',
        'v5:new',
    ]);

    // Nhánh Chứng (control): giữ thuần playlist v1..v5, KHÔNG xen kẽ, KHÔNG requeue
    const ctrl = buildSmartFeed({ videos: SAMPLE_VIDEOS, progressMap, arm: 'control', nowMs: now });
    assert.deepEqual(ctrl.map((f) => `${f.video.id}:${f.slotType}`), [
        'v1:playlist',
        'v2:playlist',
        'v3:playlist',
        'v4:playlist',
        'v5:playlist',
    ]);
});

test('groupVideosByLesson: chia gọn theo Môn -> Bài -> Tập và đếm tiến độ chính xác', () => {
    const now = 1_700_000_000_000;
    const progressMap = {
        v1: { completed: true, maxWatchedRatio: 0.96, dueAt: now - DAY_MS },
        v2: { completed: false, maxWatchedRatio: 0.45, needsReturn: true },
    };
    const grouped = groupVideosByLesson(SAMPLE_VIDEOS, progressMap, now);
    assert.equal(grouped.length, 1);
    assert.equal(grouped[0].subject, 'Nhi khoa Y4');
    assert.equal(grouped[0].lessons.length, 2);
    assert.equal(grouped[0].lessons[0].lessonId, 'tcc');
    assert.equal(grouped[0].lessons[0].completedCount, 1);
    assert.equal(grouped[0].lessons[0].dueCount, 1);
    assert.equal(grouped[0].lessons[0].needsReturnCount, 1);
});

test('RCT arm randomization, anonymization, KPI summary, and SPSS CSV export', () => {
    const arm1 = assignRctArm('user_abc_123', 'auto');
    assert.ok(arm1 === 'intervention' || arm1 === 'control');
    assert.equal(assignRctArm('user_abc_123', 'auto'), arm1); // ổn định 100%

    const anon = anonymizeUid('user_abc_123');
    assert.match(anon, /^P-[A-Z0-9]{6}$/);
    assert.equal(anonymizeUid('user_abc_123'), anon);

    const rows = [
        { userId: 'u1', arm: 'intervention', videoId: 'v1', completed: true, maxWatchedRatio: 0.96, skippedEarlyCount: 1, requeueCompletedCount: 1, hold2xCount: 2, totalWatchSec: 64, microQuizAttempts: 1, microQuizCorrect: 1 },
        { userId: 'u2', arm: 'control', videoId: 'v1', completed: false, maxWatchedRatio: 0.32, skippedEarlyCount: 1, requeueCompletedCount: 0, hold2xCount: 0, totalWatchSec: 21, microQuizAttempts: 0, microQuizCorrect: 0 },
    ];
    const summary = summarizeRctMetrics(rows);
    assert.equal(summary.intervention.completionRatePct, 100);
    assert.equal(summary.intervention.requeueRecoveryPct, 100);
    assert.equal(summary.intervention.quizAccuracyPct, 100);
    assert.equal(summary.control.completionRatePct, 0);

    const csv = buildProgressCsv(rows, { v1: SAMPLE_VIDEOS[1] });
    assert.ok(csv.startsWith('\uFEFFparticipant_anon_id,rct_arm,video_id'));
    assert.ok(!csv.includes('u1'), 'CSV xuất NCKH không được lộ UID gốc');
    assert.ok(csv.includes('intervention'));
    assert.ok(csv.includes('control'));
});

test('phim không được đi qua Vercel (từng làm cả web bị khóa 30/12/2026)', async () => {
    const { readdir, readFile } = await import('node:fs/promises');
    const goc = new URL('../../../', import.meta.url);
    for (const f of (await readdir(new URL('api/', goc), { recursive: true })).filter((x) => x.endsWith('.js'))) {
        assert.doesNotMatch(await readFile(new URL(`api/${f.replaceAll('\\', '/')}`, goc), 'utf8'), /releases\/download|video\/(mp4|webm)|github\.io\/phim-hoc/, `api/${f} đang chuyển phim`);
    }
    assert.doesNotMatch(await readFile(new URL('features/video-hoc/video-hoc.js', goc), 'utf8'), /\/api\/[^'"`\s]*(video|stream|phim|media)/i);
});

test('phimPages: phim sang đúng kho GitHub Pages, ảnh và link khác giữ nguyên', () => {
    const goc = 'https://github.com/zitthenkne/webhoctap2/releases/download/study-videos-nhe-v2/';
    assert.equal(phimPages(goc + 'a.mp4'), 'https://zitthenkne.github.io/phim-hoc-3/a.mp4');
    assert.equal(phimPages(goc + 'b.mp4'), 'https://zitthenkne.github.io/phim-hoc-1/b.mp4');
    assert.equal(phimPages(goc + 'a.jpg'), goc + 'a.jpg');
    assert.equal(phimPages('blob:x'), 'blob:x');
});

const phat = (tr, tu, den, toc = 1) => { tr.resetCursor(); for (let t = tu; t <= den + 1e-9; t += 0.25 * toc) tr.onTimeUpdate(t, toc); };

test('lượt xem: rê thanh tua không cộng giây, tua lui không cộng trùng, xem bù đúng đoạn thiếu là đủ', () => {
    const re = createWatchTracker(60);
    for (let t = 0; t < 60; t += 0.7) { re.resetCursor(); re.onTimeUpdate(t, 1); } // rê từ đầu tới cuối
    assert.equal(re.getRatio(), 0);

    const tr = createWatchTracker(60);
    phat(tr, 0, 20);
    phat(tr, 5, 20); // tua lui xem lại
    assert.equal(tr.getSegments(), '0-20');
    phat(tr, 40, 60); // tua tới, chạy tới hết phim
    assert.equal(tr.hasCompleted(), false);
    assert.deepEqual(tr.getGaps(), [{ from: 20, to: 40 }]);
    phat(tr, 20, 40);
    assert.equal(tr.hasCompleted(), true);

    const mo = createWatchTracker(60);
    mo.restoreSegments('0-20,40-60'); // mở lại máy: vẫn nhớ đúng đoạn thiếu
    assert.deepEqual(mo.getGaps(), [{ from: 20, to: 40 }]);

    tr.startViewing(); // xem lại từ đầu là lượt mới
    assert.equal(tr.getRatio(), 0);
    assert.ok(tr.getTotalWatchSec() > 70);
});

test('lượt xem: máy giật 4 giây vẫn tính là xem, nhảy 4 giây tức thì thì không', () => {
    const giat = createWatchTracker(60);
    giat.onTimeUpdate(10, 1, 1000);
    giat.onTimeUpdate(14, 1, 5000);
    assert.equal(giat.getSegments(), '10-14');
    const nhay = createWatchTracker(60);
    nhay.onTimeUpdate(10, 1, 1000);
    nhay.onTimeUpdate(14, 1, 1250);
    assert.equal(nhay.getSegments(), '');
});

test('câu hỏi: mỗi lượt một câu khác, câu sai quay lại, giải hết mới giãn lịch ôn', () => {
    const v = { id: 'v', questionBank: ['a', 'b', 'c'].map((id) => ({ id, question: id, options: ['x', 'y'], correctIndex: 0 })) };
    let p = { srsStage: 1 };
    const hoi = (ok) => { const q = pickQuestion(v, p); const r = applyQuizAnswer(p, v, q.id, ok, 0); p = r.next; return [q.id, r.rating, r.solved]; };
    assert.deepEqual(hoi(true), ['a', null, 1]);
    assert.deepEqual(hoi(false), ['b', 'again', 1]);
    assert.deepEqual(hoi(true), ['c', null, 2]);
    assert.deepEqual(hoi(true), ['b', 'good', 3]);
    assert.equal(p.intervalDays, 3);
    assert.deepEqual(hoi(true), ['a', null, 3]); // giải hết rồi: xoay vòng để ôn, không giãn thêm
    assert.equal(p.microQuizAttempts, 5);
    assert.equal(pickQuestion({ microQuiz: { question: 'q', options: ['x', 'y'], correctIndex: 1 } }, null).id, 'mq');
});

test('ôn đến hạn: trả lời đúng là giãn lịch một lần, xem lại phim ngay sau đó không giãn thêm; sai thì mai ôn lại', () => {
    const now = 1_700_000_000_000;
    const v = { id: 'v', durationSec: 60, questionBank: [{ id: 'a', question: 'a', options: ['x', 'y'], correctIndex: 0 }] };
    const due = { completed: true, maxWatchedRatio: 1, srsStage: 2, intervalDays: 3, dueAt: now - 1, quizSolved: ['a'] };
    const ok = applyQuizAnswer(due, v, 'a', true, now).next;
    assert.equal(ok.intervalDays, 7);
    const xem = (p) => evaluateVideoExit({ prevProg: p, video: v, sessionRatio: 0.95, wasReview: true, nowMs: now + 1000 }).nextProgress;
    assert.equal(xem(ok).intervalDays, 7);
    assert.equal(xem(applyQuizAnswer(due, v, 'a', false, now).next).intervalDays, 1);
    assert.equal(xem(due).intervalDays, 7); // không trả lời mà xem hết thì vẫn giãn như cũ
});

test('giải hết câu hỏi rồi lướt sớm thì không bị nhắc xem nốt, còn câu thì vẫn nhắc', () => {
    const v = { id: 'v', questionBank: ['a', 'b'].map((id) => ({ id, question: id, options: ['x', 'y'], correctIndex: 0 })) };
    const luot = (quizSolved) => evaluateVideoExit({ prevProg: { quizSolved }, video: v, sessionRatio: 0.3 });
    assert.equal(luot(['a', 'b']).shouldRequeue, false);
    assert.equal(luot(['a', 'b']).eventType, 'early_skip');
    assert.equal(luot(['a']).shouldRequeue, true);
});

test('chuỗi ngày: chỉ tính ngày có học, lỡ một ngày được cứu, lỡ hai ngày hoặc vừa cứu xong thì mất', () => {
    let r = tickStreak({ streakDays: 0, lastStudy: null }, '2026-12-01');
    assert.equal(r.streakDays, 1);
    assert.equal(tickStreak(r, '2026-12-01'), r);
    r = tickStreak(r, '2026-12-02');
    assert.equal(currentStreak(r, '2026-12-04'), 2);
    r = tickStreak(r, '2026-12-04'); // lỡ ngày 3, được cứu
    assert.deepEqual([r.streakDays, r.freezeAt], [3, '2026-12-04']);
    assert.equal(currentStreak(r, '2026-12-06'), 0); // vừa cứu xong, lại lỡ
    assert.equal(tickStreak(r, '2026-12-06').streakDays, 1);
    assert.equal(currentStreak(r, '2026-12-08'), 0);
});

test('bạn sưu tầm: trong một bài không trùng nhau', () => {
    const ds = Array.from({ length: 23 }, (_, i) => stickerIndex({ lessonId: 'ntt', episodeOrder: i + 1 }, 23));
    assert.equal(new Set(ds).size, 23);
});

test('luồng không hết: tập chưa xem lên trước, kể cả bài khác; không lặp tập vừa lướt; khóa không trùng', () => {
    const q = (id) => ({ id, question: id, options: ['x', 'y'], correctIndex: 0 });
    const videos = ['a1', 'a2', 'a3', 'b1'].map((id, i) => ({ id, subject: 'S', lessonId: id[0], lessonOrder: id[0] === 'a' ? 1 : 2, episodeOrder: i + 1, questionBank: [q('1'), q('2')] }));
    const xong = (extra) => ({ completed: true, maxWatchedRatio: 1, dueAt: 9e15, ...extra });
    const progressMap = { a1: xong({ quizSolved: ['1', '2'], lastWatchedAt: 1 }), a2: xong({ quizSolved: ['1'], lastWatchedAt: 2 }), a3: xong({ quizSolved: [], lastWatchedAt: 3 }) };
    let feed = buildSmartFeed({ videos, progressMap, lessonFilter: 'a', startVideoId: 'a3', nowMs: 10 });
    const n = feed.length;
    feed = extendFeed(feed, { videos, progressMap, lessonFilter: 'a', nowMs: 10 });
    assert.equal(feed[n].video.id, 'b1');
    for (let i = 0; i < 6; i++) feed = extendFeed(feed, { videos, progressMap, lessonFilter: 'a', nowMs: 10 });
    assert.ok(feed.length > n + 5);
    assert.equal(new Set(feed.map((s) => s.slotKey)).size, feed.length);
    for (let i = n; i < feed.length; i++) assert.notEqual(feed[i].video.id, feed[i - 1].video.id);
    const ctl = extendFeed(buildSmartFeed({ videos, arm: 'control' }), { videos, arm: 'control' });
    assert.deepEqual(ctl.slice(4).map((s) => s.video.id), ['a1', 'a2', 'a3', 'b1']);
});

test('chọn một tập: luồng giữ đúng thứ tự bài, tập trước nằm ngay phía trên', () => {
    const feed = buildSmartFeed({ videos: SAMPLE_VIDEOS, lessonFilter: 'tcc', startVideoId: 'v3' });
    assert.deepEqual(feed.map((s) => s.video.id), ['v1', 'v2', 'v3', 'v4']);
});

test('có chia chương: thẻ ôn và thẻ nhắc đợi hết chương, không cắt ngang mạch bài', () => {
    const now = 1000;
    const videos = [
        ...[1, 2, 3].map((n) => ({ id: `a${n}`, lessonId: 'L', lessonOrder: 1, episodeOrder: n, chapter: 'A' })),
        ...[4, 5].map((n) => ({ id: `b${n}`, lessonId: 'L', lessonOrder: 1, episodeOrder: n, chapter: 'B' })),
        { id: 'cu', lessonId: 'K', lessonOrder: 2, episodeOrder: 1, chapter: 'K' },
    ];
    const feed = buildSmartFeed({ videos, progressMap: { cu: { completed: true, dueAt: 1 } }, nowMs: now });
    assert.deepEqual(feed.map((s) => s.video.id), ['a1', 'a2', 'a3', 'cu', 'b4', 'b5']);
    const lines = buildSmartFeed({ videos, nowMs: now });
    assert.deepEqual(insertRequeueCard(lines, 0, videos[0], 0.4).map((s) => s.video.id).slice(0, 5), ['a1', 'a2', 'a3', 'a1', 'b4']);
});

test('lộ trình: không tập nào xếp hai chỗ, tập mới nằm cuối bài, bạn sưu tầm giữ như cũ', () => {
    const ids = LO_TRINH.flatMap((k) => k.bai.flatMap((b) => b.chuong.flatMap((c) => c.tap)));
    assert.equal(new Set(ids).size, ids.length);
    const goc = [
        { id: 'ntt-tap11', lessonId: 'nhiem-trung-tieu', episodeOrder: 11 },
        { id: 'ntt-tap05', lessonId: 'nhiem-trung-tieu', episodeOrder: 5 },
        { id: 'ntt-tap99', lessonId: 'nhiem-trung-tieu', episodeOrder: 99 },
        { id: 'nhi-cd32-ep01', lessonId: 'nhi-cd32-tieu-chay-cap', episodeOrder: 1 },
        { id: 'la', subject: 'Ngoại', lessonId: 'la', episodeOrder: 1 },
    ];
    const xep = applyRoute(goc);
    assert.deepEqual(sortVideosCurriculum(xep).map((v) => v.id), ['nhi-cd32-ep01', 'ntt-tap11', 'ntt-tap05', 'ntt-tap99', 'la']);
    assert.equal(xep[0].chapter, 'Lấy và đọc nước tiểu');
    assert.equal(xep[0].episodeTotal, 3);
    xep.forEach((v, i) => assert.equal(stickerIndex(v, 19), stickerIndex(goc[i], 19)));
});

test('phim dựng lại: đổi link phim, chỉ giữ câu hỏi phim mới có dạy và trỏ đúng giây', () => {
    const q = (id, at) => ({ id, at, question: id, options: ['a', 'b'], correctIndex: 0 });
    const [v, khac] = applyRoute([
        { id: 'ho-tap01', lessonId: 'tiep-can-ho', episodeOrder: 1, videoUrl: 'cu.mp4', durationSec: 52.9, questionBank: [q('hoq1', 43), q('ho1-1', 3), q('ho1-2', 9)] },
        { id: 'ho-tap03', lessonId: 'tiep-can-ho', episodeOrder: 3, videoUrl: 'cu3.mp4', durationSec: 50, questionBank: [q('x', 1)] },
    ]);
    assert.match(v.videoUrl, /study-videos-seek-v1\/ho2-tap01-[0-9a-f]{8}\.mp4$/);
    assert.deepEqual(v.questionBank.map((x) => x.id), ['ho1-2', 'ho1-1']);
    assert.ok(v.questionBank.every((x) => x.at < v.durationSec));
    assert.equal(khac.videoUrl, 'cu3.mp4');
});

test('tài khoản: gộp hai máy không mất rương, tim, chuỗi ngày; gộp thứ tự nào, mấy lần cũng như nhau', () => {
    const a = {
        ret: { lastDate: '2026-12-30', lastStudy: '2026-12-30', streakDays: 5, todayDoneIds: ['x'], xp: 100, likedIds: ['v1', 'v2'], likeAt: { v2: 10 } },
        game: { open: ['b1:0'], hero: 'tho', heroAt: 5, at: { b1: 2 } },
        taste: { taste: { b1: [1, 10] }, known: ['v1'], mode: ['on', 1] },
    };
    const b = {
        ret: { lastDate: '2026-12-31', lastStudy: '2026-12-31', streakDays: 1, todayDoneIds: ['y'], xp: 40, likedIds: ['v3'], likeAt: { v2: -20 } },
        game: { open: ['b2:0'], hero: 'soc', heroAt: 9, at: { b1: 1, b2: 3 }, hit: { q: 2 } },
        taste: { taste: { b1: [-1, 20], b2: [2, 5] }, known: ['v2'], mode: ['hoc', 7] },
    };
    const g = gopHoc(a, b);
    assert.deepEqual(gopHoc(b, a), g);
    assert.deepEqual(gopHoc(g, a), g);
    assert.equal(g.ret.streakDays, 6); // hôm qua học máy kia, hôm nay học máy này
    assert.equal(g.ret.xp, 100);
    assert.deepEqual(g.ret.todayDoneIds, ['y']);
    assert.deepEqual(g.ret.likedIds, ['v1', 'v3']); // v2 đã bỏ tim sau
    assert.deepEqual(g.game, { open: ['b1:0', 'b2:0'], hero: 'soc', heroAt: 9, at: { b1: 2, b2: 3 }, hit: { q: 2 } });
    assert.deepEqual(g.taste, { taste: { b1: [-1, 20], b2: [2, 5] }, known: ['v1', 'v2'], mode: ['hoc', 7] });
    assert.deepEqual(gopHoc(gopHoc({}, a), {}), gopHoc(a, {})); // tài khoản mới tinh
    // nghỉ dài rồi học lại: không nối hai chuỗi cách nhau
    assert.equal(gopHoc(a, { ret: { lastStudy: '2027-01-10', streakDays: 2 } }).ret.streakDays, 2);
});

test('khách đăng nhập: tập đã học xong trong tài khoản không bị lần xem dở lúc là khách kéo lùi', () => {
    const cu = { completed: true, maxWatchedRatio: 1, completedCount: 2, srsStage: 3, dueAt: 999, quizSolved: ['q1'], lastWatchedAt: 10 };
    const khach = { completed: false, maxWatchedRatio: 0.2, needsReturn: true, srsStage: 0, dueAt: 5, quizSolved: ['q2'], lastWatchedAt: 20 };
    const g = gopTienDo(cu, khach);
    assert.deepEqual([g.completed, g.needsReturn, g.maxWatchedRatio, g.dueAt, g.lastWatchedAt], [true, false, 1, 999, 20]);
    assert.deepEqual(g.quizSolved, ['q1', 'q2']);
    assert.equal(gopTienDo(undefined, khach), khach);
});
