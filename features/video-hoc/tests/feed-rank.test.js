import test from 'node:test';
import assert from 'node:assert/strict';
import { bumpTaste, followedVideos, isFollowed, planFeed, readExit, tasteOf, toggleFollow } from '../feed-rank.js';
import { starsOf } from '../video-feed-core.js';
import { LO_TRINH, applyRoute, tachMon } from '../lo-trinh.js';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const goc = LO_TRINH.flatMap((k) => k.bai.flatMap((b) => b.chuong.flatMap((c) => c.tap.map((id) => ({ id, lessonId: b.id, episodeOrder: 1 })))));
const ALL = applyRoute(goc);
const HO = 'Y4/Nhi/Hô hấp/tiep-can-ho';
const KK = 'Y4/Nhi/Hô hấp/tiep-can-kho-khe';
const paths = ALL.map((v) => v.path);
const plan = (o) => planFeed({ videos: ALL, nowMs: NOW, rng: () => 0, ...o });
const lessonsOf = (slots) => [...new Set(slots.map((s) => s.video.lessonId))];
const seen = (ids, extra = {}) => Object.fromEntries(ids.map((id) => [id, { completed: true, maxWatchedRatio: 1, lastWatchedAt: NOW - DAY, dueAt: NOW + DAY, ...extra }]));

test('cây môn: Năm -> Môn -> Trại -> Bài -> Phần; phim ngoài lộ trình tự về đúng chỗ', () => {
    assert.ok(paths.every((p) => p.startsWith('Y4/Nhi/') && p.split('/').length === 5));
    assert.deepEqual(tachMon('Nhi khoa Y4'), { nam: 'Y4', mon: 'Nhi', trai: 'Chung' });
    assert.deepEqual(tachMon('Y5 · Nội · Tim mạch'), { nam: 'Y5', mon: 'Nội', trai: 'Tim mạch' });
    assert.deepEqual(tachMon(undefined), { nam: 'Y4', mon: 'Khác', trai: 'Chung' });
});

test('theo dõi: chỉ lên phim đã chọn, phim đăng sau trong mục đó cũng vào; tên gần giống không dính', () => {
    assert.deepEqual(lessonsOf(plan({ videos: followedVideos(ALL, [HO]), count: 30 })), ['tiep-can-ho']);
    assert.ok(isFollowed(['Y4/Nhi'], 'Y4/Nhi/Hô hấp/bai-moi/Tập mới'));
    assert.ok(!isFollowed(['Y4/Nhi/Hô hấp/ho'], 'Y4/Nhi/Hô hấp/ho-ra-mau'));
    assert.equal(followedVideos(ALL, ['Y4/Sản']).length, ALL.length);
});

test('theo dõi: bật cha thì gom con, bỏ một con thì giữ các con còn lại', () => {
    assert.deepEqual(toggleFollow([HO, 'Y4/Sản'], 'Y4/Nhi', paths), ['Y4/Sản', 'Y4/Nhi']);
    const left = toggleFollow(['Y4/Nhi'], HO, [...paths, 'Y4/Sản']);
    assert.ok(!isFollowed(left, `${HO}/Viêm phổi`) && isFollowed(left, KK));
    assert.equal(followedVideos(ALL, left).length, ALL.filter((v) => v.lessonId !== 'tiep-can-ho').length);
    assert.deepEqual(toggleFollow([HO], HO, paths), []);
});

test('cú lướt: bỏ ngang hai phim, hoặc lướt lia ba phim là chán; xem gần hết hay thả tim thì không', () => {
    assert.equal(readExit({ gained: 0.5 }).bored * 2, 2);
    assert.ok(readExit({ gained: 0.01 }).bored * 2 < 2 && readExit({ gained: 0.01 }).bored * 3 >= 2);
    assert.equal(readExit({ gained: 0.8 }).bored, null);
    assert.equal(readExit({ gained: 0.1, engaged: true }).bored, null);
    assert.ok(Math.abs(tasteOf(bumpTaste(null, -1, NOW), NOW + 4 * DAY) + 0.5) < 1e-9);
});

