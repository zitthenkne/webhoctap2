import { showToast } from '../../core/utils.js';
import { room } from './room-state.js';

const tools = () => import('./room-tools.js');
const extras = () => import('./room-extras.js');
const MODS = {
    scratch: tools,
    calc: tools,
    ink: () => import('./room-ink.js'),
    dictate: extras,
    meme: extras,
    '5050': extras,
};
const loaded = new Map();
const pending = new Map();
let latestCtx;
let preloaded = false;

function load(id) {
    const loader = MODS[id];
    if (!loader) return Promise.reject(new Error('Unknown tool'));
    if (loaded.has(loader)) return Promise.resolve(loaded.get(loader));
    if (!pending.has(loader)) {
        pending.set(loader, loader().then(m => {
            loaded.set(loader, m);
            pending.delete(loader);
            if (latestCtx) m.onRender?.(latestCtx);
            return m;
        }, err => {
            pending.delete(loader);
            throw err;
        }));
    }
    return pending.get(loader);
}

export function runPersonalTool(id) {
    return load(id).then(m => m.run(id), () => showToast('Tính năng đang cập nhật', 'info'));
}

// Nút công cụ đầu thẻ đề: bấm lần nữa khi khung đang mở = đóng
document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-qtool]');
    if (!b) return;
    const id = b.dataset.qtool;
    const panel = id === 'calc' || id === 'scratch' ? document.getElementById(id === 'calc' ? 'qt-calc' : 'qt-scratch') : null;
    if (panel && !panel.hidden && panel.getBoundingClientRect().width) return void panel.querySelector('.qt-x')?.click();
    runPersonalTool(id);
});

export function stageRendered(ctx) {
    latestCtx = ctx;
    const b5 = document.querySelector('[data-qtool="5050"]');
    if (b5) b5.hidden = room.session?.allow5050 !== true;
    for (const m of new Set(loaded.values())) m.onRender?.(ctx);
    if (!preloaded) {
        preloaded = true;
        const preload = () => {
            for (const id of ['dictate']) {
                const loader = MODS[id];
                if (loaded.has(loader)) continue;
                load(id).catch(() => {});
            }
        };
        if (typeof requestIdleCallback === 'function') requestIdleCallback(preload);
        else setTimeout(preload, 300);
    }
}

// Trả promise xong khi CSS đã áp (meme / ink cần CSS trước khi hiện, kẻo chen vào bố cục)
let cssP = null;
export function loadPersonalCss() {
    if (cssP) return cssP;
    const link = document.createElement('link');
    link.id = 'personal-tools-css';
    link.rel = 'stylesheet';
    link.href = 'ca-nhan.css';   // sinh bởi sinh-ca-nhan.mjs từ CSS trang làm 1 mình
    cssP = new Promise(res => { link.onload = link.onerror = res; });
    document.head.appendChild(link);
    return cssP;
}
