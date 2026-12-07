import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DOC_BYTES, makeRng, newSeed, shuffle, allocate, blocksOf, pickFromSet, buildMix, autoMixTitle, estimateBytes, srsPriority, mixTip, MIX_PRESETS, previewText } from '../quiz-mix-core.js';

test('phân bổ ba chế độ và các biên', () => {
    const sources = [{ id: 'a', count: 1 }, { id: 'b', count: 5 }, { id: 'c', count: 0 }];
    assert.deepEqual(allocate(sources, 4, 'proportional'), { a: 1, b: 3, c: 0 });
    assert.deepEqual(allocate(sources, 5, 'equal'), { a: 1, b: 4, c: 0 });
    assert.deepEqual(allocate(sources, 2, 'custom', { a: 4, b: 2.9, c: -1 }), { a: 1, b: 2, c: 0 });
    for (const mode of ['equal', 'proportional']) assert.deepEqual(allocate(sources, 99, mode), { a: 1, b: 5, c: 0 });
    for (const mode of ['equal', 'proportional']) {
        assert.deepEqual(allocate(sources, 0, mode, { a: 1 }), { a: 0, b: 0, c: 0 });
    }
    for (const mode of ['equal', 'proportional', 'custom']) {
        assert.deepEqual(allocate([], 10, mode), {});
        assert.deepEqual(allocate([{ id: 'z', count: 0 }], 10, mode), { z: 0 });
    }
    for (const total of [0, null]) assert.deepEqual(allocate(sources, total, 'custom', { a: 1, b: 2 }), { a: 1, b: 2, c: 0 });
});

test('khối ca và bốc không xé ca, vá khối nhỏ', () => {
    const qs = [{ caseId: 'x', question: '1' }, { caseId: 'x', question: '2' }, { question: '3' }, { caseId: 'x', question: '4' }, { caseId: ' ', question: '5' }];
    assert.deepEqual(blocksOf(qs).map(b => b.length), [2, 1, 1, 1]);
    assert.equal(blocksOf(qs, false).length, 5);
    const picked = pickFromSet(qs, 1, { rng: () => 0.99, priority: q => q.caseId === 'x' ? 10 : 0 });
    assert.equal(picked.length, 1);
    assert.notEqual(picked[0].question, '1');
    assert.notEqual(picked[0].question, '2');
    for (const n of [0, -1]) assert.deepEqual(pickFromSet(qs, n, { rng: () => { throw new Error('rng'); } }), []);
});

test('trộn tất định, nhóm nguồn, đổi tên ca và thống kê thực', () => {
    const sets = [{ id: 'a', title: 'A', questions: [{ question: '1', caseId: 'x', __temp: 1 }, { question: '2', caseId: 'x' }, { question: '3' }] }, { id: 'b', title: 'B', questions: [{ question: '4', caseId: 'x' }] }];
    const alloc = { a: 3, b: 1 };
    const opts = { seed: 42 };
    const mix = buildMix(sets, alloc, opts);
    assert.deepEqual(mix, buildMix(sets, alloc, opts));
    assert.deepEqual(mix.perSource, [{ id: 'a', title: 'A', n: 3 }, { id: 'b', title: 'B', n: 1 }]);
    const first = mix.questions.find(q => q.question === '1');
    assert.equal(first.caseId, 'a:x');
    assert.deepEqual(first.mixFrom, { id: 'a', title: 'A' });
    assert.equal('__temp' in first, false);
    assert.equal('caseId' in mix.questions.find(q => q.question === '3'), false);
    assert.equal(mix.questions.find(q => q.question === '4').caseId, 'b:x');
    assert.equal(Math.abs(mix.questions.findIndex(q => q.question === '1') - mix.questions.findIndex(q => q.question === '2')), 1);
    assert.deepEqual(buildMix(sets, alloc, { ...opts, order: 'grouped' }).questions.map(q => q.mixFrom.id), ['a', 'a', 'a', 'b']);
    assert.equal(buildMix(sets, { a: 1 }, opts).perSource[0].n, 1);
    const invalidCases = [null, undefined, '', '  '].map((caseId, i) => ({ question: String(i), caseId }));
    const invalidMix = buildMix([{ id: 'a', title: 'A', questions: invalidCases }], { a: 4 }, opts);
    assert.ok(invalidMix.questions.every(q => !Object.hasOwn(q, 'caseId')));
});

