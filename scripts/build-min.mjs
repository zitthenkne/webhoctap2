// scripts/build-min.mjs — Vercel chạy lúc deploy (vercel.json buildCommand): rút gọn JS/CSS NGAY TẠI CHỖ trong bản sao code của Vercel.
// Mã nguồn trong git giữ nguyên (chú thích tiếng Việt vẫn đọc được); người dùng tải bản đã bỏ chú thích + khoảng trắng (~-38% dung lượng nén).
//   - Chỉ bỏ khoảng trắng / chú thích / rút cú pháp an toàn — KHÔNG đổi tên biến (vài script thường dùng biến toàn cục chung).
//   - Tệp nào rút gọn lỗi -> giữ nguyên bản gốc. Thiếu esbuild -> bỏ qua cả bước, deploy vẫn như cũ.
//   - Tự chặn chạy nhầm trên máy (ghi đè mã nguồn!): cần VERCEL=1, hoặc `--force <thư-mục-bản-sao>` để thử ở bản sao.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const forced = args[0] === '--force' && args[1];
if (!forced && process.env.VERCEL !== '1') {
    console.log('[build-min] bỏ qua: chỉ chạy trên Vercel (hoặc --force <thư mục bản sao>)');
    process.exit(0);
}
const ROOT = path.resolve(forced ? args[1] : process.cwd());
if (forced && fs.existsSync(path.join(ROOT, '.git'))) {
    console.error('[build-min] từ chối: thư mục có .git — chỉ chạy trên BẢN SAO, không chạy trên repo thật');
    process.exit(1);
}

let esbuild;
try { esbuild = await import('esbuild'); }
catch (e) { console.log('[build-min] thiếu esbuild -> giữ nguyên mã gốc'); process.exit(0); }

// Chỉ mã trình duyệt tải: core/, features/ và JS/CSS ở thư mục gốc. Bỏ công cụ Node, test, máy chủ.
const DIRS = ['core', 'features'];
const SKIP_DIR = new Set(['node_modules', 'tests', 'test', '.git']);
const isAsset = (f) => /\.(js|css)$/.test(f) && !/\.(min|test)\.(js|css)$/.test(f);

const files = [];
const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.isDirectory()) { if (!SKIP_DIR.has(ent.name)) walk(path.join(dir, ent.name)); }
        else if (isAsset(ent.name)) files.push(path.join(dir, ent.name));
    }
};
for (const d of DIRS) if (fs.existsSync(path.join(ROOT, d))) walk(path.join(ROOT, d));
for (const ent of fs.readdirSync(ROOT, { withFileTypes: true })) if (ent.isFile() && isAsset(ent.name)) files.push(path.join(ROOT, ent.name));

let before = 0, after = 0, failed = 0;
for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const css = f.endsWith('.css');
    try {
        const { code } = esbuild.transformSync(src, css
            ? { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none' }
            : { loader: 'js', minifyWhitespace: true, minifySyntax: true, charset: 'utf8', legalComments: 'none' });
        if (code.length < src.length) { fs.writeFileSync(f, code); before += src.length; after += code.length; }
    } catch (e) {
        failed++;
        console.warn('[build-min] giữ nguyên', path.relative(ROOT, f), '-', String(e.message).split('\n')[0]);
    }
}
console.log(`[build-min] ${files.length} tệp, ${(before / 1024).toFixed(0)}KB -> ${(after / 1024).toFixed(0)}KB, lỗi giữ nguyên: ${failed}`);
