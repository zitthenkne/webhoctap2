// api/video-stream.js — Vercel Edge proxy chuẩn Content-Type: video/mp4 + Range 206 cho iOS Safari / Android Chrome.
// Chỉ cho phép stream tài sản nằm trong GitHub Releases của chính repo zitthenkne/webhoctap2 (chống SSRF tuyệt đối).
export const config = { runtime: 'edge' };

const REPO = 'zitthenkne/webhoctap2';
const SAFE_SEG = /^[A-Za-z0-9._-]{1,120}$/;

export default async function handler(req) {
    const url = new URL(req.url);
    const tag = url.searchParams.get('tag') || 'study-videos-v1';
    const file = url.searchParams.get('file') || '';

    if (!SAFE_SEG.test(tag) || !SAFE_SEG.test(file) || !/\.(mp4|webm|png|jpg|jpeg|webp)$/i.test(file)) {
        return new Response('Invalid media parameter', { status: 400 });
    }

    const upstreamUrl = `https://github.com/${REPO}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(file)}`;
    const fwdHeaders = new Headers();
    const range = req.headers.get('range');
    if (range) fwdHeaders.set('range', range);

    const upstream = await fetch(upstreamUrl, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: fwdHeaders,
        redirect: 'follow',
    });

    if (!upstream.ok && upstream.status !== 206) {
        return new Response('Media not found', { status: upstream.status });
    }

    const mime = file.endsWith('.mp4')
        ? 'video/mp4'
        : file.endsWith('.webm')
            ? 'video/webm'
            : file.endsWith('.png')
                ? 'image/png'
                : file.endsWith('.webp')
                    ? 'image/webp'
                    : 'image/jpeg';

    const outHeaders = new Headers();
    outHeaders.set('Content-Type', mime);
    outHeaders.set('Accept-Ranges', 'bytes');
    // Phim KHÔNG được lưu ở CDN: CDN bỏ qua header Range, sẽ trả khúc 206 của người đầu tiên cho mọi người -> phim hỏng.
    // Trình duyệt từng máy vẫn được giữ bản riêng.
    if (mime.startsWith('video/')) {
        outHeaders.set('Cache-Control', 'private, max-age=31536000, immutable');
        outHeaders.set('Vercel-CDN-Cache-Control', 'no-store');
    } else {
        outHeaders.set('Cache-Control', 'public, max-age=31536000, immutable');
    }
    const len = upstream.headers.get('content-length');
    const cr = upstream.headers.get('content-range');
    if (len) outHeaders.set('Content-Length', len);
    if (cr) outHeaders.set('Content-Range', cr);

    return new Response(req.method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        headers: outHeaders,
    });
}
