// room-quiz.js — điều khiển phiên đánh đề chung: nhập đề, bắt đầu, quyền chủ trì
// (chuyển câu / khóa / lộ đáp án / hẹn giờ / lưu / kết thúc) và phím tắt.
import {
    doc, getDoc, setDoc, updateDoc, addDoc, collection, serverTimestamp, deleteField,
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { db } from '../../core/firebase-init.js';
import { showToast, showConfirm } from '../../core/utils.js';
import { requireFeature } from '../../core/features.js';
import { shuffleArray } from '../quiz/quiz-helpers.js';
import { groupQuestionsByCase } from '../quiz/page/quiz-cases.js';
import { fetchAllQuizMeta, readMetaCache, writeMetaCache, readFoldersCache } from '../quiz/library/library-meta.js';
import { getOfflineQuiz, getOfflineIdsSync, autoCacheQuiz } from '../quiz/quiz-offline-store.js';
import {
    room, refs, uid, canControl, hasSession, currentIndex, optsOf, correctIdxOf, refIdxOf,
    noteOf, optNoteOf, chosenOf, questionAt, issueOf, isCoop, isShown, whyOf, dissentOf, talkUntil,
    isEssay, acceptedOf, alsoOkOf, isSplit, acceptedText, answerOf, doneOf, SPLIT_QUESTIONS, SPLIT_PRESENCE, writePresence, isHost, subscribe,
} from './room-state.js';
import { memberWrite } from './room-texts.js';
import { isOnline } from './room-members.js';
import { escapeHtml, showUndo, isMono } from './room-ui.js';
import { answerCurrent, effectiveIndex, setViewIndex, followHost, slowOf, focusChangedAt } from './room-quiz-stage.js';
import { questionStats, computeScores } from './room-scoreboard.js';
import { systemMessage } from './room-chat.js';
import { renderLobby } from './room-lobby.js';
import { ensureXlsx, openMinutes, fold, haptic } from './room-boost.js';
import { reviewIndexes } from './room-game.js';
import { optExpFull, mergeExp } from './room-reason.js';
import { formatOf } from '../quiz/quiz-essay-core.js';

let draft = null;           // bộ đề vừa nạp, chưa phát cho phòng
const TIMER_STEPS = [0, 15, 30, 45, 60, 90];

// ---------- Công bố "đề sắp làm" cho cả phòng (doc phòng: next) ----------
// Thành viên đang chờ thấy ngay tên đề, số câu, phân bố chủ đề / mức độ thay cho dòng chờ trống.
// Firestore không nhận mảng lồng mảng -> mỗi mục là {n, c}.
function summarize(questions, title) {
    const tally = (key) => {
        const m = new Map();
        questions.forEach(q => {
            const v = String(q?.[key] || '').replace(/<[^>]*>/g, '').trim();
            if (v && v.toLowerCase() !== 'chung') m.set(v, (m.get(v) || 0) + 1);
        });
        return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, c]) => ({ n: n.slice(0, 60), c }));
    };
    return {
        title: String(title || 'Đề ôn tập').slice(0, 120), qCount: questions.length,
        topics: tally('topic'), levels: tally('level'),
        cases: questions.filter(q => q?.caseText || q?.case).length,
        withExp: questions.filter(q => q?.explanation || q?.explain).length,
        by: hostName(), at: Date.now(),
    };
}
const publishNext = () => draft?.questions?.length
    && updateDoc(refs.room(), { next: summarize(draft.questions, draft.title) }).catch(() => {});
const clearNext = () => updateDoc(refs.room(), { next: null }).catch(() => {});   // bỏ chọn -> phòng thôi thấy đề cũ

// ---------- Đề dùng gần đây (máy này) — một chạm chọn lại ----------
const RECENT_KEY = 'roomRecentQuizzes';
const readRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') || []; } catch (e) { return []; } };
function rememberQuiz(id, title, n) {
    if (!id) return;
    const list = readRecent().filter(r => r.id !== id);
    list.unshift({ id, title: String(title || '').slice(0, 80), n: n || 0, at: Date.now() });
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6))); } catch (e) {}
    renderRecent();
}
function renderRecent() {
    const box = el('recent-quizzes');
    if (!box) return;
    const list = readRecent();
    const can = room.user && !room.user.isAnonymous && !room.user.isGuest;
    box.classList.toggle('hidden', !list.length || !can);
    box.innerHTML = `<span class="rm-label"><i class="fas fa-clock-rotate-left"></i> Dùng gần đây</span>` + list.map(r =>
        `<button type="button" class="rm-quick" data-quiz="${escapeHtml(r.id)}" title="${escapeHtml(r.title)}">${escapeHtml(r.title.slice(0, 34))}${r.title.length > 34 ? '…' : ''}${r.n ? ` <b>${r.n}</b>` : ''}</button>`).join('');
}

// ---------- Cấu hình nhanh + nhớ cấu hình lần trước ----------
const PRESETS = {
    light: { ic: '🌿', label: 'Ôn nhẹ', sub: 'Cùng làm · thấy ai chọn gì', mode: 'coop', timer: 0, live: true, roam: true, shuffle: false },
    exam: { ic: '⏱️', label: 'Thi thử', sub: 'Cầm trịch · 45s/câu · giấu phiếu · xáo câu', mode: 'lead', timer: 45, live: false, roam: false, shuffle: true },
    deep: { ic: '🧠', label: 'Bàn sâu', sub: 'Cùng làm · giấu phiếu tới khi chốt', mode: 'coop', timer: 0, live: false, roam: true, shuffle: false },
};
const PREFS_KEY = 'roomSetupPrefs';
function readForm() {
    return {
        mode: document.querySelector('input[name="room-mode"]:checked')?.value || 'coop',
        timer: Number(el('setup-timer')?.value) || 0,
        live: !!el('setup-live-stats')?.checked,
        roam: !!el('setup-free-roam')?.checked,
        shuffle: !!el('setup-shuffle')?.checked,
    };
}
function applyForm(c) {
    const r = document.querySelector(`input[name="room-mode"][value="${c.mode}"]`);
    if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
    if (el('setup-timer') && c.mode === 'lead') el('setup-timer').value = String(c.timer ?? 30);
    if (el('setup-live-stats')) el('setup-live-stats').checked = !!c.live;
    if (el('setup-free-roam')) el('setup-free-roam').checked = !!c.roam;
    if (el('setup-shuffle')) el('setup-shuffle').checked = !!c.shuffle;
    paintPresets();
}
function paintPresets() {
    const box = el('setup-presets');
    if (!box) return;
    const f = readForm();
    const same = (p) => p.mode === f.mode && p.live === f.live && p.shuffle === f.shuffle
        && (p.mode === 'coop' || (p.timer === f.timer && p.roam === f.roam));
    box.innerHTML = Object.entries(PRESETS).map(([k, p]) => `<button type="button" class="rm-preset ${same(p) ? 'on' : ''}" data-preset="${k}" title="${p.label}: ${p.sub}">
        <span class="rm-preset-ic">${p.ic}</span><span class="rm-preset-txt"><b>${p.label}</b><span>${p.sub}</span></span></button>`).join('');
}

const hostName = () => room.user?.displayName || room.user?.email?.split('@')[0] || 'Chủ trì';
const el = (id) => document.getElementById(id);

// Đọc file bằng bộ đọc chung của web (core/file-parser.js): nhận cột theo TÊN nên giữ được
// mở rộng · ghi nhớ · chủ đề · mức độ · nguồn · ca lâm sàng · giải thích từng phương án,
// và tự chữa lỗi soạn file như trang chủ.
async function handleQuizFile(file) {
    if (!file) return;
    const seq = ++pickSeq;       // đề thư viện đang tải dở về muộn không được đè file này
    fresh = null;
    el('quizFileName').textContent = file.name;
    el('quizFileInfo').classList.remove('hidden');
    el('quiz-question-count-info').textContent = 'Đang đọc…';
    el('start-quiz-collaboration-btn').disabled = true;
    renderLobby();
    try {
        // xlsx 269KB + bộ đọc file 20KB + tự chữa lỗi 23KB: chỉ tải lúc thật sự mở đề, tải song song
        const [{ parseFile }] = await Promise.all([import('../../core/file-parser.js'), ensureXlsx()]);
        const { questions, report } = await parseFile(file, { keepEssay: true, keepUnanswered: true });
        if (seq !== pickSeq) return;
        if (!questions.length) {
            el('quiz-question-count-info').textContent = 'Không có câu hợp lệ';
            showToast('Không tìm thấy câu hỏi hợp lệ trong file.', 'warning');
            return;
        }
        if (report?.applied) showToast('Đã tự chữa vài lỗi soạn file trước khi mở đề.', 'info', 2600);
        draft = { questions, title: file.name.replace(/\.(xlsx|xls|csv)$/i, ''), fromLibrary: false };
        showDraft(draft.title, questions);
        publishNext();
        renderLobby();
    } catch (err) {
        if (seq !== pickSeq) return;          // lượt chọn cũ — đã chọn đề khác rồi
        console.error(err);
        showToast('Lỗi khi đọc file. Kiểm tra lại định dạng nhé.', 'error');
        el('quizFileInfo').classList.add('hidden');
    }
}

// ---------- Đếm từ câu hỏi THẬT: số câu · ca chùm · tự luận · thiếu đáp án file ----------
const quizInfo = (qs) => ({
    n: qs.length,
    c: new Set(qs.map(q => String(q?.caseId || '').trim()).filter(Boolean)).size,
    e: qs.filter(isEssay).length,
    k: qs.filter(q => !isEssay(q) && refIdxOf(q) === null).length,
});

// ---------- Soát đề trước khi phát: chủ trì thấy ngay chỗ bất thường, khỏi vỡ giữa buổi ----------
function showDraft(title, qs) {
    const { c, e } = quizInfo(qs);
    const noKey = qs.map((q, i) => (!isEssay(q) && refIdxOf(q) === null ? i + 1 : 0)).filter(Boolean);
    const info = el('quiz-question-count-info');
    el('quizFileInfo').classList.remove('hidden');
    el('quizFileName').textContent = title;
    info.textContent = '· ' + [`${qs.length} câu`, e && `${e} tự luận`, c && `${c} ca chùm`,
        noKey.length && `⚠ ${noKey.length} câu chưa có đáp án file`].filter(Boolean).join(' · ');
    info.title = noKey.length ? `Chưa có đáp án file: câu ${noKey.slice(0, 40).join(', ')}${noKey.length > 40 ? '…' : ''}` : '';
    el('start-quiz-collaboration-btn').disabled = !qs.length;
}

// ---------- Thư viện cá nhân ----------
// Danh sách chỉ cần metadata → dùng CHUNG cache + đường REST có `select` của thư viện trang chủ
// (library-meta.js): mở ra là thấy ngay từ cache, làm tươi ở nền, không kéo mảng câu hỏi
// của cả trăm bộ đề. Trước đây: getDocs limit(50) KHÔNG orderBy = 50 đề bất kỳ (kể cả đề
// trong thùng rác), tải nguyên câu hỏi của cả 50.
let lib = null;          // [{id, title, n, at, folder}] đã lọc thùng rác, mới trước
let libAt = 0;           // lần làm tươi gần nhất
let libHits = [];        // các dòng đang hiện (sau khi lọc)
let libSel = 0;          // dòng đang chọn bằng phím ↑/↓
let libFolder = '';      // thư mục đang lọc ('' = tất cả)
let libNeedle = '';
const LIB_MAX = 80;      // vẽ tối đa ngần này dòng — gõ tìm để thu hẹp
const canUseLib = () => room.user && !room.user.isAnonymous && !room.user.isGuest;
const msOf = (t) => t?.toMillis?.() ?? (t?.seconds ? t.seconds * 1000 : Date.parse(t) || 0);

function toRows(list) {
    const folders = new Map((readFoldersCache(uid()) || []).map(f => [f.id, f.name || '']));
    return list.filter(q => q && !q.deleted)
        .map(q => ({ id: q.id, title: q.title || 'Bài test không tên', n: q.questionCount || 0, at: msOf(q.createdAt), folder: folders.get(q.folderId) || '' }))
        .sort((a, b) => b.at - a.at);
}

