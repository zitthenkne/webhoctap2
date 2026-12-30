// scripts/lam-bia-video.mjs — vẽ ảnh bìa có tên bài cho Lướt Video, ra assets/bia-video/<mã tập>.webp (~25KB).
// Hình lấy ngay từ kịch bản phim (bai.json + public/svg, public/v của từng tập), màu nền theo bài.
//
//   node scripts/lam-bia-video.mjs [--lai] <thư mục bài> [<thư mục bài>…]     (mỗi thư mục chứa tap01, tap02…; --lai = vẽ lại cả tập đã có)
//   Cần Google Chrome và playwright-core (đặt PLAYWRIGHT=đường dẫn gói nếu không nằm trong dự án).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { LO_TRINH } from '../features/video-hoc/lo-trinh.js';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../assets/bia-video');
const args = process.argv.slice(2);
const lai = args.includes('--lai');
const dirs = args.filter((a) => a !== '--lai');
fs.mkdirSync(OUT, { recursive: true });

// [nền trên, nền dưới]: mỗi bài một màu, lướt thư viện là nhận ra bài
const MAU = {
    'tiep-can-ho': ['#7dd3fc', '#2563eb'], 'tiep-can-kho-khe': ['#a5b4fc', '#6d28d9'],
    'tiep-can-tieu-chay': ['#fcd34d', '#ea580c'], 'dinh-duong-tre-em': ['#bef264', '#15803d'],
    'tiep-can-thieu-mau': ['#fda4af', '#be123c'], 'tiep-can-xuat-huyet': ['#f0abfc', '#a21caf'],
    'tiem-chung': ['#c4b5fd', '#4338ca'], 'phat-trien': ['#fdba74', '#db2777'],
    'nhiem-trung-tieu': ['#5eead4', '#0f766e'], 'phu-viem-cau-than': ['#93c5fd', '#1e40af'],
};
// Tập lẻ không nằm trong thư mục bài: mượn hình của bài khác
const LE = { 'nhi-cd32-ep01': { tieu_de: 'Nước ngọt kéo nước ra, Oresol kéo nước vào', muon: 'tieuchay-tap05' }, 'phu-tap09-loi-tieu-bun': { tieu_de: 'Phù to sao không chích lợi tiểu ngay?', muon: 'phu-tap20' } };
// Kịch bản có nhiều hình, máy chọn chưa đẹp thì chỉ định: [hình chính, hình phụ]
const CHON = JSON.parse(fs.existsSync(path.join(OUT, 'chon.json')) ? fs.readFileSync(path.join(OUT, 'chon.json'), 'utf8') : '{}');
const BO = /nen|mui-ten|dau-|khung|vach|canh-bao|khien/;
const TEN = new Map(LO_TRINH.flatMap((k) => k.bai.flatMap((b) => b.chuong.flatMap((c) => c.tap.map((id) => [id, { bai: b.id, chuong: c.ten }])))));

const url = (f) => `data:image/${f.endsWith('.svg') ? 'svg+xml' : 'webp'};base64,${fs.readFileSync(f).toString('base64')}`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function pickArt(dir, p) {
    const file = (v) => {
        const f = v.nhan_vat ? path.join(dir, 'public/v', `${v.nhan_vat}0.webp`) : v.hinh && path.join(dir, 'public', v.hinh);
        return f && fs.existsSync(f) ? f : null;
    };
    const byName = (n) => [path.join(dir, 'public/svg', `${n}.svg`), path.join(dir, 'public/v', `${n}0.webp`)].find((f) => fs.existsSync(f));
    if (CHON[p.id]) return CHON[p.id].map((n) => byName(n) || console.log(p.id, 'không có hình', n)).filter(Boolean);
    const diem = new Map();
    p.canh.forEach((c, i) => (c.vat || []).forEach((v) => {
        const f = file(v);
        if (!f || BO.test(path.basename(f))) return;
        const nguoi = !!v.nhan_vat;
        const cu = diem.get(f) || { f, nguoi, d: 0 };
        cu.d += (i === 0 ? 3 : 1) * Math.min(50, v.co || 20); // hình của cảnh mở đầu nói đúng chuyện của tập nhất
        diem.set(f, cu);
    }));
    // Vật tập nào cũng có (phe xấu, viên thuốc) thì không nói lên tập này: chia cho số tập nó xuất hiện
    for (const [f, x] of diem) x.d /= Math.sqrt(SO_TAP.get(`${p.bai}/${path.basename(f)}`) || 1) ** (x.nguoi ? 0.5 : 1.6);
    const xep = [...diem.values()].sort((a, b) => b.d - a.d);
    const chinh = xep.find((x) => !x.nguoi) || xep[0];
    const phu = xep.find((x) => x !== chinh && x.nguoi !== chinh?.nguoi) || xep.find((x) => x !== chinh);
    return [chinh, phu].filter(Boolean).map((x) => x.f);
}

/** Phần trước dấu : , ? là chữ vàng, còn lại chữ trắng */
function title(t) {
    const m = t.match(/^(.{4,30}?[:,?.])\s+(.+)$/);
    return m ? `<b>${esc(m[1])}</b> ${esc(m[2])}` : `<b>${esc(t)}</b>`;
}

