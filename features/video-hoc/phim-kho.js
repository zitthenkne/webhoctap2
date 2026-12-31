/**
 * features/video-hoc/phim-kho.js
 * Phim lấy ở đâu, bản nào, và kho phim trong máy. Bản gọn khoảng 2MB nên tải trước được trọn mấy tập kế:
 * lướt tới là chạy, tua không cần mạng, xem lại không tải lại, mất mạng vẫn xem được tập đã tải.
 */
import { phimPages } from './video-feed-core.js';
import { GON_FILES, GON_TAG, SEEK_FILES, SEEK_TAG } from './video-seek.js';

const KHO = 'zitthenkne-phim'; // sw.js giữ kho này khi lên phiên bản
const GIU = 80; // phim gần nhất giữ trong máy, khoảng 160MB

// iPhone, iPad và Safari không phát tệp GitHub Releases (kiểu application/octet-stream) nên lấy phim ở GitHub Pages. Không cho phim đi qua Vercel: từng làm cả web bị khóa.
const IS_APPLE = /iP(hone|ad|od)/.test(navigator.userAgent) || /^((?!chrom|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);

/** Bản gọn: AV1 540p đúng lưới điểm ảnh của hình pixel. Chỉ Chromium giữ được ô vuông sắc cạnh khi phóng to (.is-pixel trong video-hoc.css); máy khác xem sẽ mờ nên giữ bản H.264 1080p */
let gon = /Chrome\//.test(navigator.userAgent) && document.createElement('video').canPlayType('video/mp4; codecs="av01.0.04M.10, opus"') === 'probably';
if (gon) { // máy yếu giải mã AV1 không kịp thì thôi
    navigator.mediaCapabilities?.decodingInfo({ type: 'file', video: { contentType: 'video/mp4; codecs="av01.0.04M.10"', width: 540, height: 960, bitrate: 300_000, framerate: 30 } })
        .then((i) => { gon = i.smooth; }, () => {});
}

const tenGoc = (url) => String(url || '').split('/').pop().replace(/\.mp4$/, '');
/** Phim này, trên máy này, có cả hai bản: nét (~14MB) và gọn (~2MB) */
export const coGon = (rawUrl) => gon && GON_FILES.has(tenGoc(rawUrl));

let yeuToi = 0;
/** Bản nét vừa bị khựng: coi mạng là yếu trong 3 phút, sau đó thử lại bản nét */
export const baoKhung = () => { yeuToi = Date.now() + 180_000; };
/** Mạng đủ sức chạy bản nét không. Trình duyệt chỉ báo tới 10 Mbps */
export function mangKhoe() {
    const net = navigator.connection;
    return Date.now() > yeuToi && !net?.saveData && (net?.effectiveType ?? '4g') === '4g' && (net?.downlink ?? 10) >= 8;
}

let dungPages = IS_APPLE; // kho đang phát được bản nét: false = GitHub Releases, true = GitHub Pages

/** Link phim, ảnh trong GitHub Releases thành link phát được trên máy đang xem. lan = lần thử lại: 2 lấy ở kho kia, 3 lấy bản nét */
export function resolveMediaUrl(rawUrl, lan = 0, net = false) {
    let s = String(rawUrl || '').trim();
    if (!s) return '';
    const ten = s.split('/').pop();
    if (lan < 3 && !net && coGon(s)) {
        s = s.replace(/\/download\/[^/]+\/.*$/, `/download/${GON_TAG}/${tenGoc(s)}-av1.mp4`);
        return lan === 2 ? s : phimPages(s);
    }
    // Phim có bản khung chính dày (tua ra hình ngay), ảnh bìa có bản nhỏ: dùng bản đó
    const nhe = ten.replace(/\.(png|jpe?g)$/, '.jpg');
    if (SEEK_FILES.has(nhe)) s = s.replace(/\/download\/study-videos-v1\/.*$/, `/download/${SEEK_TAG}/${nhe}`);
    return IS_APPLE || (lan < 3 && dungPages !== (lan === 2)) ? phimPages(s) : s;
}

/** Bản nét vừa chạy được từ link này: phim sau lấy luôn ở kho đó */
export function khoSong(src) {
    if (!IS_APPLE && src.startsWith('https:') && !src.endsWith('-av1.mp4')) dungPages = src.includes('.github.io/');
}

/** Bản gọn ở GitHub Pages thì tải trọn được. GitHub Releases không cho fetch, bản H.264 nặng ~14MB thì để trình duyệt tải dần */
const taiTronDuoc = (url) => /\.github\.io\/.*-av1\.mp4$/.test(url);

const moKho = () => caches.open(KHO).catch(() => null); // chế độ riêng tư có thể không cho mở

/** Phim đã nằm trong máy (Blob), chưa có thì null */
export async function phimTrongMay(url) {
    const res = taiTronDuoc(url) && await (await moKho())?.match(url).catch(() => null);
    return res ? res.blob() : null;
}

/** Trọn phim: có trong máy thì lấy ra, chưa thì tải về rồi cất */
export async function layPhim(url, signal) {
    const san = await phimTrongMay(url);
    if (san) return san;
    const res = await fetch(url, { signal, priority: 'low' });
    const blob = await res.blob();
    if (!res.ok || blob.size !== Number(res.headers.get('content-length'))) throw new Error(`phim ${res.status}`);
    catPhim(url, blob);
    return blob;
}

async function catPhim(url, blob) {
    try {
        const kho = await moKho();
        await kho.put(url, new Response(blob, { headers: { 'content-type': 'video/mp4' } }));
        for (const cu of (await kho.keys()).slice(0, -GIU)) await kho.delete(cu);
    } catch (_) { /* máy đầy: xem vẫn được, chỉ không cất */ }
}