let libWarm = null;
function refreshLibrary() {
    if (!canUseLib() || (libWarm && Date.now() - libAt < 60000)) return libWarm;
    libAt = Date.now();
    return (libWarm = fetchAllQuizMeta(uid()).then(list => {
        writeMetaCache(uid(), list);      // thư viện trang chủ cũng mở nhanh hơn nhờ lượt này
        lib = toRows(list);
        const n = el('lib-launch-n');
        if (n) n.textContent = `${lib.length} đề · gõ tên hoặc thư mục`;
        paintLibrary();
    }).catch(err => {
        console.error('Lỗi tải thư viện:', err);
        libWarm = null;
        if (!lib && el('lib-rows')) el('lib-rows').innerHTML = '<p class="rm-lib-empty is-bad">Không tải được thư viện — kiểm tra mạng rồi mở lại.</p>';
    }));
}

// Thông tin từng đề, đếm từ câu hỏi thật, lưu gọn ở máy: `questionCount` trong metadata THIẾU
// ở đề soạn tay và KHÔNG được cập nhật khi sửa đề (thêm/xoá câu) → không tin được một mình.
// Đếm lại mỗi khi có trọn bộ câu hỏi trong tay (IndexedDB, rê chuột tải trước, chọn đề).
let infoMap = null;
const readInfo = () => infoMap ||= (() => { try { return JSON.parse(localStorage.getItem('roomQuizInfo_' + uid()) || '{}') || {}; } catch (e) { return {}; } })();
function noteInfo(id, data, fromServer) {
    if (!Array.isArray(data?.questions)) return;
    const map = readInfo();
    const info = quizInfo(data.questions);
    map[id] = { ...info, at: Date.now() };
    const ids = Object.keys(map);
    if (ids.length > 400) ids.sort((a, b) => map[a].at - map[b].at).slice(0, ids.length - 400).forEach(k => delete map[k]);
    try { localStorage.setItem('roomQuizInfo_' + uid(), JSON.stringify(map)); } catch (e) {}
    // Vá luôn số câu trên máy chủ khi thiếu/lệch (chỉ với dữ liệu VỪA lấy từ máy chủ — bản máy có thể cũ) → thẻ đề ở thư viện trang chủ cũng hiện đúng
    if (fromServer && data.userId === uid() && data.questionCount !== info.n) {
        updateDoc(doc(db, 'quiz_sets', id), { questionCount: info.n }).catch(() => {});
    }
    patchRow(id);
}

// Lần làm gần nhất của CHÍNH MÌNH — đọc cache chung với thư viện trang chủ (library-attempts.js)
const readAttempts = () => { try { return JSON.parse(localStorage.getItem('quizAttemptCache_' + uid()) || 'null'); } catch (e) { return null; } };
const day = (ms) => ms ? new Date(ms).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '';

// Màu ô theo thư mục — cùng thư mục cùng màu, nhìn là nhận ra
const hueOf = (t) => { let h = 0; for (const c of t || '') h = (h * 31 + c.charCodeAt(0)) % 360; return t ? h : 340; };
const foldKeep = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
function hl(text) {
    const f = foldKeep(text);
    const i = libNeedle && f.length === text.length ? f.indexOf(libNeedle) : -1;
    if (i < 0) return escapeHtml(text);
    const k = i + libNeedle.length;
    return `${escapeHtml(text.slice(0, i))}<mark>${escapeHtml(text.slice(i, k))}</mark>${escapeHtml(text.slice(k))}`;
}
function rowInner(r, fast, att) {
    const inf = readInfo()[r.id];
    const n = inf?.n ?? r.n;
    const a = att?.map?.[r.id];
    const sub = [
        a ? `<span class="is-ok">✓ ${a.s}/${a.t}</span>` : att?.lastSync > 0 ? '<span class="is-new">chưa làm</span>' : '',
        r.folder && !libFolder && `<span class="is-dir" style="--h:${hueOf(r.folder)}">${hl(r.folder)}</span>`,
        inf?.c && `<span class="is-case">${inf.c} ca chùm</span>`,
        inf?.e && `${inf.e} tự luận`,
        inf?.k && `<span class="is-warn">⚠ ${inf.k} thiếu đáp án</span>`,
        day(r.at),
    ].filter(Boolean).join('<i class="rm-lib-dot"></i>');
    return `<span class="rm-lib-ic${n ? '' : ' is-wait'}" style="--h:${hueOf(r.folder)}"><b>${n || '…'}</b>câu${fast.has(r.id) ? '<i class="fas fa-bolt" title="Có sẵn trên máy"></i>' : ''}</span>
        <span class="rm-lib-main"><b>${hl(r.title)}</b><small>${sub}</small></span>
        <i class="fas fa-arrow-right rm-lib-go"></i>`;
}

// Chỉ thay RUỘT một dòng (không thay cả nút): đang nhấn chuột xuống mà nút bị thay thì cú bấm mất
function patchRow(id) {
    const b = el('lib-rows')?.querySelector(`[data-quiz="${CSS.escape(id)}"]`);
    const r = lib?.find(x => x.id === id);
    if (b && r) b.innerHTML = rowInner(r, getOfflineIdsSync(), readAttempts());
}

function paintLibrary() {
    const rows = el('lib-rows');
    if (!rows || !lib) return;
    libNeedle = fold(el('lib-search')?.value || '').trim();
    const dirs = new Map();
    lib.forEach(r => r.folder && dirs.set(r.folder, (dirs.get(r.folder) || 0) + 1));
    if (!dirs.has(libFolder)) libFolder = '';
    el('lib-folders').innerHTML = dirs.size ? [['', lib.length], ...[...dirs].sort((a, b) => b[1] - a[1])].map(([f, c]) =>
        `<button type="button" class="rm-lib-dir${f === libFolder ? ' on' : ''}" data-lib-folder="${escapeHtml(f)}" aria-pressed="${f === libFolder}"${f ? ` style="--h:${hueOf(f)}"` : ''}>${f ? escapeHtml(f) : 'Tất cả'}<b>${c}</b></button>`).join('') : '';
    libHits = lib.filter(r => (!libFolder || r.folder === libFolder) && (!libNeedle || fold(r.title + ' ' + r.folder).includes(libNeedle)));
    libSel = Math.min(libSel, Math.max(0, libHits.length - 1));
    el('lib-count').textContent = libHits.length === lib.length ? `${lib.length} đề` : `${libHits.length}/${lib.length}`;
    const fast = getOfflineIdsSync();
    const att = readAttempts();
    rows.innerHTML = !lib.length ? '<p class="rm-lib-empty"><span>📭</span>Thư viện trống — tải file hoặc dán đề bên dưới.</p>'
        : !libHits.length ? `<p class="rm-lib-empty"><span>🔍</span>Không có đề nào khớp${libNeedle ? ` “${escapeHtml(el('lib-search').value.trim())}”` : ''}.</p>`
        : libHits.slice(0, LIB_MAX).map((r, k) => `<button type="button" role="option" data-quiz="${escapeHtml(r.id)}" class="rm-lib-row${k === libSel ? ' is-sel' : ''}" aria-selected="${k === libSel}">
            ${rowInner(r, fast, att)}</button>`).join('')
            + (libHits.length > LIB_MAX ? `<p class="rm-lib-empty">… còn ${libHits.length - LIB_MAX} đề — gõ tên để tìm.</p>` : '');
    fillInfo();
}

// Điền nốt thông tin còn thiếu, chạy nền từng đề một, chỉ khi danh sách đang mở:
// đề có sẵn trong máy -> đếm từ IndexedDB (không tốn mạng); đề KHÔNG có số câu -> tải về đếm
// (không cất vào IndexedDB kẻo đẩy mất đề người dùng tự lưu). Nhờ vá questionCount ở trên,
// mỗi đề chỉ phải tải một lần trong đời.
let filling = false;
const infoTried = new Set();
async function fillInfo() {
    if (filling) return;
    filling = true;
    try {
        for (;;) {
            const fast = getOfflineIdsSync();
            const info = readInfo();
            const r = libHits.slice(0, LIB_MAX).find(x => !info[x.id] && !infoTried.has(x.id) && (fast.has(x.id) || !x.n));
            if (!r || !el('lib-rows')) break;
            infoTried.add(r.id);
            const net = !fast.has(r.id);
            const data = net ? await getDoc(doc(db, 'quiz_sets', r.id)).then(s => (s.exists() ? s.data() : null)).catch(() => null)
                : await getOfflineQuiz(r.id);
            if (data) noteInfo(r.id, data, net);
        }
    } finally { filling = false; }
}

function toggleLibraryList() {
    const box = el('library-quiz-list');
    if (!box) return;
    if (box.childElementCount) return closeLib();
    if (!canUseLib()) return showToast('Đăng nhập để dùng thư viện của bạn.', 'warning');
    box.innerHTML = `<div class="rm-lib">
        <div class="rm-lib-head">
            <label class="rm-lib-search"><i class="fas fa-magnifying-glass"></i>
                <input id="lib-search" type="search" placeholder="Tìm đề…" title="Gõ không dấu cũng được · ↑↓ chọn · Enter mở" autocomplete="off" enterkeyhint="go">
                <span id="lib-count" class="rm-lib-count"></span></label>
            <button type="button" class="rm-lib-x" data-lib-close aria-label="Đóng thư viện"><i class="fas fa-xmark"></i></button>
        </div>
        <div id="lib-folders" class="rm-lib-dirs"></div>
        <div id="lib-rows" class="rm-lib-rows rm-scroll" role="listbox" aria-label="Đề trong thư viện"></div></div>`;
    libSel = 0;
    libFolder = '';
    if (!lib) { const c = readMetaCache(uid()); if (c) lib = toRows(c); }
    if (lib) paintLibrary();
    else el('lib-rows').innerHTML = '<span class="rm-sk rm-lib-sk"></span>'.repeat(4);
    refreshLibrary();
    // Chỉ tự đặt con trỏ khi có chuột — trên điện thoại sẽ bật bàn phím che mất danh sách
    if (matchMedia('(pointer: fine)').matches) el('lib-search').focus();
}