test('tiêu đề tự động theo ba nhánh và giới hạn độ dài', () => {
    const date = new Date(2024, 0, 2);
    assert.equal(autoMixTitle(['A'], 4, { folderName: 'Thư mục', date }), 'Đề trộn · Thư mục · 4 câu · 02/01');
    assert.equal(autoMixTitle(['A', 'B'], 4, { date }), 'Đề trộn · A + B · 4 câu');
    assert.equal(autoMixTitle(['A', 'B', 'C'], 4, { date }), 'Đề trộn · 3 bộ · 4 câu · 02/01');
    assert.ok(autoMixTitle(['x'.repeat(30)], 1, { date }).includes('x'.repeat(24) + '…'));
    assert.ok(autoMixTitle([], 1, { folderName: 'x'.repeat(200), date }).length <= 120);
    assert.equal(autoMixTitle(['A'], 4, { folderName: '  Thư mục  ', date }), 'Đề trộn · Thư mục · 4 câu · 02/01');
    assert.equal(autoMixTitle([], 4, { folderName: '  ', date }), 'Đề trộn · 0 bộ · 4 câu · 02/01');
});

test('ưu tiên SRS và tiện ích', () => {
    const map = { a: { n: 0, lapses: 2 }, b: { n: 3, lapses: 1 } };
    assert.equal(srsPriority(map, 'weak')({ question: 'a' }), 26);
    assert.equal(srsPriority(map, 'weak')({ question: 'b' }), 11);
    assert.equal(srsPriority(map, 'weak')({ question: 'c' }), 0);
    assert.equal(srsPriority(map, 'new')({ question: 'a' }), 0);
    assert.equal(srsPriority(map, 'new')({ question: 'c' }), 1);
    assert.equal(srsPriority(map, 'random'), null);
    assert.equal(srsPriority(null, 'weak')({ question: 'a' }), 0);
    assert.equal(srsPriority(undefined, 'new')({ question: 'a' }), 1);
    assert.equal(srsPriority({ a: { n: 0 } }, 'weak')({ question: 'a' }), 6);
    assert.equal(srsPriority({}, 'new')({ question: 'toString' }), 1);
    assert.equal(MAX_DOC_BYTES, 950000);
    assert.equal(estimateBytes('đ'), 4);
    assert.deepEqual(shuffle([1, 2, 3], makeRng(1)), shuffle([1, 2, 3], makeRng(1)));
    assert.ok(Number.isInteger(newSeed()));
});

test('lời nhắc trộn theo thứ tự ưu tiên và preset', () => {
    assert.deepEqual(mixTip({ loading: true }), { icon: 'fa-paw', text: 'Đang gom câu… đợi mình xíu nha 🐾' });
    assert.deepEqual(mixTip({ picked: 0, loading: false }), { icon: 'fa-hand-pointer', text: 'Meo~ Tick vài bộ đề ở bước 1 nha, mình trộn liền cho!' });
    assert.deepEqual(mixTip({ picked: 1 }), { icon: 'fa-seedling', text: 'Mới 1 bộ thôi á? Thêm bộ nữa cho đề phong phú nè 🌈' });
    assert.deepEqual(mixTip({ picked: 2, mode: 'custom', zeroSources: 1, priority: 'weak', total: 100 }), { icon: 'fa-broom', text: 'Có 1 bộ đang 0 câu, bỏ ra cho gọn nha' });
    assert.deepEqual(mixTip({ picked: 2, priority: 'weak', total: 100 }).icon, 'fa-heart-crack');
    assert.deepEqual(mixTip({ picked: 2, priority: 'new', total: 100 }).icon, 'fa-seedling');
    assert.deepEqual(mixTip({ picked: 2, total: 100 }), { icon: 'fa-mug-hot', text: 'Đề 100 câu ≈ 100 phút — nhớ uống nước nha 💧' });
    assert.deepEqual(mixTip({ picked: 2, total: 10 }), { icon: 'fa-wand-magic-sparkles', text: 'Ngon lành! 10 câu từ 2 bộ — sẵn sàng thi thử ✨' });
    assert.deepEqual(MIX_PRESETS.map(({ key }) => key), ['quick', 'exam', 'weak', 'new', 'all']);
});

test('previewText làm sạch và cắt văn bản', () => {
    assert.equal(previewText({ question: '  <b>Xin</b> **chào** __bạn__ `nha` #học > tốt ![ảnh](img.png) [xem](url)  ' }), 'Xin chào bạn nha học tốt ảnh xem');
    assert.equal(previewText({ question: 'abcdefghij' }, 5), 'abcde…');
});