test('chán một bài: phim kế thuộc bài khác', () => {
    const videos = followedVideos(ALL, [HO, KK]);
    const feed = videos.slice(0, 3).map((video, i) => ({ video, slotType: 'new', slotKey: `k${i}` }));
    const next = plan({ videos, feed, cooled: { 'tiep-can-ho': { until: NOW + 1, chapter: 'Mũi, xoang, họng' } } });
    assert.deepEqual(lessonsOf(next), ['tiep-can-kho-khe']);
});

test('chỉ theo dõi một bài mà chán: sang phần khác, xen phim cũ, không ra ngoài bài', () => {
    const videos = followedVideos(ALL, [HO]);
    const feed = videos.slice(1, 4).map((video, i) => ({ video, slotType: 'new', slotKey: `k${i}` }));
    const next = plan({ videos, feed, progressMap: seen(['ho-tap14']), cooled: { 'tiep-can-ho': { until: NOW + 1, chapter: 'Mũi, xoang, họng' } } });
    assert.ok(next.length >= 6);
    assert.deepEqual(lessonsOf(next), ['tiep-can-ho']);
    assert.notEqual(next[0].video.chapter, 'Mũi, xoang, họng');
    assert.equal(next[1].video.id, 'ho-tap14');
});

test('phim mới đăng lên đầu; bài đang cuốn được phát trước và phát dài hơn', () => {
    assert.equal(plan({ fresh: new Set(['phu-tap20']) })[0].video.id, 'phu-tap20');
    const hot = plan({ taste: { 'tiep-can-kho-khe': [2, NOW] } });
    assert.equal(hot[0].video.lessonId, 'tiep-can-kho-khe');
});

test('luồng: không lặp phim, xen bài, trong một bài vẫn đúng thứ tự tập, chen tập đến hạn ôn', () => {
    let feed = [];
    const progressMap = seen(['ntt-tap01', 'ntt-tap02'], { dueAt: NOW - 1 });
    for (let i = 0; i < 25; i++) feed = [...feed, ...planFeed({ videos: ALL, feed, progressMap, nowMs: NOW })];
    const first = feed.slice(0, ALL.length);
    assert.equal(new Set(first.map((s) => s.video.id)).size, ALL.length);
    assert.equal(new Set(feed.map((s) => s.slotKey)).size, feed.length);
    assert.ok(lessonsOf(feed.slice(0, 12)).length >= 3);
    assert.ok(feed.slice(0, 6).some((s) => s.slotType === 'review'));
    for (const id of lessonsOf(first)) {
        const eps = first.filter((s) => s.video.lessonId === id && s.slotType === 'new').map((s) => s.video.episodeOrder);
        assert.deepEqual(eps, [...eps].sort((a, b) => a - b));
    }
});

test('xem hết vẫn còn phim, kể cả khi chỉ theo dõi đúng một tập', () => {
    const progressMap = seen(ALL.map((v) => v.id));
    assert.ok(plan({ progressMap }).length >= 6);
    const one = [ALL[0]];
    assert.equal(plan({ videos: one, progressMap, feed: [{ video: ALL[0] }] })[0].video.id, ALL[0].id);
});

test('Chỉ học bài: trọn bài đúng thứ tự, không thẻ ôn', () => {
    const next = plan({ quiet: true, count: 14, progressMap: seen(['ntt-tap01'], { dueAt: NOW - 1 }) , videos: followedVideos(ALL, [HO, 'Y4/Nhi/Thận, niệu']) });
    assert.ok(next.every((s) => s.slotType === 'new'));
    assert.equal(lessonsOf(next).length, 1);
});

test('sao của tập: xem hết, đúng nửa số câu, đúng hết câu; tập không có câu hỏi thì xem hết là ba', () => {
    const q = (id) => ({ id, question: id, options: ['a', 'b'], correctIndex: 0 });
    const v = { questionBank: ['1', '2', '3', '4'].map(q) };
    assert.equal(starsOf(v, null), 0);
    assert.equal(starsOf(v, { completed: true }), 1);
    assert.equal(starsOf(v, { completed: true, quizSolved: ['1'] }), 1);
    assert.equal(starsOf(v, { completed: true, quizSolved: ['1', '2'] }), 2);
    assert.equal(starsOf(v, { quizSolved: ['1', '2', '3', '4'] }), 2);
    assert.equal(starsOf(v, { completed: true, quizSolved: ['1', '2', '3', '4'] }), 3);
    assert.equal(starsOf({}, { completed: true }), 3);
});