function closeLib() {
    el('library-quiz-list').innerHTML = '';
    el('library-quiz-btn')?.focus({ preventScroll: true });
}
function onLibKey(e) {
    if (e.key === 'Escape') return closeLib();
    if (e.key === 'Enter') { e.preventDefault(); if (libHits[libSel]) pickFromLibrary(libHits[libSel].id); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const max = Math.min(libHits.length, LIB_MAX) - 1;
    libSel = Math.max(0, Math.min(max, libSel + (e.key === 'ArrowDown' ? 1 : -1)));
    paintLibrary();
    const row = document.querySelector('#lib-rows .is-sel');
    row?.scrollIntoView({ block: 'nearest' });
    if (row) intent(row.dataset.quiz);
}

// ---------- Mở đề: máy trước, mạng sau ----------
// 1) Bản trong IndexedDB (đã mở ở trang làm bài / lần trước) -> hiện NGAY, vài ms.
// 2) Song song hỏi máy chủ; bản mới khác bản máy thì lặng lẽ thay (stale-while-revalidate).
// 3) Chưa bấm đã tải: rê chuột / nhấn xuống / chọn bằng phím là bắt đầu tải (tới lúc thả tay
//    thường đã xong). Cùng một đề chỉ tải một lần.
const inflight = new Map();      // id -> Promise<data|null>
function fetchQuiz(id) {
    if (!inflight.has(id)) {
        const p = getDoc(doc(db, 'quiz_sets', id)).then(s => {
            if (!s.exists()) return null;
            const data = s.data();
            autoCacheQuiz(id, data);            // lần sau mở tức thì — kể cả trang làm bài lúc mất mạng
            noteInfo(id, data, true);           // rê chuột tới đâu, dòng đó hiện đủ ca chùm / tự luận / thiếu đáp án
            return data;
        });
        // Giữ kết quả 15s (đủ cho rê chuột -> bấm), sau đó chọn lại là hỏi máy chủ lần nữa; lỗi thì bỏ ngay
        const drop = () => { if (inflight.get(id) === p) inflight.delete(id); };
        p.then(() => setTimeout(drop, 15000), drop);
        inflight.set(id, p);
        if (inflight.size > 4) inflight.delete(inflight.keys().next().value);   // đừng ôm cả thư viện trong RAM
    }
    return inflight.get(id);
}
let intentTimer = 0, intentId = '';
function intent(id, now) {
    if (id === intentId && !now) return;           // rê trong cùng một dòng: đừng đếm lại
    clearTimeout(intentTimer);
    intentId = id || '';
    if (id) intentTimer = setTimeout(() => fetchQuiz(id), now ? 0 : 140);   // lướt qua nhanh thì không tải
}

let pickSeq = 0;                  // chọn A rồi đổi sang B: kết quả về muộn của A bị bỏ
let fresh = null;                 // bản máy chủ của đề đang chọn — startSession đợi nó
const sameQuiz = (a, b) => a.title === b.title && JSON.stringify(a.questions) === JSON.stringify(b.questions);

// Chủ bộ đề gốc + bộ đề có bị khóa "mang đi" không (allowTakeout) — ghi vào phiên để "Lưu đề" / tự lưu biết ai được chép
const takeoutOf = (data) => ({ sourceOwner: data?.userId || null, noTakeout: !!data && data.allowTakeout !== true });

function useLibraryData(quizId, data) {
    // "Làm lại đề này" do đồng chủ trì (không phải chủ đề) bấm với đề bị khóa mang đi → không phát lại được
    if (data?.userId && data.userId !== uid() && data.allowTakeout !== true) {
        showToast('Chủ bộ đề không cho mở đề này sang phòng làm cùng.', 'warning', 4000);
        return false;
    }
    if (!data?.questions?.length) {
        showToast('Đề này chưa có câu nào.', 'warning');
        return false;
    }
    draft = { questions: data.questions || [], title: data.title || 'Đề ôn tập', fromLibrary: true, quizId, ...takeoutOf(data) };
    showDraft(draft.title, draft.questions);
    publishNext();
    rememberQuiz(quizId, draft.title, draft.questions.length);
    renderLobby();
    return true;
}

async function pickFromLibrary(quizId) {
    const seq = ++pickSeq;
    const net = fetchQuiz(quizId);
    el('library-quiz-list').innerHTML = '';
    const local = await getOfflineQuiz(quizId);
    if (seq !== pickSeq) return;
    if (local?.questions?.length) {
        noteInfo(quizId, local);
        if (useLibraryData(quizId, local)) showToast('Đã chọn đề. Bấm "Bắt đầu cho cả phòng" nhé!', 'success');
    } else {
        draft = null;
        clearNext();
        el('quizFileInfo').classList.remove('hidden');
        el('quizFileName').textContent = lib?.find(r => r.id === quizId)?.title || 'Đề trong thư viện';
        el('quiz-question-count-info').textContent = '· đang tải…';
        el('quiz-question-count-info').title = '';
        el('start-quiz-collaboration-btn').disabled = true;
    }
    fresh = net.then(data => {
        if (seq !== pickSeq) return;
        if (!data) {
            showToast(local ? 'Bộ đề này đã bị xoá khỏi thư viện — đang dùng bản lưu trên máy.' : 'Không tìm thấy bộ đề này.', local ? 'warning' : 'error');
            if (!local) el('quizFileInfo').classList.add('hidden');
            return;
        }
        if (local?.questions?.length && sameQuiz(local, data)) return;
        if (!useLibraryData(quizId, data)) {
            if (!draft) { el('quizFileInfo').classList.add('hidden'); renderLobby(); }
            return;
        }
        showToast(local ? 'Đề vừa được cập nhật bản mới nhất.' : 'Đã chọn đề. Bấm "Bắt đầu cho cả phòng" nhé!', local ? 'info' : 'success');
    }).catch(err => {
        if (seq !== pickSeq || local) return;   // có bản máy thì mất mạng vẫn dùng được
        console.error(err);
        showToast('Có lỗi khi mở bộ đề — kiểm tra mạng.', 'error');
        el('quizFileInfo').classList.add('hidden');
    });
}

// ---------- Mở đề từ trang làm bài 1 mình (quiz.html -> "Làm cùng nhau") ----------
// study-room.html?id=<phòng>&quiz=<id đề>&start=resume|fresh&title=…  — cùng máy nên đọc thẳng bài dở
// localStorage quizState_<id> (quiz-state.js): bộ câu ĐÚNG thứ tự đã xáo, đáp án, câu đang làm.
// Ghi chú / đánh dấu vốn đã dùng chung kho với trang làm bài (room-study.js) nên tự theo sang.
const htmlText = (t) => escapeHtml(String(t || '').trim()).replace(/\n/g, '<br>');
function soloResume(saved) {
    const qs = saved.questions;
    const now = Date.now();
    const answers = {}, notes = {}, notesBy = {}, shown = {}, grades = {}, parts = {};
    const instant = saved.quizOptions?.showAnswerImmediately !== false;
    const me = { name: hostName(), at: now };
    (saved.userAnswers || []).forEach((a, i) => {
        if (a == null || !qs[i]) return;
        const k = 'q' + i;
        if (isEssay(qs[i])) {
            if (typeof a !== 'object') return;
            const f = formatOf(qs[i]);
            if (f.parts > 1 && Array.isArray(a.parts)) {          // bài nhiều ô -> đúng từng ô của phòng
                if (a.parts.some(x => String(x || '').trim())) { parts[k] = Object.fromEntries(a.parts.map((x, n) => ['p' + n, htmlText(x)])); notesBy[k] = me; }
            } else if (String(a.text || '').trim()) { notes[k] = htmlText(a.text); notesBy[k] = me; }
            if (Array.isArray(a.ticks) && !a.auto) grades[k] = { ticks: a.ticks, partials: a.partials || [], by: { name: me.name }, at: now };
            if (instant && a.done) shown[k] = true;
            return;
        }
        const pick = Array.isArray(a) ? a[0] : a;            // câu nhiều đáp án: phòng ghi 1 phiếu / người
        if (typeof pick !== 'number') return;
        answers[k] = { i: pick, at: now, ...(saved.confidence?.[i] === 'guess' ? { guess: true } : {}) };
        if (instant) shown[k] = true;                           // bài 1 mình đã xem đáp án câu này rồi
    });
    const idx = Math.min(Math.max(0, saved.currentIndex | 0), qs.length - 1);
    return { answers, session: { currentQuestionIndex: idx, qStarts: { ['q' + idx]: now }, notes, notesBy, shown, grades, parts } };
}

export async function startFromSolo() {
    const p = new URLSearchParams(location.search);
    const quizId = p.get('quiz');
    if (!quizId) return;
    const resume = p.get('start') === 'resume';
    const title = p.get('title') || '';
    ['quiz', 'start', 'title'].forEach(k => p.delete(k));
    history.replaceState(null, '', `${location.pathname}?${p}`);      // F5 không mở lại lần nữa
    for (let k = 0; k < 40 && !room.roomDoc; k++) await new Promise(r => setTimeout(r, 100));
    if (!canControl()) return void showToast('Chỉ chủ phòng / chủ trì mới mở đề cho cả phòng.', 'warning', 3200);
    // Đề của người khác mà chủ không cho "mang đề đi": không mở sang phòng (link phòng ai cũng vào được, không cần đăng nhập)
    el('loading-overlay').classList.remove('hidden');
    const meta = (await getOfflineQuiz(quizId).catch(() => null)) || (await fetchQuiz(quizId).catch(() => null));
    el('loading-overlay').classList.add('hidden');
    if (meta && meta.userId && meta.userId !== uid() && meta.allowTakeout !== true) {
        return void showToast('Chủ bộ đề không cho mở đề này sang phòng làm cùng.', 'warning', 4000);
    }
    if (hasSession() && !room.session.ended
        && !await showConfirm('Phòng đang có phiên làm dở — thay bằng đề này?', { confirmText: 'Thay đề' })) return;
    let saved = null;
    if (resume) {
        try { saved = JSON.parse(localStorage.getItem('quizState_' + quizId) || 'null'); } catch (e) {}
        // Từ 2026-10-06 bộ câu hỏi nằm ở khóa riêng quizStateQ_<id> (quiz-state.js); bản cũ còn nhúng sẵn thì dùng luôn
        if (saved && !Array.isArray(saved.questions)) {
            try { saved.questions = JSON.parse(localStorage.getItem('quizStateQ_' + quizId) || 'null'); } catch (e) {}
        }
    }
    let solo = null;
    if (saved?.questions?.length) {
        draft = { questions: saved.questions, title: title || 'Đề ôn tập', fromLibrary: true, quizId, ...takeoutOf(meta) };
        solo = soloResume(saved);
    } else {
        if (resume) showToast('Bản lưu bài dở không còn đủ đề — mở đề từ đầu.', 'warning', 3200);
        el('loading-overlay').classList.remove('hidden');
        const data = (await getOfflineQuiz(quizId).catch(() => null)) || (await fetchQuiz(quizId).catch(() => null));
        el('loading-overlay').classList.add('hidden');
        if (!data?.questions?.length) return void showToast('Không mở được bộ đề này.', 'error');
        draft = { questions: data.questions, title: data.title || title || 'Đề ôn tập', fromLibrary: true, quizId, ...takeoutOf(data) };
    }
    rememberQuiz(quizId, draft.title, draft.questions.length);
    await startSession(solo, true);
}

// ---------- Bắt đầu phiên ----------
// solo = { answers, session } khi đánh tiếp bài làm 1 mình (không xáo lại — chỉ số câu phải khớp bản lưu)
let starting = false;           // chặn bấm đúp / Enter liên tiếp: 2 lần phát chạy song song sẽ ghi đè nhau
async function startSession(solo = null, fromSolo = false) {
    if (starting) return;
    starting = true;
    try { await runStart(solo, fromSolo); } finally { starting = false; }
}
async function runStart(solo, fromSolo) {
    // Đề thư viện đang hỏi lại máy chủ -> đợi tối đa 3s cho chắc phát đúng bản mới nhất
    if (fresh) await Promise.race([fresh, new Promise(r => setTimeout(r, 3000))]);
    const d = draft;             // chụp lại: đổi đề giữa lúc đang phát không được trộn tên/nguồn của đề khác
    if (!d?.questions?.length) return;
    pickSeq++;                   // phát rồi thì kết quả về muộn không được đụng vào nữa
    fresh = null;
    const mode = document.querySelector('input[name="room-mode"]:checked')?.value || 'coop';
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(readForm())); } catch (e) {}
    const timerSec = mode === 'lead' ? (Number(el('setup-timer').value) || 0) : 0;
    // Xáo theo KHỐI ca lâm sàng: câu chùm cùng caseId luôn đứng liền nhau, không bị xé lẻ
    const questions = !solo && el('setup-shuffle').checked ? shuffleArray(groupQuestionsByCase(d.questions)).flat() : d.questions;
    el('loading-overlay').classList.remove('hidden');
    try {
        // Xóa đáp án phiên trước của mọi người để bảng điểm bắt đầu từ 0
        await Promise.all(room.members.map(m => updateDoc(refs.member(m.uid),
            { answers: {}, flags: {}, marks: {}, ready: {}, unclear: {}, diff: {}, dissent: {}, args: {}, agree: {}, rf: {}, cursor: 0, hand: null, team: null }).catch(() => {})));
        if (SPLIT_PRESENCE) await Promise.all(room.members.map(m => writePresence({ cursor: 0 }, m.uid)));      // cursor nay nằm ở doc hiện diện
        // Bộ câu hỏi ghi vào doc riêng TRƯỚC, rồi mới ghi doc phiên có cùng qid (máy khác chỉ dựng phiên khi hai doc khớp qid)
        const qid = SPLIT_QUESTIONS ? Date.now() : 0;
        if (qid) await setDoc(refs.questions(), { qid, list: questions });
        await setDoc(refs.session(), {
            ...(qid ? { qid, qCount: questions.length } : { questions }),
            quizTitle: d.title,
            mode,
            timerSec,
            liveStats: el('setup-live-stats').checked,
            freeRoam: mode === 'coop' ? true : el('setup-free-roam').checked,
            hostId: uid(),
            hostName: hostName(),
            cohosts: [],
            currentQuestionIndex: 0,
            qStarts: { q0: Date.now() },
            deadline: timerSec ? Date.now() + timerSec * 1000 : null,
            chosen: {}, shown: {}, notes: {}, optNotes: {}, notesBy: {}, editing: {}, edits: {}, issues: {}, explainer: {},
            alsoOk: {}, split: {},
            teamOn: false, buzzOn: false, buzz: {}, blind: {}, spotlight: {}, thanks: {},
            locked: false, ended: false,
            pinnedNote: '',
            fromLibrary: !!d.fromLibrary,
            sourceQuizId: d.quizId || null,
            sourceOwner: d.sourceOwner || null,
            noTakeout: !!d.noTakeout,
            savedQuizId: null,
            startedAt: serverTimestamp(),
            startedAtMs: Date.now(),
            ...(solo?.session || {}),
        });
        if (solo && Object.keys(solo.answers).length) await updateDoc(refs.member(), { answers: solo.answers }).catch(() => {});
        // Tóm tắt cho khu "Phòng học của tôi" ở trang chủ: thẻ phòng đọc field này nên
        // không phải tải cả bộ đề (doc quizSession có thể vài trăm KB) chỉ để hiện trạng thái.
        updateDoc(refs.room(), {
            live: { title: d.title, qCount: questions.length, startedAt: Date.now(), ended: false, people: room.members.length, sourceQuizId: d.quizId || null },
            next: null, scheduledAt: null, rollCall: null,
        }).catch(() => {});
        systemMessage(`${hostName()} đã mở phiên đánh đề "${d.title}" (${questions.length} câu).`);
        showToast(solo ? `Đánh tiếp từ câu ${solo.session.currentQuestionIndex + 1}, đáp án đã chọn vẫn giữ nguyên — bấm Mời để rủ bạn vào.`
            : fromSolo ? 'Đã mở đề — bấm Mời để rủ bạn vào làm cùng.' : 'Đã bắt đầu cho cả phòng!', 'success', fromSolo ? 4200 : 3000);
    } catch (err) {
        console.error(err);
        showToast('Không bắt đầu được phiên. Thử lại nhé.', 'error');
    } finally {
        el('loading-overlay').classList.add('hidden');
    }
}

