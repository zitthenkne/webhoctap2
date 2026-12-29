// scripts/nen-video-tua.mjs — nén lại phim Lướt Video để tua ra hình ngay trên điện thoại.
// Phim dựng xong chỉ có khung chính mỗi ~8 giây: mỗi cú tua, máy phải giải mã tới 250 khung Full HD rồi mới có hình.
// Ảnh bìa gốc có cái hơn 1MB cũng được thu còn 480px (~40KB).
// Bản nén có khung chính mỗi giây, nằm ở release riêng SEEK_TAG, trùng tên tệp (ảnh bìa đổi đuôi thành .jpg). Phim gốc và Firestore giữ nguyên.
//
// Có tập mới thì chạy lại, chỉ làm những tệp còn thiếu:
//   node scripts/nen-video-tua.mjs <thư-mục-tạm>      (cần `gh` đã đăng nhập; ffmpeg trong PATH hoặc biến FFMPEG)
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const REPO = 'zitthenkne/webhoctap2';
const LIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '../features/video-hoc/video-seek.js');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const tmp = process.argv[2];
if (!tmp) throw new Error('Thiếu thư mục tạm');
fs.mkdirSync(path.join(tmp, 'goc'), { recursive: true });
fs.mkdirSync(path.join(tmp, 'nen'), { recursive: true });

const { SEEK_TAG } = await import(`file://${LIST.replace(/\\/g, '/')}`);

const res = await fetch('https://firestore.googleapis.com/v1/projects/zitthenkne/databases/(default)/documents:runQuery', {
    method: 'POST',
    body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: 'study_videos' }],
        where: { fieldFilter: { field: { fieldPath: 'isPublic' }, op: 'EQUAL', value: { booleanValue: true } } },
        select: { fields: [{ fieldPath: 'videoUrl' }, { fieldPath: 'posterUrl' }] },
    } }),
});
if (!res.ok) throw new Error(`Firestore ${res.status}`);
const urls = [...new Set((await res.json()).flatMap((r) => [r.document?.fields.videoUrl?.stringValue, r.document?.fields.posterUrl?.stringValue])
    .filter((u) => u?.startsWith(`https://github.com/${REPO}/releases/download/`) && /\.(mp4|png|jpe?g)$/.test(u)))];
const outName = (u) => u.split('/').pop().replace(/\.(png|jpe?g)$/, '.jpg');

const uploaded = async () => {
    try {
        const { stdout } = await run('gh', ['release', 'view', SEEK_TAG, '--repo', REPO, '--json', 'assets', '--jq', '.assets[].name']);
        return new Set(stdout.split('\n').map((x) => x.trim()).filter(Boolean));
    } catch (e) {
        if (!/not found/i.test(e.stderr || '')) throw e;
        await run('gh', ['release', 'create', SEEK_TAG, '--repo', REPO, '--latest=false', '--title', 'Phim Lướt Video, bản tua nhanh', '--notes', 'Bản nén lại từ study-videos-v1 với khung chính mỗi giây. Sinh bởi scripts/nen-video-tua.mjs.']);
        return new Set();
    }
};
const have = await uploaded();
const todo = urls.filter((u) => !have.has(outName(u)));
console.log(`${urls.length} phim và ảnh bìa, còn ${todo.length} tệp cần nén`);

const queue = [...todo];
await Promise.all(Array.from({ length: 3 }, async () => {
    for (let u; (u = queue.shift());) {
        const name = u.split('/').pop();
        const src = path.join(tmp, 'goc', name);
        const out = path.join(tmp, 'nen', outName(u));
        try {
            if (!fs.existsSync(src)) {
                const r = await fetch(u);
                if (!r.ok) throw new Error(`tải ${r.status}`);
                fs.writeFileSync(src, Buffer.from(await r.arrayBuffer()));
            }
            if (!name.endsWith('.mp4')) await run(FFMPEG, ['-nostdin', '-v', 'error', '-y', '-i', src, '-vf', 'scale=480:-2', '-frames:v', '1', '-q:v', '4', out]);
            else await run(FFMPEG, ['-nostdin', '-v', 'error', '-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'medium', '-crf', '26',
                '-g', '30', '-bf', '2', '-pix_fmt', 'yuv420p', '-threads', '4', '-c:a', 'copy', '-movflags', '+faststart', out]);
            await run('gh', ['release', 'upload', SEEK_TAG, out, '--repo', REPO]);
            console.log('xong', name, (fs.statSync(src).size / 1e6).toFixed(2), '->', (fs.statSync(out).size / 1e6).toFixed(2), 'MB');
        } catch (e) {
            console.log('LỖI', name, String(e.stderr || e.message).slice(0, 200));
        }
    }
}));

const done = await uploaded();
const names = urls.map(outName).filter((n) => done.has(n)).sort();
fs.writeFileSync(LIST, `// TỰ SINH bởi scripts/nen-video-tua.mjs, đừng sửa tay. Phim có bản khung chính mỗi giây (tua ra hình ngay) và ảnh bìa đã thu nhỏ.
export const SEEK_TAG = '${SEEK_TAG}';
export const SEEK_FILES = new Set(${JSON.stringify(names, null, 4)});
`);
console.log(`${names.length}/${urls.length} tệp có bản nhẹ`);
