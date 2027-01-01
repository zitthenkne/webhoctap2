// File: features/quiz/note-lines.js
// Ghi chú viết tay + mũi tên cong dưới cụm từ — DÙNG CHUNG: trang làm bài (page/quiz-annotations.js) + phòng đánh đề (study-room/room-deco.js).
// Vùng có ghi chú mang [data-annot]; cụm từ là span[data-note]. Kiểu dáng: note-lines.css.
import { mountNoteRow } from './page/quiz-note-md.js';

// Trang gọi tự khai: khung chứa mọi vùng · kho ghi chú cá nhân (id -> màu, nhóm) · việc cần làm trước khi vẽ
const host = { root: () => null, items: () => new Map(), before() {} };
export const setupNoteLines = (o) => Object.assign(host, o);

// Nhãn chèn nhanh + biểu thức nhận ra nhãn ở đầu dòng (để lọc theo nhãn ở sổ ghi chú)
export const NOTE_TAGS = [
    { label: 'Quan trọng', snip: '⭐ ', icon: 'fa-star', re: /^⭐/ },
    { label: 'Nhớ', snip: 'Nhớ: ', icon: 'fa-lightbulb', re: /^nhớ\s*:/ },
    { label: 'Dễ nhầm', snip: 'Dễ nhầm với: ', icon: 'fa-triangle-exclamation', re: /^dễ nhầm(?: với)?\s*:/ },
    { label: 'Hỏi lại', snip: 'Hỏi lại: ', icon: 'fa-circle-question', re: /^hỏi lại\s*:/ },
    { label: 'Nguồn', snip: 'Nguồn: ', icon: 'fa-book-bookmark', re: /^nguồn\s*:/ },
    { label: 'Cơ chế', snip: 'Cơ chế: ', icon: 'fa-brain', re: /^cơ chế\s*:/ },
    { label: 'Chẩn đoán', snip: 'Chẩn đoán: ', icon: 'fa-magnifying-glass', re: /^chẩn đoán\s*:/ },
    { label: 'Điều trị', snip: 'Điều trị: ', icon: 'fa-notes-medical', re: /^điều trị\s*:/ },
    { label: 'Việc cần làm', snip: '☐ ', icon: 'fa-list-check', re: /^☐/ }
];
// Nhãn có trong một ghi chú (mỗi nhãn tính một lần, không phân biệt hoa thường / dấu đầu dòng)
export function noteTagsOf(text) {
    const found = new Set();
    String(text || '').normalize('NFC').split('\n').forEach((raw) => {
        const line = raw.trim().replace(/^[-•*]\s*/, '').toLowerCase();
        NOTE_TAGS.forEach(t => { if (t.re.test(line)) found.add(t.label); });
    });
    return found;
}

export const noteColor = (value) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : '';
export function setNoteColors(el, colors = {}) {
    [['color', '--nt'], ['inkColor', '--nt-ink']].forEach(([key, prop]) => {
        const value = noteColor(colors[key]);
        if (value) el.style.setProperty(prop, value); else el.style.removeProperty(prop);
    });
}