// ---------- Quyền chủ trì ----------
async function gotoQuestion(i) {
    const s = room.session;
    if (!canControl() || !s || i < 0 || i >= s.questions.length) return;
    const patch = {
        currentQuestionIndex: i,
        locked: false,
        deadline: s.timerSec ? Date.now() + s.timerSec * 1000 : null,
    };
    if (!s.qStarts?.['q' + i]) patch[`qStarts.q${i}`] = Date.now();   // giữ mốc cũ khi quay lại câu đã mở
    await updateDoc(refs.session(), patch).catch(err => console.error(err));
}

const setLocked = (v) => updateDoc(refs.session(), { locked: v, ...(v ? {} : { deadline: null }) }).catch(() => {});     // Mở lại sau khi hết giờ: bỏ hạn cũ, không thì khoá lại ngay

export function setAllow5050(on) {
    if (!isHost() || !room.session) return;
    return updateDoc(refs.session(), { allow5050: !!on }).catch(() => {});
}

// --- 3 quyền của chủ trì: HIỆN đáp án · CHỐT đáp án · CÂU TIẾP ---

// 1) Hiện đáp án tham khảo trong file cho cả nhóm (chưa tính điểm)
async function showAnswer() {
    const i = effectiveIndex();
    await updateDoc(refs.session(), { [`shown.q${i}`]: true }).catch(() => {});
    systemMessage(isEssay(questionAt(i))
        ? `Chủ trì đã hiện bài giải gợi ý trong file của câu ${i + 1} — đối chiếu với bài làm chung nhé.`
        : `Chủ trì đã hiện đáp án tham khảo của câu ${i + 1}.`);
}

// 2) Chốt đáp án cuối — mở menu chọn: A/B/C/D, theo đa số, theo file, bỏ chốt
// Đa số — hoà phiếu thì trả về TẤT CẢ ý đồng hạng (chấp nhận cả hai, đừng chỉ đại một ý)
const topOf = (st) => {
    const max = Math.max(0, ...st.counts);
    return max ? st.counts.map((n, k) => (n === max ? k : -1)).filter(k => k >= 0) : [];
};
// Đáp án file (kể cả câu nhiều đáp án: correctAnswerIndexes)
const refAllOf = (q) => {
    if (Array.isArray(q?.correctAnswerIndexes) && q.correctAnswerIndexes.length) return q.correctAnswerIndexes.slice().sort((a, b) => a - b);
    const r = refIdxOf(q);
    return r === null ? [] : [r];
};

function chotMenuHtml() {
    const i = effectiveIndex();
    const q = questionAt(i);
    const opts = optsOf(q);
    const st = questionStats(i);
    const top = topOf(st);
    const ref = refAllOf(q);
    const cur = chosenOf(i);
    const also = alsoOkOf(i);
    const def = defaultChot(i);
    const letter = (k) => String.fromCharCode(65 + k);
    const ic = (bg, fg, inner) => `<span class="rm-menu-ic" style="background:${bg};color:${fg}">${inner}</span>`;
    return `
        <p class="rm-label px-2 pt-1 pb-1.5">Kết luận câu ${i + 1}</p>
        ${opts.map((_, k) => `<button data-chot="${k}" class="rm-menu-item ${cur === k ? 'is-active' : ''}">
            ${ic('var(--rm-accent-soft)', 'var(--rm-accent-deep)', letter(k))}
            ${cur === k ? 'Đáp án chính' : 'Chốt'} ${letter(k)}${st.counts[k] ? ` · ${st.counts[k]} người` : ''}</button>`).join('')}
        ${cur !== null ? `<p class="rm-menu-cap">Nhiều đáp án cùng đúng</p>
            <div class="rm-menu-also">${opts.map((_, k) => k === cur ? '' : `<button data-chot="also:${k}" class="rm-also ${also.includes(k) ? 'on' : ''}" title="Chấp nhận thêm ${letter(k)} (chọn ${letter(k)} cũng tính đúng)">${also.includes(k) ? '<i class="fas fa-check"></i>' : '+'} ${letter(k)}</button>`).join('')}</div>` : ''}
        <p class="rm-menu-cap">Nhanh <span class="rm-menu-capsub">bấm thẳng nút Chốt = mục có dấu ★</span></p>
        ${top.length ? `<button data-chot="top" class="rm-menu-item">${ic('var(--rm-ok-bg)', 'var(--rm-ok)', '<i class="fas fa-users"></i>')}Theo đa số (${top.map(letter).join(' + ')})${top.length > 1 ? ' — hoà, chấp nhận cả' : ''}${def?.value === 'top' ? '<span class="rm-menu-def">★ mặc định</span>' : ''}</button>` : ''}
        ${ref.length ? `<button data-chot="ref" class="rm-menu-item">${ic('var(--rm-lav-soft)', '#7B61C4', '<i class="fas fa-file-lines"></i>')}Theo đáp án file (${ref.map(letter).join(' + ')})${def?.value === 'ref' ? '<span class="rm-menu-def">★ mặc định</span>' : ''}</button>` : ''}
        <button data-chot="split" class="rm-menu-item ${isSplit(i) ? 'is-active' : ''}">${ic('var(--rm-warn-bg)', 'var(--rm-warn)', '🤝')}Chưa thống nhất — ghi nhận các quan điểm</button>
        ${cur !== null || isSplit(i) ? `<button data-chot="none" class="rm-menu-item">${ic('var(--rm-bad-bg)', 'var(--rm-bad)', '<i class="fas fa-rotate-left"></i>')}Bỏ kết luận câu này</button>` : ''}
        <button data-chot="revote" class="rm-menu-item">${ic('var(--rm-peach-soft)', 'var(--rm-warn)', '<i class="fas fa-repeat"></i>')}Bầu lại câu này</button>`;
}

// ---------- Chốt nhanh: MỘT chạm = chốt theo cách chủ trì hay dùng cho đề này; giữ nút / chuột phải = bảng chọn ----------
// Mặc định: đề soạn kỹ thì đáp án trong file thường đúng -> theo file. Mỗi lần chủ trì CHỌN TAY ở bảng (đa số / file / một chữ cái) ta nhớ
// cách đó khớp với "file" hay "số đông" (theo từng đề, ở máy này) — lần sau nút Chốt tự theo cách chủ trì hay chọn. Hai cách khác nhau
// (file nói B, số đông nói C) mới cần tới thói quen này; trùng nhau thì chốt luôn.
const prefKey = () => `roomChotPref_${room.session?.sourceQuizId || room.session?.quizTitle || 'x'}`;
const readPref = () => { try { return JSON.parse(localStorage.getItem(prefKey()) || '{}') || {}; } catch (e) { return {}; } };
function learnChot(picks, ref, top) {
    const p = readPref();
    if (picks.some(k => ref.includes(k))) p.ref = Math.min(50, (p.ref || 0) + 1);
    if (picks.some(k => top.includes(k))) p.top = Math.min(50, (p.top || 0) + 1);
    try { localStorage.setItem(prefKey(), JSON.stringify(p)); } catch (e) {}
}
/** Cách chốt mặc định cho câu i: { value:'ref'|'top', picks, why } — hoặc null khi phải chọn tay (không có đáp án file, phiếu hoà / chưa ai chọn). */
function defaultChot(i) {
    const ref = refAllOf(questionAt(i));
    const top = topOf(questionStats(i));
    const p = readPref();
    const preferTop = (p.top || 0) > (p.ref || 0);
    if (preferTop && top.length === 1) return { value: 'top', picks: top, why: 'số đông' };
    if (ref.length) return { value: 'ref', picks: ref, why: 'đáp án file' };
    if (top.length === 1) return { value: 'top', picks: top, why: 'số đông' };
    return null;
}
let lastChotAt = 0;
async function quickChot() {
    const i = effectiveIndex();
    if (isEssay(questionAt(i))) return;
    if (chosenOf(i) !== null || isSplit(i)) return openChotMenu();            // đã chốt: bấm lại là muốn sửa / bỏ chốt / thêm đáp án đúng
    const d = defaultChot(i);
    if (!d) {
        showToast(topOf(questionStats(i)).length > 1 ? 'Phiếu đang hoà và đề không có đáp án file — chọn một phương án.' : 'Chưa có đáp án file hay phiếu nào — chọn tay một phương án.', 'info', 2800);
        return openChotMenu();
    }
    lastChotAt = Date.now();
    await chot(d.value);
    // Chốt xong NGAY một chạm mà cả phòng thấy -> có đường lùi: thanh Hoàn tác (3 lần đầu kèm mẹo giữ nút)
    let n = 0;
    try { n = Number(localStorage.getItem('roomChotHint') || 0); localStorage.setItem('roomChotHint', String(n + 1)); } catch (e) {}
    const lt = d.picks.map(k => String.fromCharCode(65 + k)).join(' + ');
    showUndo(n < 3 ? `Đã chốt ${lt} theo ${d.why} · giữ nút Chốt để chọn cách khác` : `Đã chốt ${lt} (${d.why})`, () => chot('none', { i }), n < 3 ? 7000 : 5000);
}
function openChotMenu({ toggle = false } = {}) {
    const menu = el('chot-menu');
    const btn = el('host-lock-answer');
    if (!menu || !btn) return;
    if (toggle && !menu.classList.contains('hidden')) { menu.classList.add('hidden'); return; }
    menu.innerHTML = chotMenuHtml();
    menu.classList.remove('hidden');
    // Thanh chủ trì cuộn ngang -> menu đặt absolute sẽ bị cắt. Neo theo màn hình.
    const r = btn.getBoundingClientRect();
    menu.style.position = 'fixed';
    menu.style.left = hostSide() ? `${r.right + 12}px` : `${Math.max(8, Math.min(r.left, window.innerWidth - 240))}px`;
    menu.style.bottom = `${Math.max(8, window.innerHeight - (hostSide() ? r.bottom : r.top - 8))}px`;
    menu.style.zIndex = '70';
    // Bảng cao (A–D + 4 mục nhanh + nhiều đáp án đúng) — không được tràn khỏi mép trên màn hình điện thoại: co theo chỗ trống, quá thì cuộn
    const room_ = hostSide() ? r.bottom : r.top - 8;
    menu.style.maxHeight = `${Math.max(160, room_ - 10)}px`;
    menu.style.overflowY = 'auto';
}

async function chot(value, opts = {}) {
    if (value === 'revote') return revote();
    const i = opts.i ?? effectiveIndex();          // Hoàn tác truyền câu đã chốt: chủ trì có thể đã sang câu khác
    const q = questionAt(i);
    const st = questionStats(i);
    const letter = (k) => String.fromCharCode(65 + k);
    // Thêm / bớt một đáp án "cũng đúng" (giữ đáp án chính)
    if (value.startsWith('also:')) {
        const k = Number(value.slice(5));
        const cur = alsoOkOf(i);
        const next = cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k].sort((a, b) => a - b);
        await updateDoc(refs.session(), { [`alsoOk.q${i}`]: next }).catch(() => {});
        return systemMessage(`Câu ${i + 1}: nhóm ${cur.includes(k) ? 'bỏ' : 'chấp nhận thêm'} đáp án ${letter(k)}.`);
    }
    if (value === 'split') {
        await updateDoc(refs.session(), {
            [`chosen.q${i}`]: null, [`alsoOk.q${i}`]: [], [`shown.q${i}`]: true,
            [`split.q${i}`]: { at: Date.now(), by: hostName() },
        }).catch(() => {});
        return systemMessage(`Câu ${i + 1}: nhóm chưa thống nhất — mọi quan điểm được ghi nhận vào biên bản.`);
    }
    let picks = [];
    if (value === 'top') picks = topOf(st);
    else if (value === 'ref') picks = refAllOf(q);
    else if (value !== 'none') picks = [Number(value)];
    if (value !== 'none' && (!picks.length || picks.some(k => isNaN(k)))) {
        showToast('Chưa có gì để chốt — chọn tay một phương án nhé.', 'warning');
        return;
    }
    if (opts.manual && picks.length) learnChot(picks, refAllOf(q), topOf(st));
    await updateDoc(refs.session(), {
        [`chosen.q${i}`]: picks.length ? picks[0] : null,
        [`alsoOk.q${i}`]: picks.slice(1),
        [`split.q${i}`]: null,
        [`shown.q${i}`]: true,
    }).catch(() => {});
    if (picks.length) systemMessage(`Nhóm chốt câu ${i + 1}: ${picks.map(letter).join(' + ')}.`);
}

