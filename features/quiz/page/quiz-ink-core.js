const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const SIZES = { pen: [1.3, 2.3, 3.8], hl: [10, 16, 24] };
const PEN_VAR = { ink: '--ink', red: '--bad-solid', blue: '--pick-solid', green: '--ok-solid' };
const HL_VAR = { ink: '--hue-butter', red: '--hue-blossom', blue: '--hue-sky', green: '--hue-mint' };
const PEN_KINDS = { fountain: [0.45, 1.1], ball: [0.85, 0.3], brush: [0.2, 1.8] };
const HEX = /^#[0-9a-f]{6}$/i;
let pal = {};

// Màu CSS (kể cả color-mix / var) -> chuỗi màu canvas hiểu được; canvas không nhận thì dùng màu dự phòng
let probe = null, probeCtx = null;
function cssColor(expr, fb) {
    if (!probe) {
        probe = document.createElement('i');
        probe.setAttribute('aria-hidden', 'true');
        probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none';
        document.body.appendChild(probe);
        probeCtx = document.createElement('canvas').getContext('2d');
    }
    probe.style.color = '';
    probe.style.color = expr;
    const c = getComputedStyle(probe).color;
    probeCtx.fillStyle = '#010203'; probeCtx.fillStyle = c;
    return probeCtx.fillStyle === '#010203' ? fb : c;
}
function readPalette() {
    const cs = getComputedStyle(document.documentElement);
    pal = { pen: {}, hl: {} };
    for (const k in PEN_VAR) { pal.pen[k] = cs.getPropertyValue(PEN_VAR[k]).trim() || '#5A4640'; pal.hl[k] = cs.getPropertyValue(HL_VAR[k]).trim() || '#F2BE2E'; }
    if (!document.body) return;
    pal.paper = cssColor('var(--paper)', '#FFFCF8');
    pal.rule = cssColor('var(--rule)', 'rgba(126, 192, 238, .24)');
    pal.dot = cssColor('var(--dot)', 'rgba(236, 160, 165, .34)');
    pal.margin = cssColor('color-mix(in srgb, var(--hue-blossom) 55%, transparent)', 'rgba(255, 143, 184, .55)');
    pal.lasso = cssColor('var(--ink-lav)', '#7C5CC4');
    pal.lassoFill = cssColor('color-mix(in srgb, var(--hue-lav) 10%, transparent)', 'rgba(185, 162, 240, .1)');
}
const colorOf = (st) => (st.t === 'hl' ? pal.hl : pal.pen)[st.c] || (HEX.test(st.c || '') ? st.c : pal.pen.ink);

