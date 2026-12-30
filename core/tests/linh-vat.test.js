import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LINH_VAT, linhVatUrl, linhVatHtml, linhVatO, hinhHtml, hinhChu } from '../linh-vat.js';

const KHO = new URL('../../assets/linh-vat/', import.meta.url);
const khai = [...readFileSync(new URL('../linh-vat.js', import.meta.url), 'utf8').matchAll(/^\s+([a-z-]+)\|/gm)].map(m => m[1]);

test('hình khai báo và tệp trong assets/linh-vat khớp nhau, không trùng tên', () => {
    assert.equal(new Set(khai).size, khai.length);
    assert.deepEqual([...khai].sort(), readdirSync(KHO).filter(f => f.endsWith('.webp')).map(f => f.replace('.webp', '')).sort());
});

test('mỗi con vật một emoji riêng và đều có ảnh; emoji cũ của người dùng vẫn ra hình', () => {
    assert.equal(LINH_VAT.length, 72);
    for (const e of LINH_VAT) assert.ok(existsSync(fileURLToPath(linhVatUrl(e))), e);
    assert.equal(linhVatUrl('🐿'), linhVatUrl('🐿️'));
    for (const e of LINH_VAT) assert.ok(existsSync(fileURLToPath(linhVatO(e).match(/url\('(.+?)'\)/)[1])), `tấm gộp của ${e}`);
});

test('ký hiệu lạ không chèn được mã vào trang', () => {
    for (const f of [linhVatHtml, hinhHtml]) assert.ok(!f('<img src=x onerror=alert(1)>').includes('<'));
    assert.ok(!hinhHtml('hm-"><script>').includes('<script'));
    assert.equal(hinhChu('hm-khong-co'), '📁');
    assert.match(hinhHtml('hm-soc'), /class="hm-soc"/);
});

test('hình mini đủ nhẹ: mỗi tệp dưới 4KB, mỗi tấm gộp dưới 48KB', () => {
    const nang = (kho, max) => readdirSync(kho, { withFileTypes: true }).filter(f => f.isFile() && statSync(new URL(f.name, kho)).size > max).map(f => f.name);
    assert.deepEqual(nang(KHO, 4096), []);
    assert.deepEqual(nang(new URL('tam/', KHO), 49152), []);
});