// Bầu lại: giữ lại kết quả vòng trước để so, xóa lựa chọn của mọi người rồi bầu lượt mới
async function revote() {
    const i = effectiveIndex();
    const st = questionStats(i);
    if (!await showConfirm(`Bầu lại câu ${i + 1}? Lựa chọn hiện tại của mọi người sẽ được lưu làm "vòng trước" rồi xóa đi.`,
        { confirmText: 'Bầu lại', tone: 'warning' })) return;
    await updateDoc(refs.session(), {
        [`prevVote.q${i}`]: st.counts,
        [`chosen.q${i}`]: null, [`alsoOk.q${i}`]: [], [`split.q${i}`]: null,
    }).catch(() => {});
    await Promise.all(room.members.map(m => memberWrite({
        [`answers.q${i}`]: null, [`ready.q${i}`]: null, [`dissent.q${i}`]: null,
    }, m.uid).catch(() => {})));
    systemMessage(`Bầu lại câu ${i + 1} — mọi người chọn lại nhé!`);
}

// Hẹn giờ BÀN LUẬN cho cả nhóm (khác đồng hồ làm bài): 2' → 3' → 5' → tắt
const TALK_STEPS = [120, 180, 300, 0];
async function cycleTalk() {
    const left = Math.max(0, Math.round((talkUntil() - Date.now()) / 1000));
    const cur = left ? TALK_STEPS.findIndex(v => v && left <= v + 2) : -1;
    const next = TALK_STEPS[(cur + 1) % TALK_STEPS.length];
    await updateDoc(refs.session(), { talkUntil: next ? Date.now() + next * 1000 : 0 }).catch(() => {});
    const lbl = el('host-talk-label');
    if (lbl) lbl.textContent = next ? `Bàn ${Math.round(next / 60)}'` : 'Bàn';
    showToast(next ? `Cả nhóm bàn trong ${Math.round(next / 60)} phút.` : 'Đã tắt đồng hồ bàn luận.', 'info');
    if (next) systemMessage(`Cùng bàn câu ${effectiveIndex() + 1} trong ${Math.round(next / 60)} phút nha!`);
}

// 3) Câu tiếp: dời câu cả nhóm đang bàn và kéo màn hình chủ trì theo.
// KHÔNG được nhảy đôi: "câu kế" tính từ câu cả phòng ĐANG bàn đọc ở snapshot cục bộ — Firestore trả bản ghi chờ gần như tức thì, nên cú
// bấm thứ hai (chạm đúp, giữ phím N, chạm hụt rồi chạm lại, hoặc phó chủ trì bấm cùng lúc) đọc luôn câu MỚI rồi +1 nữa. Chặn nếu vừa bấm Câu tiếp
// <700ms hoặc câu cả phòng vừa đổi <500ms (cú bấm này nhắm câu cũ).
let lastMoveAt = 0;
async function moveGroup(step) {
    const now = Date.now();
    if (now - lastMoveAt < 700 || now - focusChangedAt() < 500) return;
    lastMoveAt = now;
    await gotoQuestion(currentIndex() + step);
    followHost();
}
// Bản 77: ở câu cuối, "Câu tiếp" thành "Tổng kết" (hộp xác nhận vẫn chặn bấm nhầm)
const nextQuestion = () => currentIndex() >= (room.session?.questions?.length || 1) - 1 ? endSession() : moveGroup(1);

// Đặt "câu cả phòng đang bàn" = câu chủ trì đang xem
async function setFocusHere() {
    const i = effectiveIndex();
    await gotoQuestion(i);
    systemMessage(`Cả nhóm cùng bàn câu ${i + 1} nhé.`);
}

// Thêm câu vào CUỐI phiên đang chạy (dán từ hộp "Dán đề"). Dữ liệu mỗi người khoá theo số câu
// q<i> nên nối vào cuối không làm lệch câu cũ.
async function appendQuestions(list) {
    const s = room.session;
    const start = s.questions.length;
    const next = [...s.questions, ...list];
    const done = s.qid
        ? updateDoc(refs.questions(), { list: next }).then(() => updateDoc(refs.session(), { qCount: next.length }))
        : updateDoc(refs.session(), { questions: next });         // phiên cũ nhúng sẵn câu hỏi
    if (!await done.then(() => true, () => false)) return void showToast('Chưa thêm được câu.', 'error');
    systemMessage(`${hostName()} thêm ${list.length} câu mới (câu ${start + 1}${list.length > 1 ? `–${start + list.length}` : ''}).`);
    setViewIndex(start);
}

// Biên bản buổi học: xem room-minutes.js (PDF đẹp + Markdown)

async function cycleTimer() {
    const s = room.session;
    const next = TIMER_STEPS[(TIMER_STEPS.indexOf(s?.timerSec || 0) + 1) % TIMER_STEPS.length];
    await updateDoc(refs.session(), {
        timerSec: next,
        deadline: next ? Date.now() + next * 1000 : null,
        ...(next ? { locked: false } : {}),
    }).catch(() => {});
    showToast(next ? `Hẹn giờ ${next}s mỗi câu.` : 'Đã tắt hẹn giờ.', 'info');
}

async function endSession() {
    if (!await showConfirm('Kết thúc phiên và xem tổng kết cho cả phòng?', { confirmText: 'Kết thúc', tone: 'warning' })) return;
    if (!await updateDoc(refs.session(), { ended: true, locked: true }).then(() => true, () => false))
        return showToast('Chưa kết thúc được — thử lại nhé.', 'error');
    // Chốt tóm tắt buổi học cho thẻ phòng ở trang chủ (độ chính xác tính lại từ dữ liệu, không lưu sẵn)
    const rows = computeScores().filter(r => r.answered > 0);
    const avg = rows.length ? Math.round(rows.reduce((a, r) => a + r.correct / r.answered * 100, 0) / rows.length) : null;
    updateDoc(refs.room(), {
        'live.ended': true, 'live.endedAt': Date.now(), 'live.people': rows.length,
        ...(avg === null ? {} : { 'live.avg': avg }),
    }).catch(() => {});
    systemMessage('Phiên đánh đề đã kết thúc — xem tổng kết nhé!');
}

async function restartSession() {
    if (!await showConfirm('Làm lại từ câu 1? Đáp án của mọi người sẽ được xóa.', { confirmText: 'Làm lại' })) return;
    await Promise.all(room.members.map(m => memberWrite({ answers: {}, flags: {}, ready: {}, dissent: {} }, m.uid).catch(() => {})));
    await updateDoc(refs.session(), {
        currentQuestionIndex: 0, ended: false, locked: false, chosen: {}, alsoOk: {}, split: {}, shown: {}, prevVote: {},
        qStarts: { q0: Date.now() },
        deadline: room.session?.timerSec ? Date.now() + room.session.timerSec * 1000 : null,
        startedAtMs: Date.now(),
        // lượt làm lại xóa hết đáp án đã chốt -> tự lưu sang bộ đề MỚI, đừng đè mất bộ đề (đáp án chốt) của lượt trước
        savedQuizId: null, savedBy: null, savedTitle: null,
    }).catch(() => {});
}

async function closeSession() {
    if (!await showConfirm('Đóng phiên và quay về màn hình chọn đề?', {
        confirmText: 'Đóng phiên',
    })) return;
    const split = !!room.session?.qid;
    await setDoc(refs.session(), { questions: [] });
    if (split) setDoc(refs.questions(), { qid: 0, list: [] }).catch(() => {});      // dọn bộ câu hỏi cũ, khỏi nằm lại trong CSDL
}

/** Gom những câu đáng ôn (mình chọn trật / bỏ trống / nhóm bấm cần bàn / mình đánh dấu)
 *  thành MỘT BỘ ĐỀ MỚI trong thư viện — học lại đúng chỗ mình hổng. */
