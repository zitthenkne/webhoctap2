// scripts/kiem-kho-phim.mjs — cổng cuối sau khi đăng phim: mọi phim công khai phải phát được ở CẢ HAI kho, không kho nào sắp đầy.
//   GitHub Releases: Android, máy tính. GitHub Pages (phim-hoc-1..3): iPhone, iPad, Safari và dự phòng.
//   node scripts/kiem-kho-phim.mjs [--cho]     --cho = đợi Pages đăng xong, tối đa 5 phút
import { phimPages } from '../features/video-hoc/video-feed-core.js';
import { GON_FILES, GON_TAG, SEEK_FILES, SEEK_TAG } from '../features/video-hoc/video-seek.js';

const TOI_DA_MB = 900; // GitHub Pages cho mỗi kho 1 GB
const res = await fetch('https://firestore.googleapis.com/v1/projects/zitthenkne/databases/(default)/documents:runQuery', {
    method: 'POST',
    body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: 'study_videos' }],
        where: { fieldFilter: { field: { fieldPath: 'isPublic' }, op: 'EQUAL', value: { booleanValue: true } } },
        select: { fields: [{ fieldPath: 'videoUrl' }] },
    } }),
});
if (!res.ok) throw new Error(`Firestore ${res.status}`);
const phim = [...new Set((await res.json()).map((r) => r.document?.fields.videoUrl?.stringValue).filter(Boolean))];
const loi = phim.length ? [] : ['không đọc được danh sách phim'];
const chuaNen = phim.filter((u) => !SEEK_FILES.has(u.split('/').pop()));
chuaNen.forEach((u) => loi.push(`chưa có bản nhẹ: ${u.split('/').pop()} (chạy: cbl.sh tua)`));

const nang = {};
async function thu(url, canMp4) {
    try {
        const r = await fetch(url, { headers: { range: 'bytes=0-0' }, signal: AbortSignal.timeout(20000) });
        await r.arrayBuffer();
        if (r.status !== 206 || (canMp4 && r.headers.get('content-type') !== 'video/mp4')) return `${r.status} ${r.headers.get('content-type')}`;
        if (canMp4) { const kho = url.split('/')[3]; nang[kho] = (nang[kho] || 0) + Number(r.headers.get('content-range').split('/')[1]) / 1e6; }
        return '';
    } catch (e) { return e.message; }
}
async function hong(ds, canMp4) {
    const con = [], hang = [...ds];
    await Promise.all(Array.from({ length: 12 }, async () => { for (let u; (u = hang.pop());) { const k = await thu(u, canMp4); if (k) con.push([u, k]); } }));
    return con;
}
const nhe = phim.filter((u) => !chuaNen.includes(u)).map((u) => u.replace(/\/download\/[^/]+\//, `/download/${SEEK_TAG}/`));
const gon = [...GON_FILES].map((t) => `https://github.com/zitthenkne/webhoctap2/releases/download/${GON_TAG}/${t}-av1.mp4`);
if (GON_FILES.size) phim.map((u) => u.split('/').pop().replace('.mp4', '')).filter((t) => !GON_FILES.has(t)).forEach((t) => loi.push(`chưa có bản gọn: ${t} (chạy: cbl.sh tua)`));
const han = Date.now() + (process.argv.includes('--cho') ? 300_000 : 0);
let [releases, pages] = await Promise.all([hong([...nhe, ...gon], false), hong([...nhe, ...gon].map(phimPages), true)]);
while (pages.length && Date.now() < han) {
    await new Promise((r) => setTimeout(r, 15000));
    pages = await hong(pages.map(([u]) => u), true);
}
[...releases, ...pages].forEach(([u, k]) => loi.push(`${k}: ${u}`));
for (const [kho, mb] of Object.entries(nang)) if (mb > TOI_DA_MB) loi.push(`${kho} đã ${Math.round(mb)} MB, gần trần 1 GB: thêm kho phim-hoc-4, sửa phép chia trong phimPages() và dang.yml của mọi kho`);

console.log(`${phim.length} phim công khai | ${Object.entries(nang).sort().map(([k, v]) => `${k} ${Math.round(v)} MB`).join(', ')}`);
loi.forEach((x) => console.log('LỖI', x));
console.log(loi.length ? `CHƯA XONG: ${loi.length} lỗi` : 'ĐỦ: phim nào cũng có ở cả hai kho');
process.exitCode = loi.length ? 1 : 0;
