/**
 * features/video-hoc/am-thanh.js
 * Tiếng bấm và nhạc nền khu bản đồ, phát bằng Web Audio (iPhone chỉnh được âm lượng, vòng lặp không hở tiếng).
 * Nhạc CC0 (opengameart.org): nhac-cau-ca = "Gone Fishin'" của Memoraphile, nhac-ukulele = "Happy Ukelele Island Surfing Theme" của Tarush Singhal,
 * nhac-con-trung = "Insect Factory" và nhac-linh-chi = "Toy Soldiers" của Zane Little.
 */
const DIR = '../../assets/am-thanh/';
/** Chỗ của từng tiếng trong tieng.mp3: [giây bắt đầu, độ dài] */
const TIENG = { cham: [0.1, 0.09], tab: [0.29, 0.255], luot: [0.645, 0.26], mo: [1.005, 0.27], dong: [1.375, 0.15], tim: [1.625, 0.47], theo: [2.195, 0.229], nay: [2.524, 0.18], nuoc: [2.804, 0.271], buoc: [3.174, 0.12], dung: [3.394, 0.6], sai: [4.094, 0.49], sao: [4.684, 0.45], thuong: [5.234, 1.42], ruong: [6.754, 0.729] };
/** Độ dài một vòng lặp. Tệp có dư 0,25 giây mỗi đầu, trùng khớp với đầu bên kia */
const VONG = { 'nhac-cau-ca': 44.8598, 'nhac-con-trung': 33.9823, 'nhac-ukulele': 126.0606, 'nhac-linh-chi': 42.6667 };
const DU = 0.25;
const TO_NHAC = 0.32;
const KEY = 'vh_am_v1';

const prefs = { nhac: true, tieng: true };
try { Object.assign(prefs, JSON.parse(localStorage.getItem(KEY))); } catch (_) {}
let ctx = null;
let busNhac = null;
let bank = null;
let late = null; // cú chạm đầu tiên, tiếng còn đang giải mã
let want = null; // bài nên đang phát
let playing = null; // { name, src, vol, t0 }
const cho = {}; // bài → đang tới giây thứ mấy: quay lại đảo cũ thì nghe tiếp, không nghe lại từ đầu
let muted = () => false;

/** credentials omit = trình duyệt mở đường truyền riêng: đi chung với phim đang tải dở thì nhạc kẹt, có lúc câm hẳn. Mạng chập thì tải lại */
const load = (name, tries = 3) => fetch(`${DIR}${name}.mp3`, { credentials: 'omit', signal: AbortSignal.timeout?.(15000) })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .catch((e) => { if (tries < 2) throw e; return new Promise((ok) => setTimeout(ok, 800)).then(() => load(name, tries - 1)); });
const tieng = load('tieng').catch(() => null); // tải sẵn để cú chạm đầu tiên đã có tiếng; thiếu thì web vẫn chạy

/** Trình duyệt chỉ cho phát tiếng sau cú chạm đầu tiên */
function wake() {
    try {
        if (!ctx) {
            ctx = new (window.AudioContext || window.webkitAudioContext)();
            busNhac = ctx.createGain();
            busNhac.connect(ctx.destination);
            tieng.then((b) => b && ctx.decodeAudioData(b)).then((b) => { bank = b; if (late && performance.now() - late.at < 500) sfx(late.name, late.opt); }).catch(() => {});
            if (want) syncMusic();
        }
        if (ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {});
    } catch (_) { /* máy không có Web Audio */ }
}
for (const n of ['pointerdown', 'click', 'keydown']) window.addEventListener(n, wake, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => { if (ctx) (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {}); });

export function initSound(isMuted) { muted = isMuted; }
export const soundOn = (kind) => prefs[kind] && !muted();
export function setSound(kind, on) {
    prefs[kind] = on;
    try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (_) {}
    syncMusic();
}

export function sfx(name, { rate = 1, after = 0, vol = 1 } = {}) {
    if (!soundOn('tieng')) return;
    if (!bank) return void (late = { name, opt: { rate, after, vol }, at: performance.now() });
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = bank;
    src.playbackRate.value = rate;
    gain.gain.value = vol;
    src.connect(gain).connect(ctx.destination);
    src.start(ctx.currentTime + after, ...TIENG[name]);
    if (playing && /thuong|ruong/.test(name)) { // nhạc nền nhường tiếng thưởng
        const g = busNhac.gain;
        g.cancelScheduledValues(ctx.currentTime);
        g.setTargetAtTime(0.3, ctx.currentTime, 0.05);
        g.setTargetAtTime(1, ctx.currentTime + 1.5, 0.5);
    }
}

/** Đổi nhạc nền; null = tắt dần */
export function music(name) {
    want = name;
    syncMusic();
}

export async function syncMusic() {
    const name = want && soundOn('nhac') ? want : null;
    if (!ctx || playing?.name === name || (!playing && !name)) return;
    if (playing) {
        const { src, vol } = playing;
        vol.gain.cancelScheduledValues(ctx.currentTime);
        vol.gain.setTargetAtTime(0, ctx.currentTime, name ? 0.35 : 0.05); // sang đảo khác thì hòa vào nhau; vào xem phim thì nhường ngay
        if (src) { cho[playing.name] = (ctx.currentTime - playing.t0) % VONG[playing.name]; src.stop(ctx.currentTime + (name ? 1.8 : 0.3)); }
        else playing.dead = true; // chưa tải xong đã đổi bài
        playing = null;
    }
    if (!name) return;
    const me = playing = { name, src: null, vol: ctx.createGain(), dead: false };
    me.vol.gain.value = 0;
    me.vol.connect(busNhac);
    try {
        const buffer = await ctx.decodeAudioData(await load(name));
        if (me.dead) return;
        me.src = Object.assign(ctx.createBufferSource(), { buffer, loop: true, loopStart: DU, loopEnd: DU + VONG[name] });
        me.src.connect(me.vol);
        const tu = cho[name] || 0;
        me.t0 = ctx.currentTime - tu;
        me.src.start(0, DU + tu);
        me.vol.gain.setTargetAtTime(TO_NHAC, ctx.currentTime, 0.5);
    } catch (_) { if (playing === me) playing = null; }
}