async function saveReviewQuiz() {
    const s = room.session;
    if (!s?.questions?.length) return;
    if (!room.user || room.user.isAnonymous || room.user.isGuest) {
        return showToast('Đăng nhập để lưu đề ôn vào thư viện của bạn.', 'warning');
    }
    if (!await requireFeature('create', { label: 'Lưu đề ôn' })) return;       // bộ đề mới cần tính năng "Tạo đề" (core/features.js)
    const idx = reviewIndexes().filter(i => !isEssay(questionAt(i)));
    if (!idx.length) return showToast('Không có câu trắc nghiệm nào cần ôn lại.', 'success');
    if (!await showConfirm(`Tạo bộ đề ôn gồm ${idx.length} câu (sai / bỏ trống / cần bàn)?`, { confirmText: 'Tạo đề ôn' })) return;

    el('loading-overlay').classList.remove('hidden');
    try {
        const questions = idx.map(i => {
            const q = questionAt(i);
            const opts = optsOf(q);
            const optExp = opts.map((_, k) => optExpFull(i, k, q.optionExplanations && q.optionExplanations[k]));
            return {
                ...q,
                question: q.question,
                answers: opts,
                correctAnswerIndex: correctIdxOf(q, i) ?? refIdxOf(q),
                ...(acceptedOf(i).length > 1 ? { correctAnswerIndexes: acceptedOf(i) } : {}),
                explanation: mergeExp(noteOf(i), q.explanation || q.explain || ''),
                ...(optExp.some(t => t) ? { optionExplanations: optExp } : {}),
            };
        });
        const d = new Date();
        const stamp = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
        const title = `${s.quizTitle || 'Đề nhóm'} — ôn câu sai ${stamp}`;
        const ref = await addDoc(collection(db, 'quiz_sets'), {
            title,
            questionCount: questions.length,
            questions,
            userId: uid(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            isPublic: false,
            folderId: null,
        });
        showToast(`Đã tạo "${title}" — mở ở thư viện để ôn lại.`, 'success', 3600);
        window.open(`../quiz/quiz.html?id=${ref.id}`, '_blank', 'noopener');
    } catch (err) {
        console.error('Lỗi tạo đề ôn:', err);
        showToast('Không tạo được đề ôn. Thử lại nhé.', 'error');
    } finally {
        el('loading-overlay').classList.add('hidden');
    }
}
window.addEventListener('room:save-review', saveReviewQuiz);

// Bộ câu hỏi đem lưu thư viện (quy ước answers/correctAnswerIndex 0-based để quiz.html đọc được): bản nhóm đã sửa + đáp án đã chốt +
// giải thích nhóm viết. Dùng chung cho "Lưu đề" và tự lưu.
function libraryQuestions() {
    return room.session.questions.map((_, i) => {
        const q = questionAt(i);            // bản đã được nhóm sửa (nếu có)
        const issue = issueOf(i) ? { note: [q.note, '⚠ ' + issueOf(i)].filter(Boolean).join(' — ') } : {};
        // Tự luận (trang làm đề đã hỗ trợ): giữ barem / kiểu ô / điểm câu của file. Bài làm chung của nhóm
        // thành đáp án mẫu khi file không có, có rồi thì nối vào giải thích để đối chiếu.
        if (isEssay(q)) {
            const group = noteOf(i);
            const hasGroup = !!String(group).replace(/<[^>]*>|&nbsp;/g, '').trim();
            const { correctAnswerIndex, correctAnswerIndexes, ...rest } = q;
            return {
                ...rest,
                type: 'essay',
                answers: [],
                modelAnswer: q.modelAnswer || (hasGroup ? group : ''),
                explanation: q.modelAnswer && hasGroup
                    ? mergeExp(`<p><b>✍️ Bài làm chung của nhóm</b></p>${group}`, q.explanation || '')
                    : (q.explanation || ''),
                ...issue,
            };
        }
        const opts = optsOf(q);
        const optExp = opts.map((_, k) => optExpFull(i, k, q.optionExplanations && q.optionExplanations[k]));
        return {
            ...q,
            question: q.question,
            answers: opts,
            correctAnswerIndex: correctIdxOf(q, i) ?? refIdxOf(q),
            ...(acceptedOf(i).length > 1 ? { correctAnswerIndexes: acceptedOf(i) } : {}),
            explanation: mergeExp(noteOf(i), q.explanation || q.explain || ''),
            ...(optExp.some(t => t) ? { optionExplanations: optExp } : {}),
            ...issue,
        };
    });
}
const loggedIn = () => !!room.user && !room.user.isAnonymous && !room.user.isGuest;
const saveTitle = () => {
    const d = new Date();
    return `${room.session?.quizTitle || 'Đề từ phòng học'} (nhóm ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')})`;
};

// Phiên mở từ bộ đề mà chủ KHÔNG cho mang đi (allowTakeout) → chỉ chủ bộ đề gốc lưu được thành bộ đề trong thư viện.
// Luật quiz_sets (copyAllowed, theo copiedFrom) cũng chặn ở máy chủ; đây là để báo rõ thay vì lỗi quyền.
const takeoutBlocked = (s) => !!s?.noTakeout && s.sourceOwner !== uid();

async function saveToLibrary() {
    const s = room.session;
    if (!s || !loggedIn()) return showToast('Đăng nhập để lưu đề vào thư viện.', 'warning');
    if (takeoutBlocked(s)) return showToast('Chủ bộ đề không cho lưu đề này về thư viện của người khác.', 'warning', 3600);
    // Đang tự lưu vào bộ đề của mình -> bấm Lưu đề = lưu NGAY, khỏi đẻ thêm bản
    if (s.savedBy === uid() && s.savedQuizId) {
        await autoSaveNow(true);
        return showToast(`💾 Đã lưu "${s.savedTitle || 'bộ đề'}" — bộ đề vẫn tự cập nhật khi nhóm chốt / sửa.`, 'success', 3200);
    }
    if (!await requireFeature('create', { label: 'Lưu đề vào thư viện' })) return;
    const keep = s.questions.map((_, i) => i);
    const missing = keep.filter(i => !isEssay(questionAt(i)) && correctIdxOf(questionAt(i), i) === null && refIdxOf(questionAt(i)) === null).length;
    const msg = (missing ? `Còn ${missing} câu chưa có đáp án đúng. ` : '')
        + 'Lưu thành bộ đề MỚI trong thư viện của bạn? (không đụng vào bộ đề gốc) — sau đó bộ đề tự cập nhật khi nhóm chốt / sửa.';
    if (!await showConfirm(msg, { confirmText: 'Lưu bản mới' })) return;

    el('loading-overlay').classList.remove('hidden');
    try {
        const questions = libraryQuestions();
        // LUÔN tạo bản mới: bộ đề gốc trong thư viện không bao giờ bị ghi đè.
        const title = saveTitle();
        const ref = await addDoc(collection(db, 'quiz_sets'), {
            questionCount: questions.length,
            questions,
            updatedAt: serverTimestamp(),
            userId: uid(),
            title,
            createdAt: serverTimestamp(),
            isPublic: false,
            folderId: null,
            copiedFrom: s.sourceQuizId || null,     // luật copyAllowed
        });
        auto.sig = JSON.stringify(questions);
        auto.fail = false;
        auto.at = Date.now();
        await updateDoc(refs.session(), { savedQuizId: ref.id, savedBy: uid(), savedTitle: title }).catch(() => {});
        showToast(`Đã lưu bản mới: "${title}"`, 'success', 3200);
    } catch (err) {
        console.error('Lỗi lưu thư viện:', err);
        showToast('Không lưu được. Thử lại nhé.', 'error');
    } finally {
        el('loading-overlay').classList.add('hidden');
    }
}

// ---------- Tự lưu bộ đề SONG SONG khi đang làm (2026-10-19) ----------
// Người dùng: "tự động lưu bộ đề mới được cập nhật đáp án khi đang làm được song song". Thay đổi đầu tiên của nhóm (chốt đáp án / viết giải thích /
// bài làm chung / sửa đề) -> máy CHỦ TRÌ (đã đăng nhập) tạo bộ đề MỚI quiz_sets/r_<phòng>_<startedAtMs> (id cố định theo phiên: hai máy cùng tài khoản
// không đẻ 2 bản), rồi cứ ~6s sau lần đổi cuối (chậm nhất 30s) ghi lại questions NẾU khác bản đã lưu. Chỉ máy của người tạo (session.savedBy) ghi
// tiếp được — luật quiz_sets chỉ cho chủ sửa. Tắt/bật: "Tự lưu" trong Công cụ chủ trì (nhớ theo máy, mặc định bật). Bộ đề gốc không bao giờ bị đụng.
const AUTO_KEY = 'roomAutoSave';
const autoOn = () => { try { return localStorage.getItem(AUTO_KEY) !== '0'; } catch (e) { return true; } };
const auto = { t: 0, first: 0, sig: '', busy: false, fail: false, sid: '', at: 0 };
const TOUCH = ['chosen', 'notes', 'parts', 'edits', 'optNotes', 'extra', 'caseEdits', 'issues'];
const touched = (s) => !!s.fileExpOff || TOUCH.some(k => Object.values(s[k] || {}).some(v => v != null && v !== ''));
function autoMine(s) {
    if (!s?.questions?.length || !loggedIn() || !autoOn() || auto.fail || takeoutBlocked(s)) return false;
    if (s.savedBy) return s.savedBy === uid() && !!s.savedQuizId;
    return !s.savedQuizId && isHost() && touched(s);         // savedQuizId mà không có savedBy = bản "Lưu đề" kiểu cũ — để yên
}
function scheduleAutoSave() {
    const s = room.session;
    const sid = s?.startedAtMs ? String(s.startedAtMs) : '';
    if (sid !== auto.sid) { auto.sid = sid; auto.sig = ''; auto.fail = false; auto.at = 0; }       // phiên mới
    paintSaveBtns();
    if (!autoMine(s)) return;
    clearTimeout(auto.t);
    if (!auto.first) auto.first = Date.now();
    auto.t = setTimeout(() => autoSaveNow(), Math.max(0, Math.min(6000, auto.first + 30000 - Date.now())));
}
async function autoSaveNow(force = false) {
    clearTimeout(auto.t);
    auto.t = 0; auto.first = 0;
    const s = room.session;
    if (auto.busy || !(force ? s?.savedBy === uid() && s.savedQuizId : autoMine(s))) return;
    const questions = libraryQuestions();
    const sig = JSON.stringify(questions);
    if (sig === auto.sig && !force) return;
    auto.busy = true;
    try {
        if (s.savedBy === uid() && s.savedQuizId) {
            // contentRevision: ghi câu hỏi phải bỏ con trỏ revision (firestore.rules; máy chủ phát hành lại — features/quiz/quiz-fresh.js)
            await updateDoc(doc(db, 'quiz_sets', s.savedQuizId), { questions, questionCount: questions.length, updatedAt: serverTimestamp(), contentRevision: deleteField() });
        } else {
            const id = `r_${String(room.roomId).replace(/[^\w-]/g, '_')}_${s.startedAtMs || Date.now()}`;
            const title = saveTitle();
            await setDoc(doc(db, 'quiz_sets', id), {
                questions, questionCount: questions.length, userId: uid(), title,
                createdAt: serverTimestamp(), updatedAt: serverTimestamp(), isPublic: false, folderId: null,
                copiedFrom: s.sourceQuizId || null,     // luật copyAllowed
            });
            await updateDoc(refs.session(), { savedQuizId: id, savedBy: uid(), savedTitle: title }).catch(() => {});
            showToast('💾 Đang tự lưu vào thư viện của bạn.', 'success', 2600);
        }
        auto.sig = sig;
        auto.at = Date.now();
    } catch (err) {
        console.warn('Tự lưu bộ đề lỗi:', err);
        auto.fail = true;          // quá 1 MiB / mất quyền (bộ đề của người khác)… — thôi tự lưu phiên này, báo một lần
        showToast('Không tự lưu được bộ đề (đề quá nặng hoặc không phải bộ đề của bạn). Bấm Lưu đề để lưu bản mới.', 'warning', 4200);
    } finally {
        auto.busy = false;
        paintSaveBtns();
    }
}
const hhmm = (t) => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
function paintSaveBtns() {
    const s = room.session;
    const mine = s?.savedBy === uid() && s?.savedQuizId;
    const sub = el('host-save')?.querySelector('small');
    if (sub) sub.textContent = mine ? `"${s.savedTitle || 'bộ đề'}" · ${auto.at ? 'lưu lúc ' + hhmm(auto.at) : 'đang tự cập nhật'}`
        : s?.savedBy ? 'đang tự lưu ở máy người khác — bấm để lưu bản của bạn' : 'bản mới kèm giải thích của nhóm';
    const b = el('host-autosave');
    if (b) {
        const on = autoOn();
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', String(on));
        const small = b.querySelector('small');
        if (small) small.textContent = !on ? 'tắt — chỉ lưu khi bấm Lưu đề' : auto.fail ? 'tạm dừng (lỗi) — bấm Lưu đề' : 'bật · nhóm chốt / sửa là bộ đề tự cập nhật';
    }
}
// Lời giải của máy (file): xoá hết / lấy lại cho cả đề. Chữ nhóm đã viết hoặc đã sửa vẫn giữ nguyên; bộ đề gốc không bị đụng.
const hasFileExp = (s) => (s?.questions || []).some(q => q.explanation || q.explain || q.optionExplanations?.some(Boolean) || q.expanded || q.note || q.reasoning);
function setFileExpOff(off) {
    updateDoc(refs.session(), { fileExpOff: off }).then(() => off && showUndo('Đã xoá hết lời giải của máy', () => setFileExpOff(false), 8000))
        .catch(() => showToast('Chưa xoá được — thử lại nhé.', 'error'));
}
function paintFileExp() {
    const s = room.session, off = !!s?.fileExpOff;
    document.querySelectorAll('[data-fileexp]').forEach(b => {
        b.hidden = !s || !isHost() || !hasFileExp(s);
        b.querySelector('span').textContent = off ? 'Lấy lại lời giải máy' : 'Xoá lời giải máy';
    });
}
subscribe(paintFileExp);
document.addEventListener('click', (e) => { if (e.target.closest('[data-fileexp]')) setFileExpOff(!room.session?.fileExpOff); });
function toggleAutoSave() {
    const on = !autoOn();
    try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch (e) {}
    auto.fail = false;
    showToast(on ? '💾 Bật tự lưu: nhóm chốt / sửa tới đâu, bộ đề trong thư viện cập nhật tới đó.' : 'Đã tắt tự lưu bộ đề.', 'info', 2400);
    scheduleAutoSave();
}
subscribe(scheduleAutoSave);
// Ẩn app / rời trang giữa lúc đang chờ: lưu ngay (phòng dùng bộ nhớ tạm của Firestore — lệnh chưa gửi là mất theo trang)
const flushAuto = () => { if (auto.t) autoSaveNow(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) flushAuto(); });
window.addEventListener('pagehide', flushAuto);

// ---------- Dán đề (trắc nghiệm / tự luận) — không cần file Excel ----------
// mode 'lobby' = dùng làm đề mới cho phòng · 'append' = nối vào cuối phiên đang chạy
let pasteMode = 'lobby';
let pasted = [];
// Bộ đọc đề dán (room-paste.js + quiz-autofix.js ~28KB) chỉ nạp khi mở hộp
let parseQuizText = null, pasteLib = null;
const loadPaste = () => (pasteLib ||= import('./room-paste.js').then(m => { parseQuizText = m.parseQuizText; })
    .catch((e) => { pasteLib = null; throw e; }));