function setStyle(ctx, st) {
    const col = colorOf(st);
    ctx.strokeStyle = col; ctx.fillStyle = col;
}
// Bề rộng tại điểm k: bút đậm nhạt theo lực nhấn (lực đã làm mượt lúc ghi) và kiểu bút, dạ quang đều nét.
// Ba điểm đầu vuốt nhọn nhẹ như mực thật đặt xuống giấy (bút bi thì không).
const TAPER = [0.62, 0.8, 0.92];
const widthAt = (st, k) => {
    if (st.t === 'hl') return st.w;
    const K = PEN_KINDS[st.k] || PEN_KINDS.fountain;
    return st.w * (K[0] + K[1] * st.p[k * 3 + 2]) * (k < 3 && st.k !== 'ball' ? TAPER[k] : 1);
};
// Lực (0–1) cho điểm sắp thêm vào nét st — dùng chung giấy nháp + vẽ lên hình (quiz-ink.js); c = trạng thái nét đang vẽ.
// - Bút: cong lực p^0,65 (viết nhẹ tay vẫn rõ nét, đè mạnh mới đậm hẳn), làm mượt, mỗi điểm đổi tối đa 0,12 -> đậm nhạt chuyển êm, không giật cục.
// - Apple Pencil hay báo lực 0 ở lúc chạm xuống -> điểm đầu chờ lực thật của điểm kế rồi điền ngược (hết chấm đậm ở đầu nét).
// - Chuột / ngón tay không có lực: giả lực theo tốc độ như mực bút máy — đi chậm đậm, lướt nhanh mảnh.
function inkPressure(c, ev, x, y, st) {
    const n = st.p.length / 3, now = ev.timeStamp || performance.now();
    let raw;
    if (ev.pointerType === 'pen') {
        if (ev.pressure > 0) raw = Math.pow(Math.min(1, ev.pressure), 0.65);
        else if (!n) { c.pend = true; c.lt = now; return 0.5; }
        else raw = c.lastRaw === undefined ? 0.5 : c.lastRaw;
        c.lastRaw = raw;
    } else if (!n) raw = 0.62;
    else {
        const dt = Math.max(1, now - (c.lt || now - 16)), v = Math.hypot(x - st.p[n * 3 - 3], y - st.p[n * 3 - 2]) / dt;   // px / ms
        raw = clamp(0.78 - v * 0.22, 0.3, 0.78);
    }
    c.lt = now;
    let ps = raw;
    if (n) {
        if (c.pend) { c.pend = false; st.p[2] = Math.round(raw * 100) / 100; c.ps = raw; }
        ps = c.ps + clamp(c.ps * 0.55 + raw * 0.45 - c.ps, -0.12, 0.12);
    }
    c.ps = ps;
    return Math.round(ps * 100) / 100;
}
// Đoạn kết thúc ở điểm k (k ≥ 1): cong bậc 2 từ trung điểm (k-2,k-1) qua điểm k-1 tới trung điểm (k-1,k)
function penSeg(ctx, st, k) {
    const p = st.p, i = (k - 1) * 3, x0 = p[i], y0 = p[i + 1], mx = (x0 + p[i + 3]) / 2, my = (y0 + p[i + 4]) / 2;
    ctx.lineWidth = widthAt(st, k - 1);
    ctx.beginPath();
    if (k === 1) ctx.moveTo(x0, y0);
    else ctx.moveTo((p[i - 3] + x0) / 2, (p[i - 2] + y0) / 2);
    if (k === 1) ctx.lineTo(mx, my); else ctx.quadraticCurveTo(x0, y0, mx, my);
    ctx.stroke();
}
function penTail(ctx, st) {
    const p = st.p, n = p.length / 3;
    if (n === 1) { ctx.beginPath(); ctx.arc(p[0], p[1], widthAt(st, 0) / 2, 0, Math.PI * 2); ctx.fill(); return; }
    const i = (n - 2) * 3;
    ctx.lineWidth = widthAt(st, n - 1);
    ctx.beginPath(); ctx.moveTo((p[i] + p[i + 3]) / 2, (p[i + 1] + p[i + 4]) / 2); ctx.lineTo(p[i + 3], p[i + 4]); ctx.stroke();
}
function hlPath(ctx, st) {
    const p = st.p, n = p.length / 3;
    ctx.save();
    ctx.globalAlpha = 0.4; ctx.lineWidth = st.w;
    ctx.beginPath(); ctx.moveTo(p[0], p[1]);
    for (let k = 1; k < n; k++) ctx.quadraticCurveTo(p[k * 3 - 3], p[k * 3 - 2], (p[k * 3 - 3] + p[k * 3]) / 2, (p[k * 3 - 2] + p[k * 3 + 1]) / 2);
    ctx.lineTo(p[n * 3 - 3], p[n * 3 - 2] + (n === 1 ? 0.01 : 0));
    ctx.stroke();
    ctx.restore();
}
// Chữ gõ: { t: 'tx', x, y (góc trên trái), s: nội dung, c: màu, f: cỡ chữ }
const FONT = (f) => `600 ${f}px "Patrick Hand", Quicksand, system-ui, sans-serif`;
const LH = 1.25;
const boxCache = new WeakMap();
function textBox(st) {
    let b = boxCache.get(st);
    if (b) return b;
    const c = probeCtx || document.createElement('canvas').getContext('2d');
    c.save(); c.font = FONT(st.f);
    const lines = st.s.split('\n');
    const w = Math.max(4, ...lines.map(l => c.measureText(l).width));
    c.restore();
    b = { x: st.x, y: st.y, w, h: lines.length * st.f * LH };
    boxCache.set(st, b);
    return b;
}
function drawText(ctx, st) {
    ctx.save();
    ctx.font = FONT(st.f); ctx.textBaseline = 'top'; ctx.fillStyle = colorOf(st);
    st.s.split('\n').forEach((l, i) => ctx.fillText(l, st.x, st.y + i * st.f * LH + st.f * 0.1));
    ctx.restore();
}
// Vẽ lại cả nét (lật câu, hoàn tác, đổi cỡ ngăn): các đoạn cùng bề rộng (làm tròn 0,25px) đi chung một path ->
// trang nhiều nét trên iPad / điện thoại vẽ lại nhanh hơn nhiều so với stroke() từng đoạn. Khi đang viết vẫn vẽ từng đoạn (penSeg).
function drawStroke(ctx, st) {
    if (st.t === 'tx') { drawText(ctx, st); return; }
    setStyle(ctx, st);
    if (st.t === 'hl') { hlPath(ctx, st); return; }
    const p = st.p, n = p.length / 3;
    let w = -1;
    for (let k = 1; k < n; k++) {
        const i = (k - 1) * 3, x0 = p[i], y0 = p[i + 1], mx = (x0 + p[i + 3]) / 2, my = (y0 + p[i + 4]) / 2;
        const wk = Math.round(widthAt(st, k - 1) * 4) / 4;
        if (wk !== w) {
            if (w >= 0) ctx.stroke();
            w = wk; ctx.lineWidth = w; ctx.beginPath();
            if (k === 1) ctx.moveTo(x0, y0); else ctx.moveTo((p[i - 3] + x0) / 2, (p[i - 2] + y0) / 2);
        }
        if (k === 1) ctx.lineTo(mx, my); else ctx.quadraticCurveTo(x0, y0, mx, my);
    }
    if (w >= 0) ctx.stroke();
    penTail(ctx, st);
}

export { SIZES, readPalette, drawStroke, penSeg, penTail, hlPath, setStyle, inkPressure,
    PEN_VAR, PEN_KINDS, pal, colorOf, widthAt, FONT, LH, textBox, drawText };
