import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KHO_QUAI, QUAI, THE_GIOI, duongDi, theGioiOf } from '../the-gioi.js';
import { LO_TRINH } from '../lo-trinh.js';

const dir = new URL('../../../assets/ban-do/the-gioi/', import.meta.url);
const co = (f) => fs.existsSync(new URL(f, dir));

test('mỗi bài trong lộ trình có thế giới riêng, đủ quái cho mọi chặng', () => {
    const bai = LO_TRINH.flatMap((k) => k.bai);
    for (const b of bai) {
        assert.ok(THE_GIOI[b.id], `${b.id} chưa có thế giới riêng`);
        assert.ok(THE_GIOI[b.id].quai.length >= b.chuong.length, `${b.id} thiếu quái`);
    }
    assert.equal(new Set(bai.map((b) => THE_GIOI[b.id].ma)).size, bai.length);
});

test('mọi hình của thế giới đều có tệp', () => {
    for (const t of Object.values(THE_GIOI)) {
        for (const f of [`do-${t.ma}`, `dich-${t.ma}`, `lat-${t.ma}`, `nen-${t.ma}-a`, `nen-${t.ma}-b`]) assert.ok(co(`${f}.webp`), f);
        for (const q of t.quai) assert.ok(QUAI[q] && KHO_QUAI[q], q);
        assert.ok(KHO_QUAI[`trum-${t.trum[0]}`], t.trum[0]);
    }
    for (const q of Object.keys(KHO_QUAI)) assert.ok(co(`quai-${q}.webp`), q);
});

test('đường đi hợp lệ với mọi kiểu, kể cả hai trạm thẳng hàng', () => {
    const pts = [{ x: 22, y: 100 }, { x: 22, y: 230 }, { x: 78, y: 360 }, { x: 50, y: 500 }];
    for (const t of Object.values(THE_GIOI)) assert.doesNotMatch(duongDi(t.kieu, pts), /NaN|undefined/);
});

test('bài chưa khai báo vẫn mượn được một thế giới, lần nào cũng như nhau', () => {
    assert.ok(theGioiOf('bai-moi').ma);
    assert.equal(theGioiOf('bai-moi'), theGioiOf('bai-moi'));
});