function openPaste(mode = 'lobby') {
    pasteMode = mode;
    el('paste-head').textContent = mode === 'append' ? 'Thêm câu vào phiên đang làm' : 'Dán đề trắc nghiệm / tự luận';
    el('paste-go').innerHTML = mode === 'append' ? '<i class="fas fa-plus"></i>Thêm vào cuối đề' : '<i class="fas fa-check"></i>Dùng đề này';
    el('paste-name-row')?.classList.toggle('hidden', mode === 'append');
    el('paste-modal').classList.remove('hidden');
    loadPaste().then(paintPaste).catch(() => showToast('Không tải được bộ đọc đề — kiểm tra mạng.', 'error'));
    setTimeout(() => el('paste-text')?.focus(), 60);
}
function paintPaste() {
    if (!parseQuizText) return;
    pasted = parseQuizText(el('paste-text')?.value || '');
    const box = el('paste-preview');
    el('paste-go').disabled = !pasted.length;
    if (!pasted.length) { box.innerHTML = '<p class="rm-hint">Chưa nhận ra câu nào — dán đề vào ô trên.</p>'; return; }
    const letter = (k) => String.fromCharCode(65 + k);
    const essays = pasted.filter(isEssay).length;
    box.innerHTML = `<p class="rm-paste-sum"><b>${pasted.length} câu</b> · ${pasted.length - essays} trắc nghiệm · ${essays} tự luận</p>
        <ol class="rm-paste-list">${pasted.slice(0, 30).map((q, k) => `<li>
            <span class="rm-chip ${isEssay(q) ? 'lav' : ''}">${isEssay(q) ? 'tự luận' : `${q.answers.length} phương án${typeof q.correctAnswerIndex === 'number' ? ' · ĐA ' + (q.correctAnswerIndexes || [q.correctAnswerIndex]).map(letter).join(',') : ''}`}</span>
            <span class="truncate">${k + 1}. ${escapeHtml(String(q.question).replace(/<[^>]*>/g, ' ').slice(0, 110))}</span></li>`).join('')}</ol>
        ${pasted.length > 30 ? `<p class="rm-hint">… và ${pasted.length - 30} câu nữa</p>` : ''}`;
}
function usePasted() {
    paintPaste();                         // đọc lại ngay — gõ/xoá rồi bấm liền thì kết quả 220ms trước đã cũ
    const questions = pasted;
    if (!canControl() || !questions.length) return;
    el('paste-modal').classList.add('hidden');
    el('paste-text').value = '';
    if (pasteMode === 'append' && hasSession()) return void appendQuestions(questions);
    const d = new Date();
    const title = String(el('paste-name')?.value || '').trim() || `Đề dán ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')} ${d.toLocaleDateString('vi-VN')}`;
    el('paste-name').value = '';
    pickSeq++;
    fresh = null;
    draft = { questions, title, fromLibrary: false };
    showDraft(title, questions);
    publishNext();
    renderLobby();
    showToast(`Đã nhận ${questions.length} câu. Bấm "Bắt đầu cho cả phòng" nhé!`, 'success');
}

// ---------- Phím tắt ----------
function onKey(e) {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (!hasSession() || room.session.ended) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;              // Ctrl+S / Ctrl+N / Alt+← là của trình duyệt
    const s = room.session;
    if (/^[1-9]$/.test(e.key)) { answerCurrent(Number(e.key) - 1); return; }
    if (/^[a-dA-D]$/.test(e.key) && !e.ctrlKey && !e.metaKey) {
        const idx = e.key.toLowerCase().charCodeAt(0) - 97;
        if (canControl() && e.shiftKey) chot(String(idx));
        else answerCurrent(idx);
        return;
    }
    // Mũi tên: đi câu của RIÊNG mình. Shift + mũi tên (chủ trì): dời câu cả phòng đang bàn.
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const step = e.key === 'ArrowRight' ? 1 : -1;
        if (e.shiftKey && canControl()) { if (!e.repeat) moveGroup(step); }
        else setViewIndex(effectiveIndex() + step);
        return;
    }
    if (!canControl()) return;
    if (e.repeat) return;                                       // giữ phím không được lặp lệnh của chủ trì
    // Space khi TIÊU ĐIỂM BÀN PHÍM đang ở một nút / liên kết / mục menu (vừa Tab tới) là để BẤM nút đó — không được biến thành chốt đáp án
    // (người dùng bàn phím Tab tới 'Câu tiếp' rồi bấm Space từng bị chốt thay vì sang câu). Nút vừa bấm bằng chuột không có :focus-visible nên Space vẫn là chốt nhanh.
    if (e.key === ' ' && t?.matches?.('button, a[href], summary, select, [role=button], [role^=menuitem]') && t.matches(':focus-visible')) return;
    // Space: chốt nhanh; đã chốt rồi (và qua 0,6s để cú nhấn đôi không trượt sang câu khác) thì Space = câu tiếp
    if (e.key === ' ') {
        e.preventDefault();
        if (chosenOf(effectiveIndex()) !== null && Date.now() - lastChotAt > 600) nextQuestion();
        else quickChot();
    }
    else if (e.key.toLowerCase() === 's') showAnswer();
    else if (e.key.toLowerCase() === 'n') nextQuestion();
    else if (e.key.toLowerCase() === 'g' && !e.defaultPrevented) setFocusHere();       // G đang mở bước suy luận (quiz-reasoning.js) thì thôi
    else if (e.key.toLowerCase() === 'l' && !isCoop()) setLocked(!s.locked);
    else if (e.key.toLowerCase() === 't' && !isCoop()) cycleTimer();
}

// ---------- Khởi tạo ----------
export function initQuizControl() {
    const drop = el('upload-quiz-file-area');
    drop?.addEventListener('click', () => el('quizFileInput').click());
    drop?.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('bg-pink-50', 'border-[#FF69B4]'); });
    drop?.addEventListener('dragleave', () => drop.classList.remove('bg-pink-50', 'border-[#FF69B4]'));
    drop?.addEventListener('drop', (e) => {
        e.preventDefault();
        drop.classList.remove('bg-pink-50', 'border-[#FF69B4]');
        if (!canControl()) return;
        const f = [...(e.dataTransfer?.files || [])].find(x => /\.(xlsx|xls|csv)$/i.test(x.name));
        if (f) handleQuizFile(f);
        else showToast('Chỉ nhận file đề Excel / CSV.', 'warning');
    });
    el('quizFileInput')?.addEventListener('change', (e) => handleQuizFile(e.target.files[0]));
    const libBtn = el('library-quiz-btn');
    libBtn?.addEventListener('click', toggleLibraryList);
    // Rê chuột tới nút là làm tươi danh sách luôn — bấm xuống là đã có
    ['pointerenter', 'focus'].forEach(t => libBtn?.addEventListener(t, () => refreshLibrary()));
    ['library-quiz-list', 'recent-quizzes'].forEach(id => {
        const box = el(id);
        box?.addEventListener('click', (e) => {
            if (e.target.closest('[data-lib-close]')) return closeLib();
            const f = e.target.closest('[data-lib-folder]');
            if (f) { libFolder = f.dataset.libFolder; libSel = 0; paintLibrary(); return; }
            const b = e.target.closest('[data-quiz]');
            if (b) pickFromLibrary(b.dataset.quiz);
        });
        box?.addEventListener('pointerover', (e) => intent(e.target.closest('[data-quiz]')?.dataset.quiz));
        box?.addEventListener('pointerdown', (e) => intent(e.target.closest('[data-quiz]')?.dataset.quiz, true));
        box?.addEventListener('pointerleave', () => intent(null));
    });
    el('library-quiz-list')?.addEventListener('input', (e) => { if (e.target.id === 'lib-search') { libSel = 0; paintLibrary(); } });
    el('library-quiz-list')?.addEventListener('keydown', (e) => { if (e.target.id === 'lib-search') onLibKey(e); });
    window.addEventListener('room:pick-quiz', (e) => { if (canControl() && e.detail) pickFromLibrary(e.detail); });
    renderRecent();

    // Cấu hình nhanh + khôi phục cấu hình của lần trước
    try { const pr = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null'); if (pr) applyForm(pr); } catch (e) {}
    paintPresets();
    el('setup-presets')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-preset]');
        if (!b) return;
        applyForm(PRESETS[b.dataset.preset]);
        showToast(`Đã chọn "${PRESETS[b.dataset.preset].label}" — vẫn chỉnh tay được ở dưới.`, 'info', 1800);
    });
    el('lobby-host-setup')?.addEventListener('change', paintPresets);

    // Kéo file đề thả vào BẤT KỲ đâu trên sảnh (chủ trì, chưa có phiên)
    const dropAll = el('drop-all');
    const isQuizFile = (dt) => [...(dt?.items || [])].some(it => it.kind === 'file' && !String(it.type).startsWith('image/'));
    let dragDepth = 0;
    const canDrop = () => canControl() && !hasSession() && !el('stage-quiz')?.classList.contains('hidden');
    document.addEventListener('dragenter', (e) => {
        if (!canDrop() || !isQuizFile(e.dataTransfer)) return;
        dragDepth++;
        dropAll?.classList.remove('hidden');
    });
    document.addEventListener('dragleave', () => {
        if (dragDepth && --dragDepth === 0) dropAll?.classList.add('hidden');
    });
    document.addEventListener('dragover', (e) => { if (!dropAll?.classList.contains('hidden')) e.preventDefault(); });
    document.addEventListener('drop', (e) => {
        if (dropAll?.classList.contains('hidden')) return;
        e.preventDefault();
        dragDepth = 0;
        dropAll.classList.add('hidden');
        const f = [...(e.dataTransfer?.files || [])].find(x => /\.(xlsx|xls|csv)$/i.test(x.name));
        if (f) handleQuizFile(f);
        else showToast('Chỉ nhận file đề Excel / CSV.', 'warning');
    });
    el('start-quiz-collaboration-btn')?.addEventListener('click', () => startSession());
    el('paste-quiz-btn')?.addEventListener('click', () => openPaste('lobby'));
    el('host-add')?.addEventListener('click', () => openPaste('append'));
    const pm = el('paste-modal');
    pm?.addEventListener('click', (e) => { if (e.target === pm || e.target.closest('[data-close-paste]')) pm.classList.add('hidden'); });
    pm?.addEventListener('keydown', (e) => { if (e.key === 'Escape') pm.classList.add('hidden'); });
    let pasteTimer = null;
    el('paste-text')?.addEventListener('input', () => { clearTimeout(pasteTimer); pasteTimer = setTimeout(paintPaste, 220); });
    el('paste-go')?.addEventListener('click', usePasted);
    el('download-quiz-template-btn')?.addEventListener('click', () => {
        const a = document.createElement('a');
        a.href = '../../assets/quiz-template.xlsx';
        a.download = 'quiz-template.xlsx';
        a.click();
    });

    // 3 quyền của chủ trì + vài nút phụ
    initHostMore();
    el('host-show')?.addEventListener('click', showAnswer);
    el('host-next')?.addEventListener('click', nextQuestion);
    el('host-focus')?.addEventListener('click', setFocusHere);
    el('host-lock')?.addEventListener('click', () => setLocked(!room.session?.locked));
    el('host-minutes')?.addEventListener('click', openMinutes);
    el('host-talk')?.addEventListener('click', cycleTalk);
    // Nút Chốt: bấm = chốt nhanh theo mặc định; GIỮ ~0,45s / chuột phải / Shift+bấm = bảng chọn cách chốt (bản 58)
    const lockBtn = el('host-lock-answer');
    if (lockBtn) {
        let lp = 0, fired = false, px = 0, py = 0;
        const clear = () => { clearTimeout(lp); lp = 0; };
        lockBtn.addEventListener('pointerdown', (e) => {
            fired = false;
            if (e.button) return;
            px = e.clientX; py = e.clientY;
            clear();
            lp = setTimeout(() => { lp = 0; fired = true; haptic(14); openChotMenu(); }, 450);
        });
        lockBtn.addEventListener('pointermove', (e) => { if (lp && Math.hypot(e.clientX - px, e.clientY - py) > 10) clear(); });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => lockBtn.addEventListener(t, clear));
        lockBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); openChotMenu(); });
        lockBtn.addEventListener('click', (e) => {
            if (fired) { fired = false; return; }                                  // cú click sau khi giữ là của việc giữ
            const menu = el('chot-menu');
            if (menu && !menu.classList.contains('hidden')) return void menu.classList.add('hidden');   // bảng đang mở: bấm nút = đóng
            if (e.shiftKey) return openChotMenu();
            quickChot();
        });
    }
    el('chot-menu')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-chot]');
        if (!b) return;
        // Bật/tắt "cũng chấp nhận" thì giữ menu mở để tích tiếp ý khác. Chặn nổi bọt: menu vẽ lại
        // (microtask) trước bộ "bấm ra ngoài thì đóng" -> nút vừa bấm đã rời DOM, tưởng bấm ngoài.
        if (b.dataset.chot.startsWith('also:')) {
            e.stopPropagation();
            return void chot(b.dataset.chot, { manual: true }).then(() => { el('chot-menu').innerHTML = chotMenuHtml(); });
        }
        el('chot-menu').classList.add('hidden');
        chot(b.dataset.chot, { manual: true });                  // chọn tay -> nhớ cách này cho nút Chốt nhanh
    });
    document.addEventListener('click', (e) => {
        if (!e.target.closest('#chot-menu') && !e.target.closest('#host-lock-answer')) el('chot-menu')?.classList.add('hidden');
    });
    el('host-timer')?.addEventListener('click', cycleTimer);
    el('host-save')?.addEventListener('click', saveToLibrary);
    el('host-autosave')?.addEventListener('click', toggleAutoSave);
    const autoSave = el('host-autosave');
    if (autoSave && !el('host-allow-5050')) {
        const toggle = autoSave.cloneNode(false);
        toggle.id = 'host-allow-5050';
        toggle.innerHTML = '<i class="fas fa-scissors"></i><span>50:50</span><small>mỗi người 1 lần/câu, chỉ mình thấy</small>';
        toggle.title = 'Cho cả phòng dùng 50:50 (bấm để bật/tắt)';
        toggle.addEventListener('click', () => setAllow5050(room.session?.allow5050 !== true));
        autoSave.after(toggle);
    }
    el('host-end')?.addEventListener('click', endSession);
    el('host-hands')?.addEventListener('click', () => window.dispatchEvent(new CustomEvent('room:panel', { detail: 'members' })));
    el('host-mode-btn')?.addEventListener('click', async () => {
        const next = isCoop() ? 'lead' : 'coop';
        await updateDoc(refs.session(), {
            mode: next,
            locked: false,
            ...(next === 'coop' ? { deadline: null, timerSec: 0, freeRoam: true } : {}),
        }).catch(() => {});
        showToast(next === 'coop'
            ? 'Chuyển sang "Cùng làm": mỗi người tự đi một nhịp, bạn chỉ chốt đáp án.'
            : 'Chuyển sang "Cầm trịch": cả phòng bám theo câu của bạn.', 'info');
    });

    el('quiz-result')?.addEventListener('click', (e) => {
        if (e.target.closest('#result-minutes-btn')) openMinutes();
        else if (e.target.closest('#result-save-btn')) saveToLibrary();
        else if (e.target.closest('#result-again-btn')) restartSession();
        else if (e.target.closest('#result-close-btn')) closeSession();
    });

    window.addEventListener('room:goto', (e) => gotoQuestion(e.detail));
    document.addEventListener('keydown', onKey);
}