function html(p, dir, font) {
    const [c1, c2] = MAU[p.bai] || ['#c4b5fd', '#5b21b6'];
    const [a, b] = pickArt(dir, p).map(url);
    const n = p.tieu_de.length;
    return `<style>
@font-face{font-family:B;src:url(${font});font-weight:400 800}
*{box-sizing:border-box;margin:0}body{width:540px;height:960px;overflow:hidden;position:relative;font-family:B;background:linear-gradient(180deg,${c1},${c2} 88%)}
.tia{position:absolute;inset:-300px -300px auto;height:1300px;background:repeating-conic-gradient(from 0deg at 50% 52%,#ffffff2e 0 9deg,#0000 9deg 18deg);-webkit-mask:radial-gradient(circle at 50% 52%,#000 0,#0000 62%)}
.mat{position:absolute;left:0;right:0;bottom:0;height:520px;background:linear-gradient(180deg,#0000,${c2} 55%)}
.a,.b{position:absolute;object-fit:contain;filter:drop-shadow(0 0 0 #fff) drop-shadow(5px 0 0 #fff) drop-shadow(-5px 0 0 #fff) drop-shadow(0 5px 0 #fff) drop-shadow(0 -5px 0 #fff) drop-shadow(0 16px 14px #0005)}
.a{left:${b ? 34 : 60}px;top:92px;width:${b ? 330 : 420}px;height:400px;transform:rotate(-4deg)}
.b{right:16px;top:216px;width:236px;height:310px;transform:rotate(5deg)}
.t{position:absolute;left:30px;right:30px;bottom:176px;min-height:230px;display:flex;align-items:center;justify-content:center;text-align:center}
.t span{font-weight:800;font-size:${n < 24 ? 80 : n < 36 ? 68 : n < 48 ? 60 : 54}px;line-height:1.08;color:#fff;text-wrap:balance;-webkit-text-stroke:14px #14142b;paint-order:stroke fill;letter-spacing:-.01em}
.t b{font-weight:800;color:#ffe14d}</style>
<div class="tia"></div>${a ? `<img class="a" src="${a}">` : ''}${b ? `<img class="b" src="${b}">` : ''}<div class="mat" style="z-index:0;opacity:.55"></div><div class="t"><span>${title(p.tieu_de)}</span></div>`;
}

const viec = dirs.flatMap((d) => fs.readdirSync(d).filter((x) => fs.existsSync(path.join(d, x, 'bai.json'))).map((x) => path.join(d, x)))
    .map((dir) => ({ dir, p: JSON.parse(fs.readFileSync(path.join(dir, 'bai.json'), 'utf8')) }))
    .flatMap((x) => [x, ...Object.entries(LE).filter(([, le]) => le.muon === x.p.id).map(([id, le]) => ({ dir: x.dir, p: { ...x.p, id, tieu_de: le.tieu_de } }))])
    .filter(({ p }) => TEN.has(p.id) && (lai || !fs.existsSync(path.join(OUT, `${p.id}.webp`))));
console.log('cần vẽ', viec.length);

// mỗi hình có mặt ở bao nhiêu tập của bài
const SO_TAP = new Map();
for (const { p } of dirs.flatMap((d) => fs.readdirSync(d).map((x) => path.join(d, x, 'bai.json'))).filter((x) => fs.existsSync(x)).map((x) => ({ p: JSON.parse(fs.readFileSync(x, 'utf8')) }))) {
    for (const n of new Set(p.canh.flatMap((c) => (c.vat || []).map((v) => (v.nhan_vat ? `${v.nhan_vat}0.webp` : v.hinh && path.basename(v.hinh)))))) SO_TAP.set(`${p.bai}/${n}`, (SO_TAP.get(`${p.bai}/${n}`) || 0) + 1);
}

const browser = await chromium.launch({ channel: 'chrome' });
let tong = 0;
await Promise.all(Array.from({ length: 5 }, async () => {
    const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
    for (let v; (v = viec.shift());) {
        const { dir, p } = v;
        await page.setContent(html({ ...p, bai: TEN.get(p.id).bai }, dir, `data:font/ttf;base64,${fs.readFileSync(path.join(dir, 'public/fonts/Baloo2.ttf')).toString('base64')}`));
        await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
            const s = document.querySelector('.t span'); // tên dài thì nhỏ chữ lại cho vừa khung
            for (let px = parseFloat(getComputedStyle(s).fontSize); px > 40 && (s.offsetHeight > 290 || s.scrollWidth > 480); px -= 3) s.style.fontSize = `${px}px`;
        });
        const png = (await page.screenshot()).toString('base64');
        const webp = await page.evaluate(async (d) => {
            const i = new Image();
            i.src = `data:image/png;base64,${d}`;
            await i.decode();
            const c = Object.assign(document.createElement('canvas'), { width: 540, height: 960 });
            c.getContext('2d').drawImage(i, 0, 0);
            return c.toDataURL('image/webp', 0.8).split(',')[1];
        }, png);
        const buf = Buffer.from(webp, 'base64');
        tong += buf.length;
        fs.writeFileSync(path.join(OUT, `${p.id}.webp`), buf);
    }
}));
await browser.close();
console.log('xong,', (tong / 1e6).toFixed(1), 'MB; còn thiếu bìa:', [...TEN.keys()].filter((id) => !fs.existsSync(path.join(OUT, `${id}.webp`))).join(' ') || 'không');
