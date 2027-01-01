// room-deco.js — LỚP VẼ TẠM trên đề của phòng: ghi chú viết tay + mũi tên, dữ kiện được khoanh, chuỗi suy luận.
// Máy vẽ và kiểu dáng DÙNG CHUNG với trang làm bài: ../quiz/note-lines.js · ../quiz/page/quiz-reasoning.js · ../quiz/note-lines.css.
// Khác trang làm bài đúng một điều: chữ ở đây là ô sửa CHUNG của cả phòng, nên thẻ vẽ thêm không bao giờ được lọt vào bản lưu:
//   · bấm vào ô để sửa -> undecorate(ô) gỡ sạch (giữ con trỏ), rời ô thì vẽ lại;
//   · sanitizeHtml (room-editor.js) gỡ lần nữa trên mọi đường lưu.
// Câu không có ghi chú, không có hướng tư duy: không tải, không vẽ gì.
import { readReasoning, reasonPrefs } from '../quiz/quiz-reasoning-core.js';
import { isBare } from './room-ui.js';

const root = () => document.getElementById('quiz-live');
const boxOf = (n) => n.closest('#question-text, .rm-md, [data-live-edit]');
const DRAWN = '.an-band, .an-line, tr.an-tr, mark.qr-hit, .qr-tip, [data-an-split]';
let lines = null, reason = null, loading = null;
let cur = { q: null, shown: false };
let raf = 0;

function load() {
    return loading ||= Promise.all([import('../quiz/note-lines.js'), import('../quiz/page/quiz-reasoning.js')]).then(([a, b]) => {
        const font = document.createElement('link');            // phông viết tay, chỉ tải khi có ghi chú đầu tiên
        font.rel = 'stylesheet';
        font.href = 'https://fonts.googleapis.com/css2?family=Patrick+Hand&display=swap';
        document.head.append(font);
        lines = a; reason = b;
        lines.setupNoteLines({ root });
        reason.setReasonHost({
            sec: root, card: root, regions,
            option: (_, k) => document.querySelector(`#options-area [data-card="${k}"] > .rm-option`),
            scan: () => [document.getElementById('question-text')],
            openCase() { document.querySelector('#case-box.is-folded .rm-case-head [data-case-fold]')?.click(); },
            drawNotes() {},                                     // run() vẽ một lượt cho mọi ghi chú
        });
        const relay = () => lines.relayNoteLines(0);
        let w0 = 0;
        new ResizeObserver(([en]) => { const w = Math.round(en.contentRect.width); if (w !== w0) { w0 = w; lines.relayNoteLines(); } }).observe(root());
        root().addEventListener('animationend', (e) => { if (e.target.querySelector?.('.an-band')) relay(); });
        document.fonts?.addEventListener?.('loadingdone', relay);
    }).catch(() => { loading = null; });
}

// Vùng đề theo quy ước cues[].in: 'case' | 'q' | 'A'…'H' (phòng không xáo phương án). Ô đang có người gõ thì chừa ra.
function regions() {
    const out = [['case', document.querySelector('#case-box:not(.hidden) .rm-case-body')], ['q', document.getElementById('question-text')]];
    document.querySelectorAll('#options-area [data-card]').forEach(c => out.push([String.fromCharCode(65 + +c.dataset.card), c.querySelector('.rm-otext > .rm-md')]));
    return out.filter(([, el]) => el && !el.classList.contains('is-editing'));
}

function strip(box) {
    lines?.clearNoteLines(box);
    box.querySelectorAll('.qr-tip, mark.qr-hit').forEach(m => m.replaceWith(...m.childNodes));
    box.removeAttribute?.('data-annot');
    box.normalize();
}

const textPos = (box, node, off) => { const r = document.createRange(); r.selectNodeContents(box); r.setEnd(node, off); return r.toString().length; };
function pointAt(box, pos) {
    const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let n = null, last = null;
    while ((n = w.nextNode())) { if (pos <= n.nodeValue.length) return [n, pos]; pos -= n.nodeValue.length; last = n; }
    return last ? [last, last.nodeValue.length] : [box, 0];
}
/** Gỡ mọi thứ vẽ thêm khỏi một ô (kể cả ô nằm ngoài trang). Giữ vùng chọn; đưa `range` vào thì trả về vùng tương đương. */
export function undecorate(box, range = null) {
    if (!box?.querySelector(DRAWN)) { box?.removeAttribute?.('data-annot'); return range; }
    const sel = box.isConnected ? window.getSelection() : null;
    const save = (r) => r && box.contains(r.startContainer) && box.contains(r.endContainer)
        ? [textPos(box, r.startContainer, r.startOffset), textPos(box, r.endContainer, r.endOffset)] : null;
    const back = (p) => { const r = document.createRange(); r.setStart(...pointAt(box, p[0])); r.setEnd(...pointAt(box, p[1])); return r; };
    const a = save(sel?.rangeCount ? sel.getRangeAt(0) : null), b = save(range);
    strip(box);
    if (a) { sel.removeAllRanges(); sel.addRange(back(a)); }
    return b ? back(b) : range;
}

/** Hẹn vẽ lại ở khung hình kế (gọi bao nhiêu lần cũng chỉ vẽ một). Truyền q/shown khi sang câu hoặc vừa lộ đáp án. */
export function decorate(q, shown) {
    if (q) cur = { q, shown };
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; run(); });
}

function run() {
    const r = root();
    if (!cur.q || !r?.offsetWidth) return;
    const area0 = document.getElementById('reason-area');
    const rs = cur.shown && (!isBare() || area0?.classList.contains('is-open')) ? readReasoning(cur.q) : null;      // Cực hạn: thẻ còn gập thì đề để trắng
    const boxes = new Set();
    r.querySelectorAll('span[data-note]:not(.qr-tip)').forEach(s => { const b = boxOf(s); if (b && !b.classList.contains('is-editing')) boxes.add(b); });
    if (!lines && !rs && !boxes.size) return;
    if (!lines) return void load().then(() => lines && decorate());
    const area = rs && area0;
    const inline = !document.body.classList.contains('rm-notes-off');
    // Không có gì đổi từ lần vẽ trước (mỗi snapshot của phòng đều gọi tới đây) thì thôi
    const sig = JSON.stringify([cur.q.question, !!rs, reasonPrefs.marks(), inline, [...boxes].map(b => [...b.querySelectorAll('span[data-note]:not(.qr-tip)')].map(s => s.dataset.note))]);
    const drawn = [...r.querySelectorAll('[data-annot]')];
    const whole = drawn.length === (r.__n || 0) && drawn.every(b => b.querySelector('[data-an], mark.qr-hit')) && [...boxes].every(b => b.hasAttribute('data-annot'));
    if (r.__sig === sig && whole && (!area || area.__on)) return;
    drawn.forEach(strip);
    r.querySelectorAll('mark.qr-hit').forEach(m => strip(boxOf(m)));
    if (area) { area.__on = true; reason.revealReasoning(cur.q); }
    r.querySelectorAll('mark.qr-hit').forEach(m => boxes.add(boxOf(m)));
    boxes.forEach(b => b.setAttribute('data-annot', ''));
    document.body.classList.toggle('qz-notes-inline', inline);
    lines.renderNoteLines(r);
    r.__sig = sig; r.__n = boxes.size;
}

/** Bấm hàng ghi chú viết tay -> cụm từ của nó (gợi ý dữ kiện của máy thì không sửa ở đây). */
export const phraseOfRow = (row) => { const s = row?._last; return s && !s.classList.contains('qr-tip') ? s : null; };