/** Cập nhật nhãn/nút của thanh chủ trì theo trạng thái phiên. */
export function syncHostBar() {
    const s = room.session;
    if (!s) return;
    const allow5050 = el('host-allow-5050');
    if (allow5050) {
        allow5050.classList.toggle('hidden', !isHost());
        allow5050.classList.toggle('is-on', s.allow5050 === true);
        allow5050.setAttribute('aria-pressed', String(s.allow5050 === true));
    }
    const coop = isCoop();
    const i = effectiveIndex();
    const shown = isShown(i);
    const chosen = chosenOf(i);

    // Chế độ "cùng làm": chủ trì KHÔNG khóa nộp, KHÔNG hẹn giờ — chỉ 3 nút chính.
    el('host-lock')?.classList.toggle('hidden', coop);
    el('host-timer')?.classList.toggle('hidden', coop);

    const essay = isEssay(questionAt(i));
    const show = el('host-show');
    if (show) {
        show.classList.toggle('done', shown);
        show.querySelector('span').textContent = essay
            ? (shown ? 'Đã hiện bài giải' : 'Hiện bài giải file')
            : (shown ? 'Đã hiện đáp án' : 'Hiện đáp án');
        show.title = essay ? 'Cho cả phòng xem bài giải gợi ý trong file để đối chiếu với bài làm chung (phím S)' : 'Hiện đáp án tham khảo trong file (phím S)';
    }
    const lockBtn = el('host-lock-answer');
    if (lockBtn) {
        lockBtn.classList.toggle('hidden', essay);
        lockBtn.querySelector('span').textContent = chosen !== null ? `Đã chốt ${acceptedText(i)}`
            : isSplit(i) ? 'Chưa thống nhất' : 'Chốt đáp án';
        // Chữ cái sẽ được chốt khi bấm thẳng nút (chip nhỏ ở góc) + gợi ý trong tooltip
        const d = !essay && chosen === null && !isSplit(i) ? defaultChot(i) : null;
        const L = (ks) => ks.map(k => String.fromCharCode(65 + k)).join('+');
        const chip = lockBtn.querySelector('.rm-chot-def');
        if (chip) chip.textContent = d ? L(d.picks) : '';
        lockBtn.title = chosen !== null || isSplit(i) ? 'Đã chốt — bấm để sửa / bỏ chốt / thêm đáp án đúng'
            : d ? `Bấm: chốt ${L(d.picks)} (theo ${d.why}) · Giữ nút hoặc chuột phải: chọn cách chốt khác · Space = chốt nhanh`
            : 'Chưa có đáp án file hay phiếu rõ ràng — bấm để chọn phương án chốt';
    }

    const lock = el('host-lock');
    if (lock) {
        lock.innerHTML = s.locked
            ? '<i class="fas fa-lock-open"></i><span class="hidden lg:inline">Mở lại</span>'
            : '<i class="fas fa-lock"></i><span class="hidden lg:inline">Khóa</span>';
    }
    const tl = el('host-timer-label');
    if (tl) tl.textContent = s.timerSec ? `${s.timerSec}s` : 'Tắt';

    const mode = el('host-mode');
    if (mode) mode.textContent = coop ? 'Cùng làm' : 'Cầm trịch';
    const next = el('host-next');
    if (next) {
        // Bản 77: nút ghi rõ câu sẽ tới; câu cuối -> Tổng kết; số bạn online chưa chọn hiện thành chấm số (chưa chốt mới đếm)
        const last = currentIndex() >= (s.questions?.length || 1) - 1;
        const wait = (last || chosenOf(currentIndex()) !== null) ? 0
            : room.members.filter(m => m.uid !== uid() && isOnline(m) && typeof answerOf(m, currentIndex())?.i !== 'number').length;
        const html = last
            ? '<span>Tổng kết</span><i class="fas fa-flag-checkered"></i>'
            : `<span>Câu ${currentIndex() + 2}</span><i class="fas fa-arrow-right"></i>${wait ? `<b class="rm-next-wait">${wait}</b>` : ''}`;
        if (next.__h !== html) { next.__h = html; next.innerHTML = html; }
        next.disabled = false;
        next.title = last ? 'Kết thúc và xem tổng kết' : `Sang câu ${currentIndex() + 2} cho cả phòng (phím N)${wait ? ` · ${wait} bạn chưa chọn` : ''}`;
    }
    const focus = el('host-focus');
    if (focus) focus.classList.toggle('hidden', i === currentIndex());
    paintCoach(coachOf(i, essay, shown, chosen));
}

// ---------- Gợi ý bước tiếp theo cho chủ trì (bản 32) ----------
// Nút NÊN bấm lúc này sáng vòng nhịp thở + bong bóng nhắc (mỗi bước chỉ nhắc 1 lần, 7 giây).
// Không tự làm gì thay chủ trì — chỉ chỉ đường.
function coachOf(i, essay, shown, chosen) {
    const s = room.session;
    if (!s || s.ended) return null;
    if (chosen !== null || isSplit(i) || (essay && shown)) {
        if (i !== currentIndex()) return null;
        return currentIndex() >= (s.questions?.length || 1) - 1
            ? { id: 'host-end', tip: 'Câu cuối xong rồi — tổng kết thôi 🎉' }
            : { id: 'host-next', tip: 'Đã chốt — sang câu tiếp nhé ➜' };
    }
    if (essay) return doneOf(null, i) ? { id: 'host-show', tip: 'Có bài làm chung rồi — mở bài giải file để đối chiếu?' } : null;
    if (slowOf(i).length) return null;              // có bạn xin "⏳ đợi mình" -> khỏi giục chốt
    const on = room.members.filter(isOnline);
    const n = on.filter(m => typeof answerOf(m, i)?.i === 'number').length;
    if (!n || n < on.length) return null;
    const all = n > 1 ? `Cả ${n} bạn chọn xong` : 'Đã có phiếu';
    return !shown && refIdxOf(questionAt(i)) !== null
        ? { id: 'host-show', tip: `${all} — lật đáp án file để bàn?` }
        : { id: 'host-lock-answer', tip: `${shown ? 'Bàn xong' : all} — chốt đáp án thôi ✨` };
}
// Bản 45: popover "Công cụ" của thanh chủ trì (máy tính). Đóng ở pha CAPTURE trước khi nút bên trong chạy
// -> menu Trò chơi / hộp dán đề mở ra không bị popover đè; nút bật/tắt (.is-keep) thì không có trong popover.
function initHostMore() {
    const btn = el('host-more-btn');
    const pop = el('host-more');
    if (!btn || !pop) return;
    const set = (on) => { pop.classList.toggle('is-open', on); document.body.classList.toggle('rm-host-more-open', on); btn.setAttribute('aria-expanded', String(on)); btn.classList.toggle('on', on); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); set(!pop.classList.contains('is-open')); });
    pop.addEventListener('click', (e) => { if (e.target.closest('button')) set(false); }, true);
    document.addEventListener('click', (e) => { if (!e.target.closest('#host-more, #host-more-btn')) set(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop.classList.contains('is-open')) set(false); });
}

// Bản 46: máy tính ≥1024px thanh chủ trì là CỘT DỌC ở hông trái (CSS) -> bong bóng / menu mở sang PHẢI nút
// Thanh dọc bên trái chỉ còn ở nấc Vừa / Tối đa / Cốt lõi; bản đầy đủ và Cực hạn: thanh nằm đáy -> menu mở lên trên
export const hostSide = () => window.matchMedia('(min-width: 1024px)').matches && document.documentElement.classList.contains('ui-min') && !isMono();

let coachKey = '';
let coachTimer = 0;
function paintCoach(c) {
    ['host-show', 'host-lock-answer', 'host-next', 'host-end'].forEach(id => el(id)?.classList.toggle('is-suggest', c?.id === id));
    // Nút được gợi ý nằm trong popover "Công cụ" (Kết thúc) -> nhấp nháy nút Công cụ thay nó
    const shown = (n) => !!n && n.getClientRects().length > 0;
    el('host-more-btn')?.classList.toggle('is-suggest', !!c && !shown(el(c.id)));
    document.querySelector('.rm-dock-btn[data-m="host"]')?.classList.toggle('has-coach', !!c);
    const key = c ? `${effectiveIndex()}:${c.id}` : '';
    if (key === coachKey) return;
    coachKey = key;
    let tip = el('host-coach');
    clearTimeout(coachTimer);
    tip?.classList.remove('is-on');
    const bar = el('host-bar');
    const stage = el('stage');
    if (!c || !bar || !stage || bar.classList.contains('hidden') || !window.matchMedia('(min-width: 768px)').matches) return;
    if (!tip) {
        tip = document.createElement('div');
        tip.id = 'host-coach';
        tip.className = 'rm-coach';
        tip.setAttribute('role', 'status');
        stage.appendChild(tip);
    }
    tip.textContent = c.tip;
    // Đặt ngay trên viên chủ trì (viên có thể bị JS dời tâm khi mở sổ tay rộng, hoặc 2 hàng)
    const sr = stage.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    // Mũi bong bóng chỉ ĐÚNG nút được gợi ý (trước chỉ giữa cả thanh — thanh dài là lệch hẳn)
    const target = [el(c.id), el('host-more-btn')].find(n => n && n.getClientRects().length) || bar;
    const tr = target.getBoundingClientRect();
    // kẹp trong khung sân khấu (nút ở sát mép thì bong bóng khỏi tràn ra ngoài)
    const side = hostSide();
    tip.classList.toggle('is-side', side);
    if (side) {
        tip.style.left = Math.round(tr.right - sr.left + 14) + 'px';
        tip.style.top = Math.round(tr.top + tr.height / 2 - sr.top) + 'px';
        tip.style.bottom = 'auto';
    } else {
        const half = tip.offsetWidth / 2 + 8;
        tip.style.left = Math.round(Math.min(sr.width - half, Math.max(half, tr.left + tr.width / 2 - sr.left))) + 'px';
        tip.style.top = 'auto';
        tip.style.bottom = Math.round(sr.bottom - br.top + 10) + 'px';
    }
    void tip.offsetWidth;
    tip.classList.add('is-on');
    coachTimer = setTimeout(() => tip.classList.remove('is-on'), 4500);      // bản 73: bong bóng nằm đè đầu đề ở màn 1024–1366 -> hiện ngắn hơn (nút vẫn có viền tĩnh)
}