// ---- Ghi chú hiện NGAY DƯỚI DÒNG có cụm từ (bản 5, 2026-10-23) ----
// Người dùng: hàng riêng nhưng phải ở đúng chỗ bôi đen, không gom một đống cuối khối. Mỗi ghi chú = một hàng .an-line chèn vào
// đúng CHỖ DÒNG ĐÓ VỐN XUỐNG DÒNG (ký tự đầu của dòng kế) -> dòng chứa cụm từ giữ nguyên, câu chữ không bị cắt giữa dòng; mũi nhọn
// mỗi chỗ xuống dòng là một dải .an-band, layoutBand xếp ghi chú dưới đúng cụm theo bề ngang thật — kiểu chú thích viết tay.
// Hàng là inline-flex rộng (100% - thụt) (ăn trọn một dòng; KHÔNG nhận vạch text-decoration của thẻ cha) và
// KHÔNG chứa chữ thật: số + lời ghi chú vẽ bằng ::before/::after content: attr() -> offset ghi chú, Range.toString, đọc to,
// quét dữ kiện, sao chép chữ đều không thấy nó. Bố cục đổi (cỡ khung, phông, dấu quét dữ kiện) thì vẽ lại.
// Ghi chú tĩnh của phòng đánh đề (<span data-note> trong nội dung đề) cũng có hàng, chỉ để đọc.
// Nhãn đầu dòng (CHUNG hệ nhãn ghi chú cá nhân: "⭐ ", "Dễ nhầm với: ", "Hỏi lại: "…) -> màu + ký hiệu trong bong bóng.
// Không nhãn thì màu theo nền (--nt). Nhãn đầu tiên theo thứ tự NOTE_TAGS thắng.
const TAG_LOOK = { 'Quan trọng': ['star', '★'], 'Dễ nhầm': ['trap', '≠'], 'Hỏi lại': ['ask', '?'] };   // "!" trong Quicksand đọc thành "1"
export const tagLook = (note) => { const t = [...noteTagsOf(note)].find(x => TAG_LOOK[x]); return t ? TAG_LOOK[t] : null; };
const isInline = (el) => /^inline/.test(getComputedStyle(el).display) || el.tagName === 'BR';
// Khối chứa (đoạn / mục danh sách / ô bảng…) gần nhất của một nút, không vượt khỏi vùng
function blockOf(node, scope) {
    let el = node.nodeType === 3 ? node.parentElement : node;
    while (el && el !== scope && isInline(el)) el = el.parentElement;
    return el || scope;
}
// Chỗ chèn hàng cho cụm kết thúc ở `frag`: ký tự có nghĩa ĐẦU TIÊN nằm ở dòng dưới dòng chứa đuôi cụm (cùng khối);
// cụm ở cuối khối -> chèn cuối khối; vùng đang ẩn (không đo được) -> cuối khối.
function lineEndAfter(frag, scope) {
    const block = blockOf(frag, scope);
    const rs = frag.getClientRects();
    if (!rs.length) return { append: block };
    const line = rs[rs.length - 1];
    // Duyệt cả THẺ lẫn chữ sau cụm: ngắt dòng cứng <br> / thẻ khối (khoảng cách đoạn .quiz-md-gap, bảng, danh sách…) cũng là chỗ dòng kết thúc
    // — bỏ qua chúng thì dải ghi chú bị đẩy xuống sau cả khoảng trống giữa hai đoạn.
    const w = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    w.currentNode = frag;
    const r = document.createRange();
    let n;
    while ((n = w.nextNode())) {
        if (frag.contains(n)) continue;
        if (!block.contains(n)) break;
        if (n.nodeType === 1) {
            // hàng ghi chú của cụm trước CÙNG dòng đã nằm ở đây -> đứng ngay sau (các hàng liền nhau = một dải, giữ thứ tự)
            if (n.classList.contains('an-line')) {
                let lastRow = n;
                while (lastRow.nextSibling && lastRow.nextSibling.nodeType === 1 && lastRow.nextSibling.classList.contains('an-line')) lastRow = lastRow.nextSibling;
                return { after: lastRow };
            }
            if (n.tagName === 'BR') {
                let tail = n;
                while (tail.nextSibling?.nodeType === 1 && tail.nextSibling.classList.contains('an-line')) tail = tail.nextSibling;
                return { after: tail };
            }
            if (!isInline(n)) return { before: n };
            continue;
        }
        if (!n.nodeValue) continue;
        r.selectNodeContents(n);
        const all = r.getClientRects();
        if (all.length && all[all.length - 1].top < line.bottom - 2) continue;   // cả nút còn trên dòng này
        const v = n.nodeValue;
        for (let i = 0; i < v.length; i++) {
            if (/\s/.test(v[i])) continue;
            r.setStart(n, i); r.setEnd(n, i + 1);
            const c = r.getClientRects()[0];
            if (c && c.top >= line.bottom - 2) return { node: n, offset: i };
        }
    }
    return { append: block };
}
function liftSplit(text, offset, block) {
    let node = offset > 0 ? text.splitText(offset) : text, el = node.parentNode;
    while (el && el !== block) {
        // chỗ xuống dòng ngay ĐẦU thẻ -> đứng trước cả thẻ, khỏi tách
        let prev = node.previousSibling;
        while (prev && prev.nodeType === 3 && !prev.nodeValue) prev = prev.previousSibling;
        if (!prev) { node = el; el = el.parentNode; continue; }
        const right = el.cloneNode(false);
        right.setAttribute('data-an-split', '');
        right.removeAttribute('id');
        for (let cur = node; cur;) { const nx = cur.nextSibling; right.appendChild(cur); cur = nx; }
        el.after(right);
        node = right; el = right.parentNode;
    }
    return node;
}
function unsplit(row) {
    let a = row.previousSibling, b = row.nextSibling;
    const parent = row.parentNode;
    row.remove();
    while (a && b && a.nodeType === 1 && b.nodeType === 1 && b.hasAttribute('data-an-split') && a.tagName === b.tagName) {
        const aLast = a.lastChild, bFirst = b.firstChild;
        while (b.firstChild) a.appendChild(b.firstChild);
        b.remove();
        a = aLast; b = bFirst;
    }
    if (b && b.nodeType === 1 && b.hasAttribute('data-an-split') && !a) b.removeAttribute('data-an-split');   // nửa trước đã rỗng bị bỏ
    if (parent) try { parent.normalize(); } catch (e) {}
}
let _scopeRO = null;
const _scopeH = new WeakMap();
export function clearNoteLines(root) {
    root.querySelectorAll('tr.an-tr').forEach(tr => tr.remove());
    root.querySelectorAll('.an-band').forEach(unsplit);
    root.querySelectorAll('.an-line').forEach(unsplit);   // phòng hờ hàng lẻ ngoài dải
}
// ---- Ghi chú trong BẢNG (2026-11-03) ----
// Người dùng: hai cột cùng một hàng bảng mỗi cột một ghi chú -> hai dải nằm riêng trong từng ô, ô hẹp mà ghi chú dài thì tràn
// sang ô bên cạnh và đè lên nhau (ô đầu còn dính mép trái nên đè lên trên). Cách xử lý: cụm nằm ở DÒNG CUỐI của ô, mà ô đó là ô
// "cao nhất" hàng (ô khác không còn dòng nào thấp hơn) -> ghi chú vào MỘT dải chung ngay dưới hàng (<tr class="an-tr"><td colspan>).
// Ghi chú của mọi ô cùng hàng xếp chung một làn theo bề ngang cả bảng như các cụm cùng một dòng chữ -> không còn đè nhau.
// Cụm ở giữa ô (hoặc ô ngắn hơn ô bên cạnh) vẫn để dải trong ô: nằm sát cụm, dùng khoảng trống sẵn có của ô.
const isCell = (el) => !!el && (el.tagName === 'TD' || el.tagName === 'TH');
function contentBottom(cell) {
    const r = document.createRange();
    r.selectNodeContents(cell);
    const rs = [...r.getClientRects()].filter(x => x.height > 0);
    return rs.length ? Math.max(...rs.map(x => x.bottom)) : -Infinity;
}
function cellEndsRow(cell) {
    const tr = cell.parentElement;
    if (!tr || tr.tagName !== 'TR' || tr.classList.contains('an-tr')) return false;
    const mine = contentBottom(cell);
    return [...tr.cells].every(c => c === cell || contentBottom(c) <= mine + 4);
}
function rowNoteSlot(cell) {
    const tr = cell.parentElement;
    const next = tr.nextElementSibling;
    if (next && next.classList.contains('an-tr')) return next.firstElementChild;
    const ntr = document.createElement('tr');
    ntr.className = 'an-tr';
    const td = document.createElement('td');
    td.className = 'an-td';
    td.colSpan = [...tr.cells].reduce((s, c) => s + (c.colSpan || 1), 0);
    ntr.appendChild(td);
    tr.after(ntr);
    return td;
}
// Ghi chú nhóm: khóa vẽ = nhóm (một hàng cho mọi cụm cùng nhóm trong một vùng), ghi chú lẻ = id, ghi chú tĩnh = chính phần tử
const noteKeyOf = (sp) => (sp.getAttribute('data-annot-grp') ? 'g:' + sp.getAttribute('data-annot-grp') : (sp.getAttribute('data-annot-id') || sp));
export function renderNoteLines(root) {
    if (!root) return;
    clearNoteLines(root);
    root.querySelectorAll('[data-gmk]').forEach(x => x.removeAttribute('data-gmk'));
    const colors = host.items();
    root.querySelectorAll('.annot-note[data-annot-id]').forEach(sp => {
        const it = colors.get(sp.getAttribute('data-annot-id'));
        setNoteColors(sp, it);
        if (it && it.grp) sp.setAttribute('data-annot-grp', it.grp); else if (it) sp.removeAttribute('data-annot-grp');
    });
    host.before(root);
    if (!document.body.classList.contains('qz-notes-inline')) {
        // tắt hàng ghi chú: không chèn gì, chỉ đánh số bong bóng sau cụm (rê chuột / chạm để xem)
        let m = 0;
        const seen = new Map();
        root.querySelectorAll('[data-annot] span[data-note]').forEach(sp => {
            const k = noteKeyOf(sp);
            if (!seen.has(k)) { const look = tagLook(sp.getAttribute('data-note') || ''); seen.set(k, [(look ? look[1] : '') + (++m), look]); }
            const [mark, look] = seen.get(k);
            sp.setAttribute('data-an', mark);
            if (look) sp.dataset.tag = look[0]; else delete sp.dataset.tag;
        });
        return;
    }
    // Chữ trong vùng xuống dòng khác đi mà bề ngang khung không đổi (nhãn "Bạn chọn" chen vào ô đáp án, ảnh tải xong, dấu quét
    // dữ kiện) -> theo dõi CHIỀU CAO từng vùng có ghi chú, đổi thì vẽ lại hàng (lần vẽ lại cho ra cùng chiều cao nên không lặp)
    if (window.ResizeObserver) {
        _scopeRO = _scopeRO || new ResizeObserver(ens => {
            if (ens.some(en => { const h = Math.round(en.contentRect.height), o = _scopeH.get(en.target); _scopeH.set(en.target, h); return o !== undefined && o !== h; })) relayNoteLines();
        });
        _scopeRO.disconnect();
        root.querySelectorAll('[data-annot]').forEach(sc => { if (sc.querySelector('span[data-note]')) _scopeRO.observe(sc); });
    }
    let n = 0;   // số liên tục cả câu (bong bóng khi TẮT hàng); khi hiện hàng chỉ dùng số nhỏ cho các cụm CHUNG một dòng
    root.querySelectorAll('[data-mk]').forEach(x => x.removeAttribute('data-mk'));
    root.querySelectorAll('[data-annot]').forEach(scope => {
        const keys = [];   // nhóm / id (hoặc chính phần tử với ghi chú tĩnh), theo thứ tự tài liệu
        scope.querySelectorAll('span[data-note]').forEach(sp => { const k = noteKeyOf(sp); if (!keys.includes(k)) keys.push(k); });
        // lấy mảnh NGAY LÚC xử lý: chèn hàng trước đó có thể đã tách một thẻ thành hai nửa
        const fragsOf = (k) => (typeof k !== 'string' ? [k]
            : [...scope.querySelectorAll(k.startsWith('g:') ? `span[data-annot-grp="${k.slice(2)}"]` : `span[data-annot-id="${k}"]`)]);
        const placed = [];
        keys.forEach(k => {
            n++;
            const frags = fragsOf(k);
            if (!frags.length) return;
            // nhóm: hàng neo ở cụm CUỐI (theo thứ tự đọc); các cụm còn lại nối thêm đường / mang dấu ✱ (drawNoteLinks)
            const last = frags[frags.length - 1];
            const id = typeof k === 'string' ? last.getAttribute('data-annot-id') : null;
            const note = last.getAttribute('data-note') || '';
            const look = tagLook(note);
            const mark = (look ? look[1] : '') + n;
            frags.forEach(f => { f.setAttribute('data-an', mark); if (look) f.dataset.tag = look[0]; else delete f.dataset.tag; });
            const row = document.createElement('span');
            row.className = 'an-line';
            setNoteColors(row, colors.get(id));
            row.setAttribute('data-txt', note);   // nội dung gốc (bản sao DOM dựng lại từ đây — hydrateNoteRows)
            mountNoteRow(row, note);   // markdown + mũi tên, vẽ trong shadow DOM (không thành chữ của đề)
            row.setAttribute('role', 'note');
            const quoteParts = [];
            frags.forEach(f => { const fk = f.getAttribute('data-annot-id') || f; const q = quoteParts.find(p => p.k === fk); if (q) q.t += f.textContent; else quoteParts.push({ k: fk, t: f.textContent }); });
            row.setAttribute('aria-label', 'Ghi chú cho “' + quoteParts.map(p => p.t.trim()).join(' … ') + '”: ' + note);
            const tag = look ? look[0] : last.dataset.qk;   // data-qk: gợi ý dữ kiện của "Quét dữ kiện" (quiz-reasoning.js markCues)
            if (tag) row.dataset.tag = tag;
            if (id) { row.dataset.id = id; row.tabIndex = 0; row.title = 'Bấm để xem / sửa ghi chú'; }
            else row.classList.add('is-static');
            if (typeof k === 'string' && k.startsWith('g:')) {
                row.dataset.grp = k.slice(2);
                const lastOf = new Map();
                frags.forEach(f => lastOf.set(f.getAttribute('data-annot-id'), f));
                lastOf.delete(id);
                row._srcs = [...lastOf.values()];
            }
            const at = lineEndAfter(last, scope);
            if (at.node) { const tail = liftSplit(at.node, at.offset, blockOf(at.node, scope)); tail.parentNode.insertBefore(row, tail); }
            else if (at.before) at.before.before(row);
            else if (at.after) at.after.after(row);
            else if (isCell(at.append) && scope.contains(at.append.parentElement) && cellEndsRow(at.append)) rowNoteSlot(at.append).appendChild(row);
            else at.append.appendChild(row);
            placed.push({ row, last });
        });
        // Gom các hàng đứng LIỀN nhau (chung một chỗ xuống dòng = cụm chung một dòng chữ) thành một DẢI .an-band
        const runs = [];
        placed.forEach(pl => {
            let prev = pl.row.previousSibling;
            while (prev && prev.nodeType === 3 && !prev.nodeValue.trim()) prev = prev.previousSibling;
            const run = runs[runs.length - 1];
            if (run && prev === run[run.length - 1].row) run.push(pl); else runs.push([pl]);
        });
        runs.forEach(run => {
            const band = makeBand();
            run[0].row.before(band);
            run.forEach(({ row, last }) => { row._last = last; row._dir = 'below'; band.appendChild(row); });
        });
    });
    // Lượt 1: xếp mọi dải; ghi chú không vừa ngay dưới cụm (làn đầu) -> thử khoảng trống NGAY TRÊN dòng của nó.
    // Lượt 2: xếp lại các dải bị đổi; ai không lên được thì mới xếp tầng (lúc đó có số ¹ ²).
    const fails = [];
    root.querySelectorAll('.an-band').forEach(b => fails.push(...layoutBand(b, true)));
    const dirty = new Set();
    fails.forEach(it => {
        // dải chung dưới hàng bảng: chèn lên trên cụm sẽ đẩy chữ một cột xuống, lệch hàng với cột bên cạnh -> xếp tầng ngay trong dải
        const g = it.band.closest('.an-td') ? null : gutterAbove(it);
        if (g) { g.appendChild(it.row); it.row._dir = 'above'; dirty.add(g); }
        else it.row._force = true;
        dirty.add(it.band);
    });
    dirty.forEach(b => { if (!b.querySelector('.an-line')) unsplit(b); else layoutBand(b, false); });
    // Các dải phía trên có thể đổi chiều cao: đo đường nối sau khi toàn bộ bố cục đã ổn định.
    root.querySelectorAll('.an-band').forEach(drawNoteLinks);
}
const makeBand = () => { const b = document.createElement('span'); b.className = 'an-band'; return b; };
// Ký tự đầu của DÒNG chữ chứa rect (dòng có đuôi cụm) trong khối
function lineStartOf(rect, block) {
    const mid = (rect.top + rect.bottom) / 2;
    const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const r = document.createRange();
    let n;
    while ((n = w.nextNode())) {
        if (!n.nodeValue.trim()) continue;
        r.selectNodeContents(n);
        const rs = r.getClientRects();
        if (!rs.length || rs[rs.length - 1].bottom < mid) continue;   // cả nút ở các dòng phía trên
        for (let i = 0; i < n.nodeValue.length; i++) {
            if (/\s/.test(n.nodeValue[i])) continue;
            r.setStart(n, i); r.setEnd(n, i + 1);
            const c = r.getClientRects()[0];
            if (c && c.bottom >= mid) return c.top <= mid ? { node: n, offset: i } : null;
        }
    }
    return null;
}
// Khoảng trống ngay TRÊN dòng có cụm = dải ở chỗ dòng đó bắt đầu (dùng chung với dải "dưới" của dòng phía trên nếu có).
// Dòng phía trên đã có ghi chú chiếm đúng khoảng ngang đó -> thôi (mũi tên lên / xuống chen nhau sẽ rối).
function gutterAbove(it) {
    if (!it.rect || !it.last) return null;
    const rects = it.last.getClientRects();
    if (!rects.length) return null;
    it.rect = rects[rects.length - 1]; // dải khác vừa đổi chiều cao có thể đã đẩy dòng nguồn xuống
    const scope = it.last.closest('[data-annot]');
    if (!scope) return null;
    const block = blockOf(it.last, scope);
    const st = lineStartOf(it.rect, block);
    if (!st) return null;
    const head = liftSplit(st.node, st.offset, block);
    const prevOf = (x) => { let q = x.previousSibling; while (q && q.nodeType === 3 && !q.nodeValue.trim()) q = q.previousSibling; return q; };
    let prev = prevOf(head), at = head;
    // Dòng ĐẦU của một mục danh sách (<li> hoặc div.quiz-li = [dấu • | .quiz-li-body] của parseMarkdown): chèn khối vào đầu
    // phần thân đẩy chữ tách khỏi dấu • -> đặt dải NGAY TRƯỚC cả mục (giữa hai mục)
    const item = !prev && block.closest('.quiz-li, li');
    if (item && scope.contains(item) && item !== scope) { at = item; prev = prevOf(item); }
    if (prev && prev.nodeType === 1 && prev.classList.contains('an-band')) {
        const rows = [...prev.querySelectorAll('.an-line:not(.is-side)')];
        const used = rows.reduce((sum, r) => sum + noteMinWidth(r._nat || r.offsetWidth, prev.clientWidth) + BAND_GAP, 0);
        return used + noteMinWidth(it.nat, prev.clientWidth) <= prev.clientWidth ? prev : null;
    }
    const g = makeBand();
    at.before(g);
    return g;
}
// Xếp ngang trước, tận dụng cả hai phía của điểm neo; hết chỗ mới thử dải trên rồi thêm tầng.
const BAND_GAP = 16;
const NOTE_LAYOUT_RULES = { shortLead: 24, breathingRoom: 40 };
const noteMinWidth = (nat, width) => Math.min(width, nat, Math.max(88, nat / 2 + 8));
// So sánh lần lượt, không cộng điểm khiến ưu tiên thấp lấn ưu tiên cao:
// 1. Không tràn / chồng, giữ bề rộng chữ tối đa (ràng buộc khi chia làn và chọn khoảng đặt).
// 2. Đường nối gần cụm: tránh phần kéo ngang vượt 24px ngoài vùng highlight.
// 3. Chừa 40px giữa các ghi chú nếu còn chỗ, thay vì dồn sát mức tối thiểu 16px.
// 4. Cùng đạt các điều kiện trên: ưu tiên đọc sang phải.
// 5. Cuối cùng mới chọn đường nối ngắn nhất trong các phương án tương đương.
function noteLanePriority(placed) {
    const excess = placed.map(p => Math.max(0, p.distance - NOTE_LAYOUT_RULES.shortLead));
    const ordered = [...placed].sort((a, b) => a.left - b.left);
    const crowded = ordered.slice(1).reduce((sum, p, i) => sum + Math.max(0,
        NOTE_LAYOUT_RULES.breathingRoom - (p.left - ordered[i].left - ordered[i].it.width)), 0);
    return [Math.max(0, ...excess), excess.reduce((sum, v) => sum + v, 0), crowded,
        placed.filter(p => p.trailing).length, placed.reduce((sum, p) => sum + p.distance, 0)];
}
function compareNotePriority(a, b) {
    for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > .01) return a[i] - b[i];
    return 0;
}
function packNoteLane(items, width) {
    if (!items.length) return;
    const total = items.reduce((sum, it) => sum + it.nat, 0);
    const minimum = items.reduce((sum, it) => sum + noteMinWidth(it.nat, width), 0);
    const available = Math.max(0, width - BAND_GAP * (items.length - 1));
    const shrink = total > minimum ? Math.min(1, Math.max(0, (total - available) / (total - minimum))) : 0;
    items.forEach(it => {
        it.width = Math.floor(it.nat - shrink * (it.nat - noteMinWidth(it.nat, width)));
    });
    // Thử cả hai chiều xếp, và cả hai mép nối của từng ghi chú. Ghi chú sau có thể nhường chỗ cho ghi chú trước.
    const sweep = (reverse, seed) => {
        const order = reverse ? [...items].reverse() : items;
        let edge = reverse ? width : 0;
        let remaining = items.reduce((sum, it) => sum + it.width, 0) + BAND_GAP * (items.length - 1);
        const placed = [];
        for (const it of order) {
            remaining -= it.width;
            const lo = reverse ? remaining : edge, hi = reverse ? edge - it.width : width - remaining - it.width;
            const choices = [false, true].flatMap(trailing => {
                const lead = it.lead || 26;
                const offset = trailing ? it.width - lead + 16 : lead - 16;
                const positions = [it.x - offset, (it.x0 ?? it.x) - offset, (it.x1 ?? it.x) - offset];
                const neighbor = placed[placed.length - 1];
                if (neighbor) positions.push(reverse ? neighbor.left - NOTE_LAYOUT_RULES.breathingRoom - it.width
                    : neighbor.left + neighbor.it.width + NOTE_LAYOUT_RULES.breathingRoom);
                return positions.map(position => {
                    const left = Math.max(lo, Math.min(hi, position)), turn = left + offset;
                    const distance = Math.max((it.x0 ?? it.x) - turn, 0, turn - (it.x1 ?? it.x));
                    const candidate = { it, left, trailing, distance };
                    return { ...candidate, priority: noteLanePriority([...placed, candidate]) };
                });
            });
            const best = placed.length ? choices.reduce((a, b) => compareNotePriority(b.priority, a.priority) < 0 ? b : a) : choices[seed];
            placed.push(best);
            edge = reverse ? best.left - BAND_GAP : best.left + it.width + BAND_GAP;
            remaining -= BAND_GAP;
        }
        return { placed, priority: noteLanePriority(placed) };
    };
    // Giữ cả điểm neo đầu / giữa / cuối cho ghi chú đầu tiên, để nó có thể dịch nhường chỗ cho hàng xóm.
    let best = null;
    for (const reverse of [false, true]) for (let seed = 0; seed < 6; seed++) {
        const candidate = sweep(reverse, seed);
        if (!best || compareNotePriority(candidate.priority, best.priority) < 0) best = candidate;
    }
    best.placed.forEach(({ it, left, trailing, distance }) => Object.assign(it, { left, trailing, leaderDistance: distance }));
}
// Bề rộng thật của ghi chú khi đặt trong khung `limit`: chữ (trong shadow DOM) đã cân dòng / xuống dòng theo ý người viết,
// đo mép phải xa nhất của CHỮ (không lấy khung khối của từng dòng markdown — khung đó luôn rộng bằng hàng).
// Balance chỉ đổi chỗ ngắt, không thu khung -> thu theo dòng THẬT để phần trống bên phải được dùng khi định vị lại.
function measureBalancedNoteWidth(row, limit) {
    const tx = row.shadowRoot && row.shadowRoot.querySelector('.tx');
    if (!tx) return limit;
    row.style.width = limit + 'px';
    const left = row.getBoundingClientRect().left, pr = parseFloat(getComputedStyle(row).paddingRight) || 0;
    const r = document.createRange(), w = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
    let right = 0, n;
    while ((n = w.nextNode())) {
        if (!n.nodeValue.trim()) continue;
        r.selectNodeContents(n);
        for (const c of r.getClientRects()) if (c.width > 0 && c.height > 0) right = Math.max(right, c.right);
    }
    return right ? Math.min(limit, Math.ceil(right - left + pr) + 2) : limit;
}
// Ghi chú dài quá số dòng tối đa của hàng (--an-lines) -> mờ đuôi; bấm hàng để đọc đủ
function markClipped(row) {
    const tx = row.shadowRoot && row.shadowRoot.querySelector('.tx');
    row.classList.toggle('is-clip', !!tx && tx.scrollHeight > tx.clientHeight + 1);
}
function layoutBand(band, allowFail) {
    const W = band.clientWidth;
    if (!W) return [];
    band.classList.add('is-laid');
    const br = band.getBoundingClientRect(), bl = br.left;
    const items = [...band.querySelectorAll('.an-line')].map(row => {
        row.classList.remove('is-side', 'is-above', 'is-trailing');
        row.removeAttribute('data-mk');
        if (row._last) row._last.removeAttribute('data-mk');
        row.style.left = row.style.top = '';
        row.style.width = 'max-content';
        const singleLineNat = Math.ceil(row.getBoundingClientRect().width) + 2;
        const singleLine = row.offsetHeight <= parseFloat(getComputedStyle(row).lineHeight) + 1;
        const nat = singleLineNat > W ? measureBalancedNoteWidth(row, W) : singleLineNat;
        row._nat = nat;
        row.style.width = '';
        const lr = row._last ? row._last.getClientRects() : [];
        const rect = lr.length ? lr[lr.length - 1] : null;
        const inset = rect ? Math.min(6, rect.width / 2) : 0;
        return { row, band, last: row._last, rect, nat, singleLineNat, singleLine, lead: parseFloat(getComputedStyle(row).paddingLeft), up: row._dir === 'above',
            x: rect ? (rect.left + rect.right) / 2 - bl : W / 2,
            x0: rect ? rect.left - bl + inset : 0, x1: rect ? rect.right - bl - inset : W };
    });
    const below = items.filter(i => !i.up && i.rect);
    // Khoảng trống cùng dòng ở hai mép: chỉ dùng nếu đủ nguyên một dòng ghi chú.
    const extremes = [below.reduce((a, i) => !a || i.rect.left < a.rect.left ? i : a, null),
        below.reduce((a, i) => !a || i.rect.right > a.rect.right ? i : a, null)];
    [1, 0].forEach(side => {
        const it = extremes[side]; // hai mép cùng phù hợp thì ưu tiên đọc sang phải
        if (!it || it.side) return;
        const scope = it.last.closest('[data-annot]');
        const r = document.createRange();
        r.selectNodeContents(blockOf(it.last, scope));
        const mid = (it.rect.top + it.rect.bottom) / 2;
        const rs = [...r.getClientRects()].filter(c => c.width && c.top <= mid && c.bottom >= mid);
        const edge = side ? Math.max(it.rect.right, ...rs.map(c => c.right)) - bl : Math.min(it.rect.left, ...rs.map(c => c.left)) - bl;
        const distance = side ? edge - (it.rect.right - bl) : it.rect.left - bl - edge;
        const sideWidth = it.singleLineNat - it.lead;
        // Dải chung dưới hàng bảng rộng cả bảng, nhưng khoảng trống "cùng dòng" chỉ là phần còn lại của CHÍNH ô chứa cụm
        let lo = 0, hi = W;
        const cell = it.last.closest('td, th');
        if (cell && !cell.contains(band)) {
            const cr = cell.getBoundingClientRect(), cs = getComputedStyle(cell);
            lo = cr.left + parseFloat(cs.paddingLeft) - bl; hi = cr.right - parseFloat(cs.paddingRight) - bl;
        }
        if (it.singleLine && distance <= 32 && sideWidth + 24 <= (side ? hi - edge : edge - lo)) {
            Object.assign(it, { side: true, width: sideWidth, left: side ? edge + 24 : edge - 24 - sideWidth });
            it.row.classList.add('is-side');
        }
    });
    const lanes = [], fails = [];
    // Giữ thứ tự ngang của cụm từ để các đường nối cùng dải không bắt chéo nhau.
    items.filter(i => !i.side).sort((a, b) => a.x - b.x).forEach(it => {
        const lane = lanes.find(group => group.reduce((sum, x) => sum + noteMinWidth(x.nat, W) + BAND_GAP, 0) + noteMinWidth(it.nat, W) <= W);
        if (lane) lane.push(it);
        else if (lanes.length && allowFail && !it.up && !it.row._force) { it.skip = true; fails.push(it); }
        else lanes.push([it]);
    });
    // Hết cả hai hướng gần cụm trên làn hiện tại: thử khoảng trống TRÊN dòng trước khi buộc nối xa / thêm tầng dưới.
    lanes.forEach(group => {
        packNoteLane(group, W);
        while (allowFail && group.length > 1) {
            const blocked = group.filter(it => !it.up && !it.row._force && it.leaderDistance > NOTE_LAYOUT_RULES.shortLead)
                .sort((a, b) => b.leaderDistance - a.leaderDistance)[0];
            if (!blocked) break;
            blocked.skip = true;
            fails.push(blocked);
            group.splice(group.indexOf(blocked), 1);
            packNoteLane(group, W);
        }
    });
    // Đánh số trước khi đo chiều cao: số cũng chiếm bề ngang, có thể làm lời ghi chú xuống dòng.
    if (lanes.length > 1) lanes.flat().forEach((it, j) => {
        it.row.setAttribute('data-mk', j + 1);
        if (it.last) it.last.setAttribute('data-mk', j + 1);
    });
    let top = lanes.length ? 4 : 0;
    lanes.forEach(group => {
        group.sort((a, b) => a.x - b.x);
        group.forEach(it => {
            it.row.classList.toggle('is-above', it.up);
            it.row.classList.toggle('is-trailing', it.trailing);
            Object.assign(it.row.style, { left: it.left + 'px', width: it.width + 'px', top: top + 'px' });
            markClipped(it.row);
        });
        top += Math.max(...group.map(it => it.row.offsetHeight)) + 8;
    });
    items.filter(i => i.side).forEach(it => Object.assign(it.row.style, {
        left: it.left + 'px', width: it.width + 'px', top: Math.round(it.rect.top - br.top + (it.rect.height - it.row.offsetHeight) / 2) + 'px'
    }));
    band.style.height = top + 'px';
    band.classList.toggle('is-flat', !top);
    return fails;
}
function drawNoteLinks(band) {
    band.querySelector('.an-links')?.remove();
    if (!band.classList.contains('is-laid')) return;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.classList.add('an-links');
    svg.setAttribute('aria-hidden', 'true');
    const br = band.getBoundingClientRect();
    const extras = [];
    band.querySelectorAll('.an-line').forEach(row => {
        const rs = row._last ? [...row._last.getClientRects()] : [];
        if (!rs.length) return;
        const rect = rs[rs.length - 1], rr = row.getBoundingClientRect();
        const up = row._dir === 'above', side = row.classList.contains('is-side'), trailing = row.classList.contains('is-trailing');
        const flow = trailing ? -1 : 1;
        const style = getComputedStyle(row), firstLine = Math.min(parseFloat(style.lineHeight), rr.height);
        const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
        let sx, sy, ex, ey;
        if (side) {
            const right = rr.left >= rect.right;
            sx = right ? rect.right + 3 : rect.left - 3;
            ex = right ? rr.left - 4 : rr.right + 4;
            sy = (rect.top + rect.bottom) / 2; ey = rr.top + firstLine / 2;
        } else {
            ex = trailing ? rr.right - parseFloat(style.paddingRight) + 4 : rr.left + parseFloat(style.paddingLeft) - 4;
            ey = rr.top + firstLine / 2;
            sx = clamp(ex - flow * 12, rect.left + Math.min(6, rect.width / 2), rect.right - Math.min(6, rect.width / 2));
            sy = up ? rect.top - 2 : rect.bottom + 2;
        }
        sx -= br.left; ex -= br.left; sy -= br.top; ey -= br.top;
        const path = document.createElementNS(ns, 'path');
        let curve, angle;
        if (side) {
            const bend = (sx + ex) / 2;
            curve = `M${sx},${sy} C${bend},${sy - 3} ${bend},${ey + 3} ${ex},${ey}`;
            angle = Math.atan2(-3, ex - bend);
            path.dataset.shape = 'side';
        } else {
            // Móc cong ở mép trái hoặc phải gần cụm từ nhất; đầu tên luôn sát chữ trên cùng hàng.
            const turnX = ex - flow * 12, railY = (up ? rr.bottom + 3 : rr.top - 3) - br.top;
            const turnY = ey + (up ? 9 : -9);
            curve = `M${sx},${sy} C${sx},${railY} ${turnX},${railY} ${turnX},${turnY} Q${turnX},${ey} ${ex},${ey}`;
            angle = trailing ? Math.PI : 0;
            path.dataset.shape = Math.abs(sx - turnX) < 14 ? 'hook' : 'curve';
        }
        // Đuôi ở cụm highlight, đầu nhọn kết thúc ngay trước chữ ghi chú.
        const wing = (a) => `${ex - 4 * Math.cos(a)},${ey - 4 * Math.sin(a)}`;
        path.setAttribute('d', `${curve} M${wing(angle - .55)} L${ex},${ey} L${wing(angle + .55)}`);
        path.dataset.pointsTo = 'note';
        // Giữ biến CSS sống để mũi tên đổi cùng chữ khi đổi nền / sáng tối, kể cả màu nhãn và màu tự chọn.
        const paint = (p) => {
            if (row.dataset.tag) p.dataset.tag = row.dataset.tag;
            setNoteColors(p, { color: row.style.getPropertyValue('--nt'), inkColor: row.style.getPropertyValue('--nt-ink') });
            p.style.stroke = 'var(--nt-ink)';
        };
        paint(path);
        svg.appendChild(path);
        // Ghi chú nhóm: cụm khác CÙNG dòng với cụm neo -> thêm một nhánh nhập vào đúng chỗ móc của mũi tên chính;
        // cụm ở dòng khác -> dấu ✱ nhỏ (rê chuột / bấm vào sáng cả nhóm cùng hàng ghi chú)
        (row._srcs || []).forEach(src => {
            const s = [...src.getClientRects()].pop();
            if (!s) return;
            if (side || Math.abs(s.bottom - rect.bottom) > 4) { src.setAttribute('data-gmk', '✱'); return; }
            const bx = clamp((s.left + s.right) / 2, s.left + Math.min(6, s.width / 2), s.right - Math.min(6, s.width / 2)) - br.left;
            const by = (up ? s.top - 2 : s.bottom + 2) - br.top;
            const turnX = ex - flow * 12, railY = (up ? rr.bottom + 3 : rr.top - 3) - br.top, turnY = ey + (up ? 9 : -9);
            const extra = document.createElementNS(ns, 'path');
            extra.setAttribute('d', `M${bx},${by} C${bx},${railY} ${turnX},${railY} ${turnX},${turnY}`);
            extra.dataset.pointsTo = 'note-extra';
            paint(extra);
            extras.push(extra);
        });
    });
    extras.forEach(p => svg.appendChild(p));   // sau mọi mũi tên chính: thứ tự path chính vẫn khớp thứ tự hàng
    band.prepend(svg);
}
// Bố cục đổi (xoay máy, kéo khung, phông Quicksand tải xong, dấu quét dữ kiện chèn vào đề) -> dòng xuống chỗ khác -> vẽ lại hàng
let _relayT = 0;
export function relayNoteLines(delay = 120) {
    clearTimeout(_relayT);
    _relayT = setTimeout(() => {
        const sec = host.root();
        if (sec && sec.querySelector('span[data-note]')) renderNoteLines(sec);
    }, delay);
}
