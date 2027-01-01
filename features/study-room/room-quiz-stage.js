// room-quiz-stage.js — sân khấu câu hỏi.
// Tinh thần: một nhóm bạn cùng làm đề, mỗi người một máy.
//  · Ai cũng tự đi câu của mình, tự chọn đáp án, và AI CŨNG SỬA ĐƯỢC giải thích /
//    nội dung câu hỏi (chủ trì gõ không kịp thì người khác đỡ).
//  · Chủ trì chỉ hơn ở 3 nút: Hiện đáp án · Chốt đáp án · Câu tiếp (+ lưu đề, kết thúc).
//  · Đáp án trong file chỉ là THAM KHẢO: chỉ hiện khi chủ trì bấm "Hiện đáp án".
import { updateDoc } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { parseMarkdown, renderMath, stripOptionLabels, triggerConfetti } from '../quiz/quiz-helpers.js';
import {
    room, refs, uid, canControl, hasSession, optsOf, refIdxOf, chosenOf, isAnnounced, isShown, isBlind, setState,
    answerOf, flagOf, readyOf, unclearOf, currentIndex, isCoop, canRoam,
    questionAt, editOf, issueOf, editorOf, noteAuthorOf, whyOf, dissentOf, talkUntil, prevVoteOf,
    isEssay, doneOf, doneCount, isAccepted, isSplit, acceptedText, acceptedOf, argsOf,
    caseKeyAt, caseEditAt, caseByAt, talkOpen, partsOf,
    writePresence, studyQuizId,
} from './room-state.js';
import { showToast, showConfirm } from '../../core/utils.js';
import { escapeHtml, shortName, toggle, avatarStack, avatarHtml, forget, setText, setHtml, setVar, isMono, isBare } from './room-ui.js';
import { renderRankPanel, renderResults, questionStats, toggleAllStats } from './room-scoreboard.js';
import { MARK_REASONS, getNote, setNote, getMark, setMark } from './room-study.js';
import { renderRich, currentEditKey, renderRichMath, sanitizeHtml, isBlank } from './room-editor.js';
import { chatCountFor, openDiscussion, questionMsgs } from './room-chat.js';
import { beep, haptic, jumpToUnanswered, autoNextOn, ensureConfetti, followOn } from './room-boost.js';
import { isOnline } from './room-members.js';
import { elimsOf, saveExp, storedExp } from './room-reason.js';
import { renderGameBar, downloadMyNotes } from './room-game.js';
import { sessionWrite, memberWrite } from './room-texts.js';
import { sidOf } from './room-texts-core.js';
import { renderAnswerHub, initAnswerHub, renderOptionTalk, unreadQs, openAsksOf, renderNotebook, renderAllNotes, focusHub } from './room-answer.js';
import { initScrollHold, resetScrollHold } from './room-scrollhold.js';
import { paintThinking } from './room-thinking.js';
import { stageRendered } from './room-personal.js';
import { flowRendered, flowLeft } from './room-flow.js';

let viewIndex = null;            // câu MÌNH đang xem
let lastFocus = null;
let lastAnnounceKey = '';
let mapFilter = 'all';           // bộ lọc của bản đồ câu
let raceOff = false;             // ẩn đường đua (nhớ theo máy)
const popped = new Set();        // câu nào đã bắn hiệu ứng điểm rồi
const annSeen = new Map();       // câu -> đã chốt chưa ở lần vẽ trước: "vừa chốt" thì đóng dấu ĐÚNG/SAI một lần (bản 32)
const pickSeen = new Map();      // câu -> ô mình chọn ở lần vẽ trước: VỪA chọn thì ô nảy + dán băng keo một lần (bản 34)
let pickFx = null;               // { i, k, until }: giữ hiệu ứng qua lần vẽ lại khi máy chủ xác nhận (tới gần như tức thì)
const voteSeen = new Map();      // `${câu}:${ô}` -> [số phiếu, %] lần vẽ trước: thanh % chạy tiếp từ chỗ cũ, ô có phiếu mới nảy lên
let saveTimers = {};
let lastTypingPing = 0;
let editingOpt = null;      // đang sửa chữ của phương án thứ mấy
let lastScreen = '';        // sảnh chờ / làm bài / tổng kết — để bật hoạt ảnh vào màn
let lastRenderIndex = null; // câu vừa vẽ, dùng để biết trượt sang trái hay phải
let restoredIndex = false;  // đã khôi phục câu đang xem lần vào trước chưa
let firstLive = true;       // lần vẽ đầu: câu đã chốt sẵn thì đừng bắn pháo/âm thanh
let talkNew = new Set();    // câu có bàn luận mới chưa đọc (room-answer.js · unreadQs)

// Đáp án vừa bấm, chưa thấy máy chủ xác nhận -> sơn ngay tại máy mình cho khỏi trễ.
const optimistic = Object.create(null);

// Chống vẽ lại vô ích: nhịp tim 30s, chat, reaction... đều bắn snapshot, trước đây
// mỗi snapshot là vẽ lại CẢ màn (kể cả KaTeX) nên bấm gì cũng thấy khựng.
const sigs = Object.create(null);
function changed(key, value) {
    const sig = JSON.stringify(value);
    if (sigs[key] === sig) return false;
    sigs[key] = sig;
    return true;
}
export function resetRenderCache() { for (const k in sigs) delete sigs[k]; }
/** Vẽ lại ô đáp án ngay (vd. vừa rời ô gõ trong khay — số phiếu có thể đã đổi trong lúc gõ). */
export function repaintOptions() { delete sigs.live; delete sigs.opts; renderLive(); }

const el = (id) => document.getElementById(id);
const debounce = (key, fn, ms = 600) => { clearTimeout(saveTimers[key]); saveTimers[key] = setTimeout(fn, ms); };
const L = (k) => String.fromCharCode(65 + k);

export const effectiveIndex = () => {
    const total = room.session?.questions?.length || 1;
    if (viewIndex !== null) return Math.max(0, Math.min(viewIndex, total - 1));
    return currentIndex();
};
// Bản 70: giữ phím mũi tên / lướt qua nhiều câu không còn ghi "cursor" mỗi bước (mỗi lần ghi = 1 lượt đọc ở MỌI máy): chỉ ghi câu dừng lại cuối cùng.
let cursorT = 0, movedSelf = false, adoptCursor = false;
// Câu đang xem nhớ theo NGƯỜI chứ không theo máy: doc hiện diện p_<uid> (cursor + cs = định danh phiên) là chỗ MỌI máy của cùng tài khoản
// ghi vào, nên mở phòng ở máy khác / trang khác quay lại là về đúng câu đang làm. localStorage chỉ là dự phòng khi doc chưa về.
// cs chống lấy nhầm câu của phiên trước (startSession chỉ trả cursor về 0 cho người đang trong phòng lúc mở đề).
const writeCursor = (i) => writePresence({ cursor: i, cs: sidOf(room.curRaw) });
const myCursor = () => {
    const p = room.presence?.[uid()];
    return p?.cs && p.cs === sidOf(room.curRaw) && typeof p.cursor === 'number' ? p.cursor : null;
};
const localCursor = () => {
    try {
        const v = JSON.parse(localStorage.getItem('roomQ_' + room.roomId));
        return typeof v === 'number' ? v : (v?.s === sidOf(room.curRaw) ? v.i : null);     // số trơn = bản cũ chưa kèm phiên
    } catch (e) { return null; }
};
const flushCursor = () => { if (!cursorT) return; clearTimeout(cursorT); cursorT = 0; writeCursor(effectiveIndex()); };
document.addEventListener('visibilitychange', () => { if (document.hidden) flushCursor(); });     // ẩn app / sang trang khác giữa 500ms chờ
window.addEventListener('pagehide', flushCursor);
export const setViewIndex = (i) => {
    const total = room.session?.questions?.length || 1;
    viewIndex = Math.max(0, Math.min(i, total - 1));
    movedSelf = true;
    try { localStorage.setItem('roomQ_' + room.roomId, JSON.stringify({ i: viewIndex, s: sidOf(room.curRaw) })); } catch (e) {}
    clearTimeout(cursorT);
    cursorT = setTimeout(() => { cursorT = 0; writeCursor(effectiveIndex()); }, 500);
    renderQuiz();
};
export const followHost = () => { viewIndex = null; movedSelf = true; renderQuiz(); };
// Chip "Nhóm ở câu N" nhún một nhịp khi nhóm sang câu mà mình đang ở câu khác (chip được renderLive hiện ngay sau đó)
let pingT = 0;
function pingFocusChip() {
    const fc = el('focus-chip');
    if (!fc) return;
    fc.classList.remove('is-ping'); void fc.offsetWidth; fc.classList.add('is-ping');
    clearTimeout(pingT); pingT = setTimeout(() => fc.classList.remove('is-ping'), 1800);
}
// Lúc câu CẢ PHÒNG đang bàn đổi lần gần nhất (bất kể ai đổi) — nút "Câu tiếp" của chủ trì dựa vào đây để KHÔNG nhảy đôi
let focusAt = 0;
export const focusChangedAt = () => focusAt;

export const raceHidden = () => raceOff;
/** Bật/tắt dải tiến độ nhóm. Phải đi qua đây, vì renderRace() vẽ lại theo biến raceOff. */
export function toggleRace(force) {
    raceOff = force === undefined ? !raceOff : !!force;
    try { localStorage.setItem('roomRaceOff', raceOff ? '1' : '0'); } catch (e) {}
    renderRace();
}
/** extra.by = { id, n }: đổi phiếu nhờ một lập luận / lý do (nút 🔄 Theo trong khay bàn luận). */
export const answerCurrent = (idx, extra) => submitAnswer(effectiveIndex(), idx, extra);

const myMember = () => room.members.find(m => m.uid === uid());
const explainerOf = (i) => room.session?.explainer?.['q' + i] || null;
const diffOf = (m, i) => m?.diff?.['q' + i] || null;
const startOf = (i) => room.session?.qStarts?.['q' + i] || 0;
const myAnswer = (i) => {
    const server = answerOf(myMember(), i);
    const local = optimistic['q' + i];
    if (!local || local.sid !== sidOf(room.curRaw)) return server;      // phiếu chờ của phiên trước không được lọt sang phiên mới
    if (server && server.i === local.i) { delete optimistic['q' + i]; return server; }
    return { ...server, ...local };
};
// Bản 77: hết giờ câu nhóm đang bàn là khoá luôn ở MỌI máy (giờ đã đồng bộ theo máy chủ) — trước đây chỉ khoá khi máy chủ trì
// kịp ghi locked, chủ trì rớt mạng / để tab chạy nền là cả phòng vẫn nộp sau giờ.
export const timeUp = (i = currentIndex()) => !isCoop() && i === currentIndex() && !!room.session?.deadline && Date.now() > room.session.deadline + 800;
export const canAnswer = (i) => hasSession() && !room.session.ended && !isAnnounced(i) && (isCoop() || (!room.session.locked && !timeUp(i)));

async function submitAnswer(i, idx, extra = {}) {
    if (isEssay(questionAt(i))) return;
    if (!canAnswer(i)) {                    // trước đây chạm vào là im re -> tưởng máy đơ
        if (hasSession() && !room.session.ended && !isAnnounced(i)) showToast(timeUp(i) ? '⏰ Hết giờ câu này rồi.' : '🔒 Chủ trì đang khoá nộp.', 'info', 1600);
        return;
    }
    const cur = myAnswer(i);
    if (cur?.i === idx) return;
    // Đổi ý: giữ dấu vết "từ ý nào sang" (bàn tròn hiện "đổi từ B") — ai thuyết phục được ai.
    // Lý do cũ viết cho ý cũ nên không mang sang.
    const moved = typeof cur?.i === 'number' ? { from: cur.i, n: (cur.n || 0) + 1 } : {};
    // Sơn ngay tại máy mình rồi mới gửi Firestore — không đợi mạng quay về nữa.
    optimistic['q' + i] = { i: idx, at: Date.now(), guess: !!cur?.guess, why: '', ...moved, ...extra, sid: sidOf(room.curRaw) };
    haptic(8);
    beep('tap');
    renderQuiz();
    writeCursor(i);                                     // câu đang ở: doc hiện diện nhỏ (bản 70c), không kèm vào doc đáp án
    const sent = await memberWrite({
        [`answers.q${i}`]: { i: idx, at: Date.now(), guess: !!cur?.guess, ...moved, ...extra },
    }).then(() => true, (err) => {
        console.error('Lỗi gửi đáp án:', err);
        // Ghi hỏng: thu hồi phiếu đang sơn (nếu chưa bị lượt chọn sau thay) để chạm lại là gửi lại
        if (optimistic['q' + i]?.i === idx) { delete optimistic['q' + i]; renderQuiz(); }
        showToast('Chưa gửi được đáp án — chạm lại nhé.', 'error', 2600);
        return false;
    });
    if (!sent) return;

    // Tự nhảy tới câu chưa chọn (chỉ khi bạn được tự đi câu và câu này chưa chốt).
    // Đổi phiếu từ khay bàn luận (🔄 Theo) thì đứng yên — đang đọc dở luồng.
    if (!extra.by && autoNextOn() && canRoam() && !isAnnounced(i) && i === effectiveIndex()) {
        // Kiểm lại LÚC NHẢY: trong lúc chờ mình có thể đã sang câu khác (tự chuyển tay, hoặc "Bám câu nhóm" theo chủ trì bấm Câu tiếp)
        // — nhảy tiếp từ chỗ MỚI là bị lố một câu. Và HỦY nếu mình còn thao tác (chạm, cuộn, gõ: đang đọc khay giải thích, ghi lý do…) —
        // trước đây cứ 550ms là bị kéo đi dù đang đọc dở.
        // Bản 64: một vạch mỏng chạy ở mép trên màn hình suốt thời gian chờ (sắp tự chuyển) — chạm / cuộn / gõ là vạch biến mất và ở lại câu này.
        let held = false;
        const bar = document.createElement('i');
        bar.className = 'rm-autobar';
        bar.setAttribute('aria-hidden', 'true');
        document.body.appendChild(bar);
        const hold = () => { held = true; bar.remove(); };
        const EVS = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
        EVS.forEach(t => window.addEventListener(t, hold, { once: true, passive: true, capture: true }));
        setTimeout(() => {
            EVS.forEach(t => window.removeEventListener(t, hold, true));
            bar.remove();
            if (!held && !isAnnounced(i) && effectiveIndex() === i) jumpToUnanswered({ openOnly: true });
        }, 900);
    }
}

// Báo "tôi đang gõ giải thích câu này" — tối đa 4 giây một lần cho đỡ tốn lượt ghi
function pingTyping(i) {
    if (Date.now() - lastTypingPing < 4000) return;
    lastTypingPing = Date.now();
    updateDoc(refs.session(), {
        [`editing.q${i}`]: { uid: uid(), name: myMember()?.displayName || 'Ai đó', at: Date.now() },
    }).catch(() => {});
}

// ---------- Vẽ chính ----------
let nudgeSeen = Date.now();       // lời nhắc cũ hơn lúc mở trang thì bỏ qua
window.addEventListener('room:clock', (e) => { nudgeSeen += e.detail; });     // đồng hồ chung vừa chỉnh (room-state.js)
export function renderQuiz() {
    const s = room.session;
    const active = hasSession();
    const ended = !!(active && s.ended);
    const nd = myMember()?.nudge;
    if (active && !ended && nd?.at > nudgeSeen && Date.now() - nd.at < 60000) {
        nudgeSeen = nd.at;
        haptic();
        beep('join');
        showToast(`🔔 ${nd.by || 'Chủ trì'} nhắc bạn chọn đáp án câu ${Number(nd.q) + 1}`, 'warning', 5000);
    }

    // Firestore chưa trả phiên đầu tiên -> giữ màn chờ xương cá. Trước đây chỗ này
    // vẽ sảnh chờ trước rồi snapshot về mới đổi sang màn làm bài => nháy một cái.
    if (!room.ready) {
        toggle(el('quiz-boot'), true);
        toggle(el('quiz-lobby'), false);
        toggle(el('quiz-live'), false);
        try { flowLeft(); } catch (e) {}
        toggle(el('quiz-result'), false);
        return;
    }
    toggle(el('quiz-boot'), false);

    // Khôi phục đúng câu đang xem của lần vào trước (chỉ ở kiểu "cùng làm"): doc hiện diện của mình > localStorage máy này.
    // Doc hiện diện đến bằng truy vấn riêng, có thể SAU lần vẽ đầu -> còn chờ (adoptCursor) tới khi nó về hoặc mình tự đi câu.
    if (active && !restoredIndex) {
        restoredIndex = true;
        adoptCursor = isCoop();
        const saved = isCoop() ? (myCursor() ?? localCursor()) : null;
        if (saved > 0 && saved < s.questions.length) viewIndex = saved;
    }
    if (active && adoptCursor) {
        const mine = movedSelf ? null : myCursor();
        if (movedSelf || mine !== null) adoptCursor = false;
        if (mine !== null && mine < s.questions.length && mine !== effectiveIndex()) viewIndex = mine;
    }

    // Hoạt ảnh vào màn: che nốt phần khựng khi đổi giữa sảnh chờ / làm bài / tổng kết
    const screen = ended ? 'result' : active ? 'live' : 'lobby';
    if (screen !== lastScreen) {
        lastScreen = screen;
        const node = el(screen === 'result' ? 'quiz-result' : screen === 'live' ? 'quiz-live' : 'quiz-lobby');
        // Chỉ ép dàn trang (offsetWidth) khi cần CHẠY LẠI hoạt ảnh; lần đầu thêm class là đủ
        if (node?.classList.contains('rm-fade-in')) { node.classList.remove('rm-fade-in'); void node.offsetWidth; }
        node?.classList.add('rm-fade-in');
        if (screen !== 'live') lastRenderIndex = null;
    }

    toggle(el('quiz-lobby'), !active);
    document.body.classList.toggle('rm-in-lobby', !active);        // CSS dùng lớp này thay cho body:has(#quiz-lobby:not(.hidden)) — :has gốc <body> làm cả trang tính lại style sau MỌI thay đổi DOM
    toggle(el('quiz-live'), active && !ended);
    if (!active || ended) { try { flowLeft(); } catch (e) {} }
    toggle(el('quiz-result'), ended);
    toggle(el('host-bar'), active && !ended && canControl());
    toggle(el('lobby-host-setup'), !active && canControl());
    toggle(el('lobby-start-bar'), !active && canControl());
    toggle(el('lobby-waiting'), !active && !canControl());

    const badge = el('session-badge');
    badge?.classList.toggle('sm:flex', active);
    const bt = el('session-badge-text');
    if (bt && active) setText(bt, s.quizTitle || 'Phiên đánh đề');
    const mbt = el('mobile-quiz-title');
    if (mbt && active) setText(mbt, s.quizTitle || 'Phiên đánh đề');

    const pin = el('pinned-note');
    if (pin) {
        // Đã bấm ✕ với ĐÚNG lời ghim này thì thôi; chủ trì ghim câu khác là hiện lại
        pin.classList.toggle('hidden', !s?.pinnedNote || !!s.ended || s.pinnedNote === pinDismissed());      // bản 73: phiên đã kết thúc thì lời ghim của câu hết nghĩa
        const pt = el('pinned-note-text');
        setText(pt, s?.pinnedNote || '');
    }

    if (active && lastFocus !== s.currentQuestionIndex) {
        // chế độ cầm trịch: bám theo chủ trì · chế độ cùng làm: ai bật "Bám câu nhóm đang bàn" cũng tới theo
        // Bản 66: "Bám câu nhóm" không giật màn hình khỏi tay người đang gõ ghi chú / lý do / sửa chữ (mất chỗ đang viết) —
        // lúc đó để nguyên, chip "Nhóm ở câu N" vẫn báo; còn bám thật thì có một dòng nói rõ vừa sang câu mấy.
        // Bản 77: chỉ đưa theo người đang Ở CÂU NHÓM. Ai đã tự đi câu khác thì để yên (trước đây cầm trịch kéo cả phòng về,
        // người đã lỡ sang câu sau bị giật ngược) — chip "Nhóm ở câu N" nhún báo. Ai tự tới trước câu mới thì nối lại nhóm, không giật.
        const editing = !!currentEditKey();
        const cur = s.currentQuestionIndex;
        if (lastFocus !== null && !canControl()) {
            const away = viewIndex !== null && viewIndex !== cur && (isCoop() || viewIndex !== lastFocus);
            if (viewIndex === cur) viewIndex = null;
            else if (editing) { if (viewIndex === null) viewIndex = lastFocus; }      // đang gõ dở: ghim lại câu đang xem
            else if (!away || followOn()) {
                if (away) showToast(`Nhóm vừa sang câu ${cur + 1}`, 'info', 1500);
                viewIndex = null;
            } else {
                pingFocusChip();
                if (!isCoop()) showToast(`Nhóm sang câu ${cur + 1} · bạn vẫn ở câu ${viewIndex + 1}`, 'info', 2200);
            }
        }
        if (lastFocus !== null) focusAt = Date.now();
        lastFocus = s.currentQuestionIndex;
    }
    if (!active) { viewIndex = null; lastFocus = null; }

    // Mục tiêu buổi học ở sảnh chờ — lấy từ doc phòng, ai cũng sửa được
    const goal = document.querySelector('[data-live-edit="goal"]');
    if (goal && currentEditKey() !== 'goal') {
        goal.innerHTML = renderRich(room.roomDoc?.goal || '');
        goal.dataset.empty = goal.textContent.trim() ? '0' : '1';
    }

    renderRankPanel();
    if (ended) return renderResults();
    if (active) renderLive();
}

function renderLive() {
    const s = room.session;
    const i = effectiveIndex();
    const q = questionAt(i);
    if (!q) return;

    // Câu khác có bàn luận mình chưa đọc -> chấm trên dải câu (tin chat câu khác cũng bắn room:chat tới đây)
    talkNew = unreadQs(i);

    // Không có gì liên quan đổi thì thôi, khỏi vẽ. (Nhịp tim / chat / reaction của
    // người khác vẫn bắn snapshot liên tục.)
    // CHỮ KÝ THEO CÂU ĐANG XEM (bản 74): trước đây chữ ký gồm cả `notes`/`answers`/`args`/`cursor` của MỌI câu và MỌI người nên
    // bạn A gõ ghi chú câu 40, bạn B lướt sang câu 12, bạn C chọn đáp án câu 7... đều bắt máy mình dựng lại cả màn câu 1 (3–4 lần/giây
    // khi cả phòng hoạt động) và còn phải JSON.stringify cả cục. Nay chỉ lấy phần liên quan tới câu `i`; thứ thật sự dùng toàn đề thì
    // giữ nguyên: đáp án/cờ CỦA MÌNH (dải câu, "Còn N"), tiến độ từng người (đường đua), con trỏ cả phòng khi bản đồ câu đang mở,
    // ghi chú cả đề khi thẻ "Cả đề" đang mở.
    const qk = 'q' + i;
    const at = (o) => (o && typeof o === 'object' ? o[qk] : undefined);
    const mapOpen = !el('question-map')?.classList.contains('hidden');
    const allOpen = !el('nb-all')?.classList.contains('hidden');
    const meId = uid();
    if (!allOpen && !isBare()) renderAllNotes();          // thẻ "Cả đề" đang ẩn: số ghi chép đổi khi nhóm viết ở CÂU KHÁC (đường nhẹ, tối đa 1,5s/lần) — chữ ký bên dưới không còn thấy ghi chú câu khác
    if (!changed('live', [
        i, editingOpt, raceOff, currentEditKey(), chatCountFor(i), [...talkNew],
        s.currentQuestionIndex, s.chosen, s.shown, s.edits,
        s.explainer, s.locked, s.mode, s.liveStats, s.freeRoam, s.qStarts, s.prevVote,
        s.teamOn, s.buzzOn, s.buzz, s.blind, s.spotlight, s.thanks,   // bộ tiện ích trò chơi
        s.alsoOk, s.split,                                            // kết luận nhiều đáp án / chưa thống nhất
        s.caseEdits, s.caseBy,                                        // ca lâm sàng nhóm sửa (chung cả chùm)
        allOpen ? [s.notes, s.notesBy, s.optNotes, s.issues, s.extra, s.extraBy, s.grades, s.parts]
            : [at(s.notes), at(s.notesBy), at(s.optNotes), at(s.issues), at(s.extra), at(s.extraBy), at(s.grades), at(s.parts)],
        s.quizTitle, s.hostId, s.hostName, s.cohosts, s.questions.length, s.ended, s.fileExpOff, timeUp(),
        s.questions.map((q, k) => (isEssay(q) && doneOf(null, k) ? 1 : 0)).join(''),     // tự luận câu KHÁC vừa có bài chung -> dải câu / bản đồ / đường đua đổi màu
        editorOf(i) ? Math.floor(Date.now() / 2000) : 0,
        Object.entries(optimistic).map(([k, v]) => k + ':' + v.i),
        room.members.map(m => m.uid === meId
            ? [m.uid, m.displayName, m.emoji, m.online, m.answers, m.flags, m.marks, m.ready, m.unclear, m.dissent, m.diff, m.cursor, m.team,
                at(m.args), m.agree, m.slow, m.rf?.[qk]?.elim]
            : [m.uid, m.displayName, m.emoji, m.online, at(m.answers), at(m.flags), at(m.marks), at(m.ready), at(m.unclear), at(m.dissent), at(m.diff),
                mapOpen ? m.cursor : m.cursor === i, m.team, at(m.args), m.agree, m.slow, m.rf?.[qk]?.elim, doneCount(m)]),   // doneCount = đường đua
    ])) {
        try { flowRendered({ index: i, phase: isShown(i) ? 'done' : (isEssay(q) || myAnswer(i)) ? 'talk' : 'pick', total: room.session?.questions?.length || 0 }); } catch (e) {}
        try { stageRendered({ index: i, q, quizId: studyQuizId(), questionEl: document.getElementById('question-text'), optionsEl: document.getElementById('options-area') }); } catch (e) {}
        return;
    }

    // Đổi câu -> trượt theo hướng đi + cho phép phương án chạy hoạt ảnh vào một lần
    if (lastRenderIndex !== i) {
        const main = document.querySelector('.rm-col-main');
        const area = el('options-area');
        const dir = lastRenderIndex !== null && i < lastRenderIndex ? 'rm-slide-prev' : 'rm-slide-next';
        if (main && lastRenderIndex !== null) {      // lần vẽ đầu: không trượt, khỏi ép dàn trang
            main.classList.remove('rm-slide-next', 'rm-slide-prev');
            void main.offsetWidth;
            main.classList.add(dir);
            main.__slideAt = performance.now();
        }
        area?.classList.add('is-new');
        setTimeout(() => area?.classList.remove('is-new'), 600);
        const firstPaint = lastRenderIndex === null;
        lastRenderIndex = i;
        resetScrollHold();                      // sang câu khác: nội dung thay hẳn, đừng bù cuộn theo mốc cũ
        requestAnimationFrame(() => centerTrack(!firstPaint));
    }

    const total = s.questions.length;
    const opts = stripOptionLabels(optsOf(q));
    const mine = myAnswer(i);
    const chosen = chosenOf(i);
    const announced = isAnnounced(i);
    el('quiz-live')?.classList.toggle('is-announced', announced);
    const shown = isShown(i);
    const refIdx = refIdxOf(q);
    const stats = questionStats(i);
    // Phiếu kín: giấu hết lựa chọn của cả phòng cho tới khi chủ trì lật bài
    const showStats = (announced || shown || !!s.liveStats) && !isBlind(i);

    // --- Thanh điều hướng ---
    setText(el('question-counter'), `Câu ${i + 1}/${total}`);
    setText(el('dock-counter'), `Câu ${i + 1}/${total}`);
    // Tên đề nằm ở huy hiệu đầu trang (#session-badge-text); dòng phụ ngay dưới nó
    setText(el('quiz-session-host'),
        (isCoop() ? 'Cùng làm' : 'Chủ trì cầm trịch') +
        ` · chủ trì: ${canControl() ? 'bạn' : (s.hostName || 'ẩn danh')}`);
    // Đang xem câu khác câu cả nhóm bàn -> chip bấm một phát là về
    const fc = el('focus-chip');
    if (fc) {
        fc.classList.toggle('hidden', i === currentIndex());
        setHtml(el('focus-text'), `<span class="rm-hide-sm">Nhóm ở </span>câu ${currentIndex() + 1}`);
    }

    const essay = isEssay(q);
    const chip = el('phase-chip');
    if (chip) {
        const split = isSplit(i);
        const cn = 'rm-state' + (announced ? ' is-locked' : split ? ' is-split' : shown ? ' is-shown' : '');
        if (chip.className !== cn) chip.className = cn;
        setText(chip, essay
            ? (shown ? 'Tự luận · đã hiện bài giải' : doneOf(null, i) ? 'Tự luận · đang viết chung' : 'Tự luận · chưa có bài')
            : announced ? `Đã chốt ${acceptedText(i)}`
            : split ? 'Chưa thống nhất'
            : shown ? 'Đã hiện đáp án'
            : (!isCoop() && s.locked) ? 'Đã khóa nộp' : 'Chưa chốt');
    }
    const lc = el('left-chip');
    if (lc) {
        const meNow = myMember();
        let left = 0;
        for (let k = 0; k < total; k++) if (!doneOf(meNow, k) && !optimistic['q' + k]) left++;
        lc.classList.remove('hidden');
        lc.classList.toggle('is-done', left === 0);
        // điện thoại chỉ còn "Còn N" cho dải câu cùng hàng khỏi xuống dòng
        setHtml(el('left-text'), left ? `Còn ${left}<span class="rm-hide-sm"> câu</span>` : 'Xong hết');
        // Vạch tiến độ dưới chân viên "Câu x/y" (HUD + dock điện thoại): mình làm được bao nhiêu phần đề
        const done = ((total - left) / total).toFixed(3);
        [el('question-pill'), document.querySelector('.rm-dock-count')].forEach(n => {
            if (!n) return;
            setVar(n, '--done', done);
            n.classList.toggle('is-full', left === 0);
        });
    }

    if (isMono()) { setHtml(el('q-track'), ''); setHtml(el('race'), ''); }        // Cực hạn: không có dải câu / đường đua
    else { setHtml(el('q-track'), questionTrackHtml(i)); paintRail(i); renderRace(); }
    renderExplainer(i);

    const map = el('question-map');
    if (map && !map.classList.contains('hidden')) {
        const html = questionMapHtml(i);
        if (map.__h !== html) {                                // giữ chỗ đang cuộn trong lưới bản đồ đề dài
            const st = map.querySelector('.rm-mgrid')?.scrollTop || 0;
            map.__h = html; map.innerHTML = html;
            const g = map.querySelector('.rm-mgrid'); if (g) g.scrollTop = st;
        }
    }

    // --- Dòng thông tin câu ---
    // Trước đây tất cả nối bằng dấu `·` thành một dải chữ xám dài 3 dòng: đường dẫn nguồn
    // (thứ ít cần nhất) nuốt mất mấy chip thật sự đáng liếc (có người muốn bàn, đề bị báo lỗi).
    // Nay tách 2 tầng: chip có nghĩa ở trên, nguồn thu về 1 dòng mờ bấm mới xổ.
    const meta = el('q-meta');
    const chips = [];
    const addChip = (cls, html) => chips.push(`<span class="rm-qchip${cls ? ' ' + cls : ''}">${html}</span>`);
    const marked = room.members.filter(m => m.marks?.['q' + i]).length;
    const flagged = room.members.filter(m => flagOf(m, i)).length;
    if (flagged) addChip('is-warn', `🗣 ${flagged} người muốn bàn`);
    if (issueOf(i)) addChip('is-warn', `⚠ ${escapeHtml(issueOf(i))}`);
    if (editOf(i)) addChip('is-edit', '✏ nhóm đã sửa');
    if (marked) addChip('', `🔖 ${marked} người đánh dấu`);
    if (q.topic && String(q.topic).trim().toLowerCase() !== 'chung') addChip('', escapeHtml(q.topic));
    if (q.level) addChip('', escapeHtml(q.level));
    if (Number(q.maxScore) > 0) addChip('', `${String(q.maxScore).replace('.', ',')} điểm`);
    // (Viên "📖 mở rộng" / "📌 ghi nhớ" đã bỏ: sổ tay bên cạnh có sẵn mục lục + đèn báo.)
    let metaHtml = chips.length ? `<span class="rm-qchips">${chips.join('')}</span>` : '';
    if (q.source) {
        // Nguồn hiện ĐẦY ĐỦ đường dẫn; dài thì chữ nhỏ hơn (class is-long) thay vì cắt đuôi
        const full = String(q.source).trim();
        metaHtml += `<span class="rm-qsrc${full.length > 70 ? ' is-long' : ''}" title="${escapeHtml(full)}">`
            + `<i class="fas fa-book-open"></i>`
            + `<span class="rm-qsrc-full">${escapeHtml(full)}</span></span>`;
    }
    setHtml(meta, metaHtml);
    meta.classList.toggle('hidden', !metaHtml);

    renderCase(i, q);

    // --- Câu hỏi: bấm vào là sửa được ngay, cả nhóm thấy liền ---
    // Tem kẹo "Câu N" dán ở góc thẻ đề (bản 29) — CSS vẽ từ data-qno
    const qcard = document.querySelector('.rm-question');
    // Câu chùm: tem ghi luôn "🩺 ca k/n" -> nhìn đề là biết câu này dựa vào phiếu ca phía trên
    const [ca, cb] = caseKeyAt(i) ? caseRange(i) : [i, i];
    if (qcard) qcard.dataset.qno = `Câu ${i + 1}${essay ? ' · tự luận' : ''}${cb > ca ? ` · 🩺 ca ${i - ca + 1}/${cb - ca + 1}` : ''}`;
    const qt = el('question-text');
    if (qt.contentEditable !== 'true') qt.setAttribute('contenteditable', 'true');   // đặt lại = ép dàn trang
    qt.dataset.liveEdit = 'question';
    qt.dataset.placeholder = 'Nhập nội dung câu hỏi…';
    qt.title = 'Bấm đúp để sửa câu hỏi — bôi đen để ghi chú / nhận xét';
    if (currentEditKey() !== 'question') {
        if (setHtml(qt, renderRich(q.question || ''))) renderMath(qt);        // công thức / sơ đồ chỉ vẽ lại khi chữ đổi
    }
    // Đề dài (ca lâm sàng nhiều dữ kiện) thì tự thu chữ lại theo bậc, kẻo riêng câu hỏi
    // đã chiếm hết màn và phương án bị đẩy xuống dưới. Cỡ chữ thật nằm ở CSS `[data-len]`.
    const qLen = (qt.textContent || '').trim().length;
    qt.dataset.len = qLen > 340 ? 'xl' : qLen > 200 ? 'lg' : qLen > 110 ? 'md' : 'sm';

    // Câu tự luận: không có phương án / bảng phiếu — bài làm chung nằm ngay ô chung của khối đáp án
    el('options-area').classList.toggle('hidden', essay);
    el('consensus-bar')?.classList.toggle('hidden', essay);
    if (essay) { el('options-area').innerHTML = ''; delete sigs.opts; }
    else {
        renderOptions(i, q, opts, mine, chosen, announced, shown, refIdx, stats, showStats);
        renderOptionTalk(i);                 // khay dưới từng ô: tự chặn khi không có gì đổi
        renderConsensus(i, stats, mine, chosen, announced);
    }
    renderGameBar(i);
    if (isBare()) setHtml(el('self-bar'), ''); else renderSelfBar(i, mine, q);
    renderAnswerHub(i);
    renderNotebook(i);                       // sổ tay: giải thích · mở rộng · ghi nhớ (cột phải khi màn rộng)
    if (!isBare()) renderMyBlock(i, q, opts);
    paintThinking(q, shown);                 // Hướng tư duy: tô dữ kiện trong ca / đề / phương án khi đáp án đã lộ (DOM đề vừa vẽ lại)
    tickTalk();

    if (firstLive) maybeLateJoin();

    const key = `${i}:${acceptedText(i)}`;
    if (announced && mine && lastAnnounceKey !== key && !popped.has(key)) {
        lastAnnounceKey = key;
        if (firstLive) {
            // vừa vào phòng, câu này đã chốt từ trước -> im lặng
        } else if (isAccepted(i, mine.i)) {
            ensureConfetti().then(() => { try { triggerConfetti(); } catch (e) {} });
            popScore(i);
            beep('good');
            haptic(14);
        } else {
            popped.add(key);
            beep('bad');
            haptic([8, 40, 8]);
        }
    }
    firstLive = false;
    try { flowRendered({ index: i, phase: isShown(i) ? 'done' : (isEssay(q) || myAnswer(i)) ? 'talk' : 'pick', total: room.session?.questions?.length || 0 }); } catch (e) {}
    try { stageRendered({ index: i, q, quizId: studyQuizId(), questionEl: document.getElementById('question-text'), optionsEl: document.getElementById('options-area') }); } catch (e) {}
}

// ---------- Vào giữa buổi: nói rõ nhóm đang ở đâu + 2 lối tắt ----------
// Chỉ hiện 1 lần cho mỗi phiên (localStorage), và chỉ khi mình chưa làm câu nào mà nhóm đã đi xa.
function maybeLateJoin() {
    const s = room.session;
    const answered = doneCount(myMember());
    const chosenN = s.questions.filter((_, k) => chosenOf(k) !== null).length;
    const cur = currentIndex();
    if (answered || (!chosenN && cur === 0) || s.ended) return;
    const key = `roomLate_${room.roomId}_${s.startedAtMs || 0}`;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch (e) { /* vẫn hiện */ }
    const firstOpen = s.questions.findIndex((_, k) => chosenOf(k) === null);
    const box = document.createElement('div');
    box.className = 'rm-late';
    box.innerHTML = `<span class="rm-late-ic">👋</span>
        <div class="min-w-0 flex-1"><b>Bạn vào giữa buổi</b>
            <span>Nhóm đã chốt ${chosenN}/${s.questions.length} câu và đang bàn câu ${cur + 1}.</span></div>
        <button type="button" class="rm-cta rm-solid-btn" data-late="focus"><i class="fas fa-location-arrow"></i>Tới câu ${cur + 1}</button>
        ${firstOpen >= 0 && firstOpen !== cur ? `<button type="button" class="rm-ghost-btn" data-late="open">Câu chưa chốt đầu tiên (${firstOpen + 1})</button>` : ''}
        <button type="button" class="rm-icon-btn" data-late="x" title="Đóng"><i class="fas fa-times"></i></button>`;
    box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-late]');
        if (!b) return;
        if (b.dataset.late === 'focus') followHost();
        if (b.dataset.late === 'open') setViewIndex(firstOpen);
        box.remove();
    });
    document.querySelector('#quiz-live .rm-topbar')?.after(box);
}

// Trạng thái một câu, dùng chung cho dải câu và bản đồ câu
export function qStateOf(k) {
    const a = myAnswer(k);
    const c = chosenOf(k);
    const done = !!optimistic['q' + k] || doneOf(myMember(), k);
    if (done && c !== null) return isAccepted(k, a.i) ? 'good' : 'bad';
    if (done) return 'done';
    if (c !== null) return 'miss';
    return 'todo';
}

function questionMapHtml(cur) {
    const s = room.session;
    const me = myMember();
    const total = s.questions.length;
    const count = { todo: 0, done: 0, good: 0, bad: 0, miss: 0 };
    let flags = 0, marks = 0;
    for (let k = 0; k < total; k++) {
        count[qStateOf(k)]++;
        if (flagOf(me, k)) flags++;
        if (me?.marks?.['q' + k]) marks++;
    }
    const left = count.todo + count.miss;
    const keep = (k) => {
        if (mapFilter === 'todo') return qStateOf(k) === 'todo' || qStateOf(k) === 'miss';
        if (mapFilter === 'done') return qStateOf(k) === 'done';
        if (mapFilter === 'good') return qStateOf(k) === 'good';
        if (mapFilter === 'flag') return flagOf(me, k);
        if (mapFilter === 'mark') return !!me?.marks?.['q' + k];
        if (mapFilter === 'wrong') return qStateOf(k) === 'bad';
        return true;
    };
    const shown = [];
    for (let k = 0; k < total; k++) if (keep(k)) shown.push(k);

    // Bản 45: chú giải CHÍNH LÀ bộ lọc (ô màu + số đếm) — hết cảnh chú giải nằm tít dưới đáy bị che, không biết màu nào là gì
    const chip = (id, label, n, sw) =>
        `<button class="rm-mchip ${mapFilter === id ? 'on' : ''}" data-mapfilter="${id}" ${n === 0 && id !== 'all' ? 'disabled' : ''}>${sw ? `<i class="rm-lg is-${sw}"></i>` : ''}${label}${n !== undefined ? ` <b>${n}</b>` : ''}</button>`;
    const ICON = { good: '✓', bad: '✗', miss: '!' };
    const cells = shown.map(k => {
        const st = qStateOf(k);
        const f = flagOf(me, k);
        const mk = me?.marks?.['q' + k];
        const a = myAnswer(k);
        const letter = typeof a?.i === 'number' ? L(a.i) : '';
        const view = room.members.filter(m => m.uid !== uid() && m.cursor === k && isOnline(m)).length;
        const ck = caseKeyAt(k);
        const inCase = !!ck && (caseKeyAt(k - 1) === ck || caseKeyAt(k + 1) === ck);
        const tip = `Câu ${k + 1} · ` + ({ todo: 'chưa chọn', done: `bạn chọn ${letter}`, good: `bạn chọn ${letter} — trúng`, bad: `bạn chọn ${letter} — trật`, miss: 'nhóm đã chốt, bạn bỏ trống' }[st])
            + (inCase ? ' · câu chùm' : '') + (view ? ` · ${view} bạn đang xem` : '');
        return `<button class="rm-mcell is-${st} ${k === cur ? 'now' : ''} ${k === currentIndex() ? 'focus' : ''} ${inCase ? 'in-case' : ''} ${inCase && caseKeyAt(k - 1) !== ck ? 'case-a' : ''}"
                        data-jump="${k}" title="${tip}" aria-label="${tip}">
            <span>${k + 1}</span>${letter || ICON[st] ? `<small>${letter}${ICON[st] || ''}</small>` : ''}
            ${f ? '<i class="rm-mflag">🗣</i>' : ''}${mk ? '<i class="rm-mmark"></i>' : ''}${view ? `<i class="rm-mview">${view}</i>` : ''}
        </button>`;
    }).join('');

    return `
        <div class="rm-mtop">
            <b>🗺 Bản đồ câu</b>
            <span class="rm-mstat"><b>${total - left}/${total}</b><span class="rm-hide-sm"> đã chọn</span>${count.miss ? ` · <em>${count.miss} bỏ trống</em>` : ''}</span>
            <button class="rm-mjump" data-mapjump title="Tới câu chưa chọn tiếp theo (phím J)"><i class="fas fa-forward"></i><span>Câu chưa chọn</span></button>
            <button class="rm-mclose" data-mapclose title="Đóng (Esc)" aria-label="Đóng bản đồ câu"><i class="fas fa-times"></i></button>
        </div>
        <div class="rm-mfilters">
            ${chip('all', 'Tất cả', total)}
            ${chip('todo', 'Chưa chọn', left, 'todo')}
            ${chip('done', 'Đã chọn', count.done, 'done')}
            ${chip('good', 'Trúng', count.good, 'good')}
            ${chip('wrong', 'Trật', count.bad, 'bad')}
            ${chip('flag', '🗣 Cần bàn', flags)}
            ${chip('mark', '🔖 Đánh dấu', marks)}
        </div>
        <div class="rm-mgrid">${cells || '<p class="rm-mempty">Không có câu nào trong nhóm này.</p>'}</div>
        <p class="rm-mnote">Ô ghi <b>chữ cái bạn chọn</b> · ✓ trúng · ✗ trật · ! bỏ trống · 🩺 câu chùm · số tím = bạn đang xem câu đó</p>`;
}

function renderOptions(i, q, opts, mine, chosen, announced, shown, refIdx, stats, showStats) {
    const area = el('options-area');
    area.classList.remove('is-essay');
    // Phương án ngắn thì xếp 2 cột cho đỡ dài; phương án dài luôn 1 cột cho dễ đọc
    area.classList.toggle('is-short', opts.every(o => String(o).replace(/<[^>]*>/g, '').trim().length <= 46));
    const ek = currentEditKey() || '';
    // Đang gõ (chữ phương án · giải thích · lý do · ô nhận xét trong khay) thì đừng vẽ lại, kẻo mất con trỏ.
    // Rời ô là khay tự gọi repaintOptions().
    if (ek.startsWith('opttext:') || ek.startsWith('optexp:') || ek === 'why') return;
    if (area.contains(document.activeElement) && document.activeElement.matches?.('input, textarea')) return;
    const voters = (k) => room.members.filter(m => answerOf(m, i)?.i === k);
    const cap = isMono() ? (matchMedia('(max-width: 767px)').matches ? 3 : 5) : 0;     // Cực hạn: chỗ cho mặt người chọn đã chừa sẵn, dư thì gộp +n
    area.classList.toggle('has-votes', showStats);
    const topN = Math.max(0, ...stats.counts);      // ý đang dẫn đầu, để đánh dấu ngay trên ô
    const soloLead = topN > 0 && stats.counts.filter(n => n === topN).length === 1;
    // Vẽ lại phương án là phần tốn nhất (innerHTML + KaTeX) -> chỉ vẽ khi thật sự đổi.
    // Bản 76: tách 2 chữ ký. Chỉ PHIẾU đổi (người khác vừa chọn — 5–10 lần/giây khi phòng đông) thì vá tại chỗ: thanh % (tự trượt bằng
    // transition), số phiếu, mặt người chọn, nhãn "Số đông". Trước đây dựng lại cả 4 ô (chữ, KaTeX, khay bàn luận) mỗi lần -> tốn CPU,
    // nhãn nảy lại liên tục, và nút đang dưới ngón tay bị thay giữa chừng (iOS huỷ cú chạm).
    const structChanged = changed('opts', [
        i, opts, mine, chosen, announced, shown, refIdx, editingOpt, canAnswer(i), ek, showStats,
        optimistic['q' + i] ? optimistic['q' + i].i : null,
        room.session?.optNotes?.['q' + i], q.optionExplanations, room.session?.alsoOk?.['q' + i],
    ]);
    const votesChanged = changed('opts-v', showStats ? [stats, room.members.map(m => [m.uid, m.displayName, m.emoji, m.photoURL, answerOf(m, i)?.i])] : 0);
    if (!structChanged && !votesChanged) return;
    // Đang xem mà câu VỪA chốt (lần vẽ trước chưa chốt) -> ô đúng / ô mình sai đóng dấu một lần
    const justAnn = announced && annSeen.get(i) === false;
    annSeen.set(i, announced);
    const myPick = typeof mine?.i === 'number' ? mine.i : null;
    if (myPick !== null && pickSeen.has(i) && pickSeen.get(i) !== myPick) pickFx = { i, k: myPick, until: Date.now() + 700 };
    pickSeen.set(i, myPick);
    const justPick = !!pickFx && pickFx.i === i && pickFx.k === myPick && Date.now() < pickFx.until;
    const view = (idx) => {
        const picked = mine?.i === idx;
        const isCorrect = announced && isAccepted(i, idx);
        const isWrong = announced && picked && !isAccepted(i, idx);
        const isRef = shown && !announced && refIdx === idx;
        const pct = stats.total ? Math.round(100 * stats.counts[idx] / stats.total) : 0;
        // Phiếu sống: thanh % chạy tiếp từ mức cũ (không nhảy cóc), ô vừa có thêm người chọn thì số nảy lên
        const vk = i + ':' + idx;
        const [was, wasPct] = voteSeen.get(vk) || [null, 0];
        if (showStats) voteSeen.set(vk, [stats.counts[idx], pct]);
        const bump = showStats && was !== null && stats.counts[idx] > was;
        const names = showStats ? voters(idx) : [];
        // Số phiếu + mặt người chọn dồn về MỘT cột bên phải (trước đây avatar chiếm
        // riêng một dòng dưới chữ -> mỗi ô cao thêm ~30px, điện thoại chỉ thấy 2-3 ô).
        // 0 phiếu thì khỏi ghi "0 · 0%" — 4 ô cùng lặp số 0 chỉ làm rối mắt
        const side = showStats && stats.counts[idx]
            ? `<span class="rm-oside">
                <span class="rm-pct ${soloLead && stats.counts[idx] === topN && !announced ? 'is-lead' : ''} ${bump ? 'is-bump' : ''}"
                      title="${stats.counts[idx]}/${stats.total} người trong phòng chọn ý này">${stats.counts[idx]} · ${pct}%</span>
                ${names.length ? `<span class="rm-voters">${avatarStack(names, !cap ? 3 : names.length > cap ? cap - 1 : cap)}</span>` : ''}
               </span>`
            : '';
        // Nhãn trạng thái (bản 59→61): mỗi ô mang tối đa 2 NHÃN DÁN (sticker bo tròn, nền pastel, có bong bóng biểu tượng) ở góc trên phải.
        // Phân biệt bằng màu pastel + BIỂU TƯỢNG + chữ: bạn chọn (xanh dương, ✓) · đáp án nhóm / bạn chọn đúng / cũng đúng (xanh bạc hà, ★ ✓ ＋)
        // · bạn chọn sai (hồng đào, ✕) · đáp án file (vàng bơ nét đứt, tờ giấy) · đa số (oải hương, nhóm người). Nhãn đầu quyết định màu viền ô.
        // Ô mình chọn trùng đáp án file vẫn phải thấy CẢ HAI -> hai nhãn cạnh nhau (trước đây dấu "file" mất khi mình chọn trúng ô đó).
        const tags = [];
        if (isWrong) tags.push(['bad', 'Bạn chọn sai', 'fa-xmark']);
        else if (isCorrect) tags.push(picked ? ['ok', 'Bạn chọn đúng', 'fa-check'] : idx === chosen ? ['ok', 'Đáp án nhóm', 'fa-star'] : ['ok', 'Cũng đúng', 'fa-plus']);
        else if (picked) tags.push(['pick', 'Bạn chọn', 'fa-check']);
        if (isRef) tags.push(['ref', 'Đáp án file', 'fa-file-lines']);
        if (showStats && !announced && soloLead && stats.counts[idx] === topN) tags.push(['lead', 'Số đông', 'fa-users']);
        const tagHtml = tags.length ? `<span class="rm-tags" aria-hidden="true">${tags.slice(0, 2).map(([k, t, ic]) => `<b class="rm-tg is-${k}"><i class="fas ${ic}"></i>${t}</b>`).join('')}</span>` : '';
        const vh = tags.length ? `<span class="rm-vh">${tags.map(([, t]) => t.toLowerCase()).join(', ')}</span>` : '';
        return { picked, isCorrect, isWrong, isRef, pct, wasPct, side, tagHtml, vh, tst: tags.length ? tags[0][0] : '' };
    };
    if (!structChanged && area.querySelectorAll(':scope > .rm-ocard').length === opts.length && opts.every((_, idx) => {
        const v = view(idx);
        const card = area.querySelector(`:scope > [data-card="${idx}"]`);
        const btn = card?.querySelector(':scope > .rm-option');
        if (!btn) return false;
        if ((card.dataset.st || '') !== v.tst) { if (v.tst) card.dataset.st = v.tst; else delete card.dataset.st; }
        const tg = card.querySelector(':scope > .rm-tags');
        if ((tg?.outerHTML || '') !== v.tagHtml) { tg?.remove(); if (v.tagHtml) card.insertAdjacentHTML('afterbegin', v.tagHtml); }
        const fill = btn.querySelector(':scope > .rm-fill');
        if (fill) { fill.classList.remove('is-grow'); setVar(fill, '--p', v.pct / 100); }     // hết hoạt ảnh mọc -> transition tự trượt
        const sd = btn.querySelector(':scope > .rm-oside');
        if ((sd?.__h ?? sd?.outerHTML ?? '') !== v.side) {              // khỏi chèn lại khi không đổi (nhãn dẫn đầu nảy lại mỗi lần)
            sd?.remove();
            if (v.side) { btn.insertAdjacentHTML('beforeend', v.side); btn.lastElementChild.__h = v.side; }
        }
        const vh = btn.querySelector('.rm-otext > .rm-vh');
        if ((vh?.outerHTML || '') !== v.vh) { vh?.remove(); if (v.vh) btn.querySelector('.rm-otext')?.insertAdjacentHTML('beforeend', v.vh); }
        return true;
    })) return void renderOptionTalk(i);           // khay "ai chọn gì" tự so chữ ký, đổi mới vẽ
    const fk = document.activeElement?.closest?.('#options-area [data-opt]')?.dataset.opt;     // dùng bàn phím: dựng lại xong trả tiêu điểm về đúng ô
    area.innerHTML = opts.map((opt, idx) => {
        const { picked, isCorrect, isWrong, isRef, pct, wasPct, side, tagHtml, vh, tst } = view(idx);
        const cls = ['rm-option'];
        if (isCorrect) cls.push('correct');
        else if (isWrong) cls.push('wrong');
        else if (picked) cls.push('picked');
        if (isRef) cls.push('shown-ref');
        if (!canAnswer(i)) cls.push('rm-locked');
        if (editingOpt === idx) cls.push('is-editing');
        if (optimistic['q' + i] && optimistic['q' + i].i === idx) cls.push('is-sending');
        const textHtml = editingOpt === idx
            ? `<span class="rm-md" contenteditable="true" data-live-edit="opttext:${idx}" data-placeholder="Nội dung phương án ${L(idx)}…">${renderRich(opt)}</span>`
            : `<span class="rm-md">${renderRich(opt)}</span>`;
        // Thẻ = ô chọn + KHAY gắn ngay dưới (giải thích · lý do · ai chọn gì · nhận xét, do
        // room-answer.js · renderOptionTalk đổ vào). Khay nằm NGOÀI <button> vì có ô gõ bên trong.
        const card = ['rm-ocard', 'o' + (idx % 4)];
        if (isCorrect) card.push('is-correct'); else if (isWrong) card.push('is-wrong'); else if (picked) card.push('is-picked');
        // Đã chốt: ô không đúng mà mình cũng không chọn -> mờ đi, mắt dồn vào ô xanh (đúng) / đỏ (mình sai)
        if (announced && !isCorrect && !isWrong) card.push('is-dim');
        if (picked) card.push('is-mine');          // ô mình chọn (kể cả khi đã thành xanh / đỏ) -> dấu ✓ / ✗ ở chữ cái
        if (justAnn && (isCorrect || isWrong)) card.push('is-stamp');
        if (justPick && picked) card.push('is-justpicked');
        // Cực hạn: một dòng chữ nhỏ dưới phương án thay cho nhãn màu — máy đáp gì · nhóm chốt gì · mình chọn gì
        const ref = shown && refIdx === idx;
        const cap = !shown && !announced ? '' : [
            isCorrect ? (idx === chosen ? 'Nhóm chốt' : 'Cũng đúng') + (ref ? ', khớp đáp án của máy' : '') : ref ? 'Đáp án của máy' : '',
            !picked ? '' : isCorrect || isRef ? 'Bạn chọn đúng' : 'Bạn chọn'].filter(Boolean).join(' · ');
        return `<div class="${card.join(' ')}" data-card="${idx}"${ref ? ' data-ref' : ''}${tst ? ` data-st="${tst}"` : ''}>${tagHtml}<button type="button" data-opt="${idx}" class="${cls.join(' ')}" title="${canAnswer(i) ? `Chọn ${L(idx)} (phím ${L(idx)})` : ''}">
            ${showStats ? `<span class="rm-fill ${wasPct !== pct ? 'is-grow' : ''}" style="--p:${pct / 100};--from:${wasPct / 100}"></span>` : ''}
            <span class="rm-opt-edit" data-edit-opt-text="${idx}" title="Sửa nội dung phương án ${L(idx)}"><i class="fas fa-pen"></i></span>
            <span class="rm-letter">${L(idx)}</span>
            <span class="rm-otext"${cap ? ` data-cap="${cap}"` : ''}>
                ${textHtml}
                ${vh}
            </span>
            ${side}
        </button><div class="rm-odisc hidden" data-odisc="${idx}"></div></div>`;
    }).join('');
    if (fk != null) area.querySelector(`[data-opt="${fk}"]`)?.focus({ preventScroll: true });
    renderMath(area);
    renderOptionTalk(i, true);
    if (editingOpt !== null) {
        const node = area.querySelector(`[data-live-edit="opttext:${editingOpt}"]`);
        if (node) { node.focus(); document.getSelection()?.selectAllChildren(node); }
    }
}

// ---------- Ca lâm sàng: MỘT phiếu dùng chung cho cả chùm, sửa tại chỗ như đề ----------
// Khung chỉ dựng lại khi SANG CA KHÁC; đi giữa các câu cùng ca chỉ đổi chấm/nhãn -> giữ nguyên
// trạng thái gập, con trỏ, chỗ bôi đen. Ruột chữ không bị vẽ đè lúc chính mình đang gõ.
// Sửa ca = sửa cho MỌI câu trong chùm (session.caseEdits theo khóa ca — room-state.js).
const caseFold = new Map();                    // khóa ca -> true khi mình gập (nhớ khi đi qua lại)
const caseShown = { text: null, title: null }; // bản đang hiện, để khỏi vẽ lại khi không đổi
const plainOf = (h) => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

function caseRange(i) {
    const k = caseKeyAt(i);
    const n = room.session?.questions?.length || 0;
    let a = i, b = i;
    while (a > 0 && caseKeyAt(a - 1) === k) a--;
    while (b < n - 1 && caseKeyAt(b + 1) === k) b++;
    return [a, b];
}

function renderCase(i, q) {
    const box = el('case-box');
    if (!box) return;
    const text = q.caseText || q.case || '';
    const ck = caseKeyAt(i);
    box.classList.toggle('hidden', !text);
    el('quiz-live')?.classList.toggle('has-case', !!text && !caseFold.get(ck));      // Cực hạn, màn rộng: ca nằm cột trái
    if (!text) { box.dataset.ck = ''; return; }
    if (box.dataset.ck !== ck) {
        box.dataset.ck = ck;
        caseShown.text = caseShown.title = null;
        box.innerHTML = `<div class="rm-case-head">
            <span class="rm-case-ic" aria-hidden="true"><i class="fas fa-notes-medical"></i></span>
            <b class="rm-case-title" contenteditable="true" spellcheck="false" data-live-edit="casetitle" title="Bấm để đổi tên ca"></b>
            <span class="rm-case-dots"></span>
            <span class="rm-case-by"></span>
            <button type="button" class="rm-case-btn" data-case-reset title="Trả ca về bản gốc trong file"><i class="fas fa-rotate-left"></i></button>
            <button type="button" class="rm-case-btn" data-case-fold aria-expanded="true" title="Gập / mở ca"><i class="fas fa-chevron-up"></i></button>
        </div>
        <button type="button" class="rm-case-peek" data-case-fold title="Mở lại ca"></button>
        <div class="rm-case-body rm-md" contenteditable="true" data-live-edit="case" data-placeholder="Nội dung ca lâm sàng…"
             title="Bấm đúp để sửa ca — cả nhóm thấy ngay, đổi cho mọi câu trong chùm"></div>
        <div class="rm-case-reveals"></div>`;
    }
    const body = box.querySelector('[data-live-edit="case"]');
    if (currentEditKey() !== 'case' && caseShown.text !== text) {
        caseShown.text = text;
        body.innerHTML = renderRich(text);
        renderMath(body);
    }
    const title = plainOf(q.caseTitle) || 'Ca lâm sàng';
    if (currentEditKey() !== 'casetitle' && caseShown.title !== title) {
        caseShown.title = title;
        box.querySelector('[data-live-edit="casetitle"]').textContent = title;
    }
    // Chấm các câu dùng chung ca: bấm là nhảy, tô câu đang xem / câu mình đã làm
    const [a, b] = caseRange(i);
    // Ca MỞ DẦN (caseReveal, cùng quy ước trang làm đề): dữ kiện bổ sung của các câu từ đầu ca tới câu đang xem
    const revs = [];
    for (let k = a; k <= i; k++) { const r = questionAt(k)?.caseReveal; if (r && String(r).trim()) revs.push([k, String(r)]); }
    const revBox = box.querySelector('.rm-case-reveals');
    const revSig = JSON.stringify([i, revs]);          // nhãn 'mới' theo câu đang xem
    if (revBox.dataset.sig !== revSig) {
        revBox.dataset.sig = revSig;
        revBox.innerHTML = revs.map(([k, r]) => `<div class="rm-case-rev${k === i ? ' is-new' : ''}">
            <span class="rm-case-rev-tag">➕ Bổ sung từ câu ${k + 1}</span><div class="rm-md">${renderRich(r)}</div></div>`).join('');
        renderMath(revBox);
    }
    const me = myMember();
    const pick = (k) => { const x = myAnswer(k); return typeof x?.i === 'number' ? L(x.i) : ''; };
    const MARK = { good: '✓', bad: '✗' };
    box.classList.toggle('is-multi', b > a);
    box.querySelector('.rm-case-dots').innerHTML = b > a
        ? `<span class="rm-case-seq" title="Ca này dùng chung cho câu ${a + 1}–${b + 1}">câu ${a + 1}–${b + 1} · đang ở ${i - a + 1}/${b - a + 1}</span>`
            + `<span class="rm-case-track">${Array.from({ length: b - a + 1 }, (_, d) => a + d).map(k => {
                const st = qStateOf(k);
                return `<button type="button" class="rm-case-dot is-${st}${k === i ? ' is-now' : ''}" data-case-jump="${k}"
                    title="Câu ${k + 1}${k === i ? ' · đang xem' : ''}${pick(k) ? ` · bạn chọn ${pick(k)}` : ' · chưa chọn'}">${k + 1}${pick(k) ? `<small>${pick(k)}${MARK[st] || ''}</small>` : ''}</button>`;
            }).join('')}</span>`
            + (i < b ? `<button type="button" class="rm-case-next" data-case-jump="${i + 1}" title="Câu tiếp trong ca">câu ${i + 2} <i class="fas fa-arrow-right"></i></button>` : '')
        : '';
    const edited = !!caseEditAt(i);
    const by = caseByAt(i);
    box.querySelector('.rm-case-by').innerHTML = edited && by?.name ? `<i class="fas fa-pen"></i>${escapeHtml(shortName(by.name))}` : '';
    box.querySelector('[data-case-reset]').hidden = !edited;
    const folded = !!caseFold.get(ck);
    box.classList.toggle('is-folded', folded);
    box.querySelector('.rm-case-head [data-case-fold]').setAttribute('aria-expanded', String(!folded));
    // tách theo thẻ (ô bảng không dính nhau) rồi bỏ khoảng trắng trước dấu câu (</b>, -> ",")
    box.querySelector('.rm-case-peek').textContent = folded ? plainOf(body.innerHTML).replace(/\s+([,.;:!?)])/g, '$1').slice(0, 200) : '';
}

// ---------- Dải viên kẹo: mỗi câu một viên, luôn nhìn thấy ----------
function questionTrackHtml(cur) {
    const s = room.session;
    const me = myMember();
    const total = s.questions.length;
    const track = el('q-track');
    track.classList.toggle('is-long', total > 20);
    let out = '';
    for (let k = 0; k < total; k++) {
        const gk = caseKeyAt(k);
        const grouped = !!gk && (caseKeyAt(k - 1) === gk || caseKeyAt(k + 1) === gk);
        if (k && k % 10 === 0 && !(grouped && caseKeyAt(k - 1) === gk)) out += `<span class="rm-pip-sep"><i>${k}</i></span>`;
        // Câu chùm (bản 45): các viên cùng ca nằm chung một bao thư có 🩺 — thay vạch nối mảnh khó thấy
        if (grouped && caseKeyAt(k - 1) !== gk) {
            const [, b] = caseRange(k);
            out += `<span class="rm-pip-grp${cur >= k && cur <= b ? ' is-here' : ''}" title="Câu chùm: câu ${k + 1}–${b + 1} dùng chung một ca"><i class="rm-pip-grp-ic" aria-hidden="true">🩺</i>`;
        }
        const st = qStateOf(k);
        const a = st !== 'todo' && st !== 'miss';
        const c = chosenOf(k);
        let cls = 'rm-pip';
        if (st !== 'todo') cls += ' ' + st;             // miss = nhóm chốt rồi mà mình chưa chọn
        if (isEssay(questionAt(k))) cls += ' essay';
        if (flagOf(me, k)) cls += ' flag';
        if (k === cur) cls += ' now';
        if (k === currentIndex()) cls += ' focus';
        // Câu chùm: gạch nối trên đầu các viên cùng ca -> nhìn dải là biết ca nào gồm những câu nào
        const ck = caseKeyAt(k);
        const inCase = !!ck && (caseKeyAt(k - 1) === ck || caseKeyAt(k + 1) === ck);
        if (inCase) cls += ' in-case' + (caseKeyAt(k - 1) !== ck ? ' case-a' : '') + (caseKeyAt(k + 1) !== ck ? ' case-z' : '');
        const fresh = talkNew.has(k);
        const tip = `Câu ${k + 1}` + (c !== null ? ' · nhóm đã chốt' : a ? ' · bạn đã chọn' : ' · chưa chọn')
            + (flagOf(me, k) ? ' · cần bàn' : '') + (fresh ? ' · có bàn luận mới' : '') + (inCase ? ' · câu chùm' : '');
        out += `<button class="${cls}" data-jump="${k}" title="${tip}" aria-label="${tip}">${k + 1}${fresh ? '<i class="rm-pip-new" aria-hidden="true"></i>' : ''}</button>`;
        if (grouped && caseKeyAt(k + 1) !== gk) out += '</span>';
    }
    return out;
}

/** Kéo viên kẹo của câu đang xem vào giữa tầm mắt (đề dài mới cần). */
function centerTrack(smooth = true) {
    const t = el('q-track');
    const now = t?.querySelector('.rm-pip.now');
    if (!t || !now || !t.clientWidth) return;           // đang ẩn (clientWidth 0) thì đo gì cũng sai -> đừng căn
    // Đo bằng getBoundingClientRect: offsetLeft tính theo offsetParent — từ bản 43 là THẺ HUD (position:relative) chứ không phải dải,
    // nên ≥768px viên đang xem bị căn lệch cả bề ngang nút ‹ Câu x/y › (câu đang làm nằm ngoài khung nhìn)
    const a = now.getBoundingClientRect(), b = t.getBoundingClientRect();
    const target = t.scrollLeft + (a.left - b.left) - (t.clientWidth - a.width) / 2;
    t.scrollTo({ left: Math.max(0, target), behavior: smooth ? 'smooth' : 'instant' });
}

// ---------- Bản 54: vạch tiến độ — MỌI câu một đoạn màu, chạm / rê ngón để nhảy ----------
// Dải viên kẹo chỉ thấy vài câu quanh câu đang xem; vạch này cho thấy cả đề trong ~6px chiều cao.
let railK = -1;                 // câu đang rê tới (ngoài lúc rê = -1)
function paintRail(cur) {
    const rail = el('q-rail');
    if (!rail) return;
    const me = myMember();
    const total = room.session.questions.length;
    const segs = [];
    for (let k = 0; k < total; k++) {
        const c = [qStateOf(k)];
        if (flagOf(me, k)) c.push('flag');
        if (k === currentIndex() && k !== cur) c.push('focus');
        segs.push(`<i class="${c.join(' ')}"></i>`);
    }
    const html = segs.join('');
    const box = rail.firstElementChild;
    if (box.dataset.sig !== html) { box.dataset.sig = html; box.innerHTML = html; }
    if (rail.dataset.n !== String(total)) rail.dataset.n = total;
    if (railK < 0) railAt(rail, cur);
}
// Núm trượt đứng giữa đoạn của câu k (điện thoại: viên có số câu; iPad/máy tính: chấm tròn). f = vị trí thực (số lẻ) khi đang rê.
function railAt(rail, k, f = k) {
    const n = Number(rail.dataset.n) || 1;
    setVar(rail, '--at', ((f + .5) / n).toFixed(4));
    setText(rail.querySelector('.rm-qthumb'), String(k + 1));
}
// Rê bằng NGÓN TAY (cảm ứng / bút) là kéo TƯƠNG ĐỐI, tốc độ nhảy đổi theo cách kéo — như thanh tua video:
//   · kéo chậm  = 1 câu / ~10px ngón tay (vạch điện thoại chỉ ~3px/câu nên nhắm tuyệt đối không trúng được)
//   · kéo nhanh = trải cả đề trên bề ngang vạch
//   · kéo xuống xa khỏi vạch = chậm thêm (ngón còn nguyên cả màn hình để di chuyển; xa quá 28px thì mỗi 70px nữa giảm một nửa)
// Chuột (máy tính) giữ ánh xạ tuyệt đối vì con trỏ đủ chính xác.
const SCRUB = { slow: .16, fast: .85, step: 10 };          // px/ms dưới mức này = chậm · px/ms trên mức này = nhanh · px / câu khi chậm
function scrubGain(v, dy, n, w) {
    const fast = n / Math.max(1, w) * 1.25;                // câu / px: cả đề trải trên ~80% bề ngang vạch
    const slow = Math.min(fast, 1 / SCRUB.step);           // đề ngắn: vạch đã đủ rộng cho ánh xạ tuyệt đối -> chậm = nhanh
    const t = Math.max(0, Math.min(1, (v - SCRUB.slow) / (SCRUB.fast - SCRUB.slow)));
    const fine = 1 / (1 + Math.max(0, dy - 28) / 70);
    return { g: (slow + (fast - slow) * t * t * (3 - 2 * t)) * fine, fine };
}
function initRail() {
    const rail = el('q-rail');
    if (!rail) return;
    const N = () => Number(rail.dataset.n) || 1;
    const clampK = (x) => Math.max(0, Math.min(N() - 1, x));
    // đoạn nằm ngay dưới ngón (số lẻ: tâm đoạn k = k)
    const absPos = (e) => { const r = rail.getBoundingClientRect(); return clampK((e.clientX - r.left) / r.width * N() - .5); };
    let pos = 0, lx = 0, lt = 0, v = 0;
    const show = (f) => {
        const k = Math.round(f);
        if (k !== railK) {
            if (railK >= 0) haptic(3);
            railK = k;
            rail.querySelector('.rm-qtip').textContent = `Câu ${k + 1}`;
        }
        railAt(rail, k, f);
        rail.style.setProperty('--tip-at', Math.max(.1, Math.min(.9, (f + .5) / N())).toFixed(4));
    };
    rail.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        rail.setPointerCapture(e.pointerId);
        rail.classList.add('is-drag');
        lx = e.clientX; lt = e.timeStamp; v = 0;
        // Đặt ngón lên chính núm = kéo tiếp từ câu đang xem (không nhảy); đặt chỗ khác = nhảy tới đó rồi chỉnh chậm
        const th = rail.querySelector('.rm-qthumb').getBoundingClientRect();
        const onThumb = e.pointerType !== 'mouse' && Math.abs(e.clientX - (th.left + th.width / 2)) <= th.width / 2 + 10;
        pos = onThumb ? effectiveIndex() : absPos(e);
        show(pos);
    });
    rail.addEventListener('pointermove', (e) => {
        if (!rail.classList.contains('is-drag')) return;
        if (e.pointerType === 'mouse') { pos = Math.round(absPos(e)); return show(pos); }
        const dx = e.clientX - lx;
        v = v * .5 + Math.abs(dx) / Math.max(4, e.timeStamp - lt) * .5;      // px/ms, làm mượt (sự kiện dồn cùng khung hình không làm vọt)
        lx = e.clientX; lt = e.timeStamp;
        const r = rail.getBoundingClientRect();
        const { g, fine } = scrubGain(v, Math.abs(e.clientY - (r.top + r.height / 2)), N(), r.width);
        pos = clampK(pos + dx * g);
        rail.dataset.mode = fine < .75 ? 'fine' : '';
        show(pos);
    });
    const end = (jump) => {
        rail.classList.remove('is-drag');
        rail.dataset.mode = '';
        const k = railK;
        railK = -1;
        if (jump && k >= 0 && k !== effectiveIndex()) setViewIndex(k);    // renderLive vẽ lại núm ở câu mới
        else railAt(rail, effectiveIndex());                              // thả tại chỗ / bị hủy: núm về câu đang xem
    };
    // Nhả ngón xong, trình duyệt còn bắn tiếp một cú CLICK tại đúng điểm đó. Nhảy câu làm chip "Nhóm ở câu N" hiện ra, vạch co lại
    // và chip chui xuống dưới ngón tay -> cú click ấy bấm trúng chip, kéo về câu cũ ngay lập tức. Nuốt click đó (chỉ cảm ứng / bút).
    let swallow = { until: 0, x: 0, y: 0 };
    document.addEventListener('click', (e) => {
        if (Date.now() >= swallow.until || Math.hypot(e.clientX - swallow.x, e.clientY - swallow.y) > 60) return;
        swallow.until = 0;
        e.stopPropagation();
        e.preventDefault();
    }, true);
    rail.addEventListener('pointerup', (e) => {
        if (e.pointerType !== 'mouse') swallow = { until: Date.now() + 500, x: e.clientX, y: e.clientY };
        end(true);
    });
    rail.addEventListener('pointercancel', () => end(false));
}

// ---------- Đường đua: ai đang làm tới đâu ----------
function renderRace() {
    const box = el('race');
    if (!box) return;
    box.classList.toggle('is-off', raceOff);
    const chip = el('race-chip');
    chip?.classList.toggle('hidden', raceOff);
    if (raceOff) return;
    const total = room.session?.questions?.length || 1;
    const done = (m) => doneCount(m);
    const runners = room.members.filter(m => m.online !== false).sort((a, b) => done(b) - done(a));
    if (!runners.length) { setHtml(box, ''); return; }
    const best = done(runners[0]);
    const leader = best > 0 ? runners[0] : null;
    const meNow = myMember();
    // Chip trên thanh HUD: chỉ người dẫn đầu (tiến độ của MÌNH đã có ở chip "Còn N" + dải câu)
    if (chip) setHtml(chip, leader
        ? `<span class="rm-rcrown-sm">👑</span><span class="rm-hide-sm">${escapeHtml(shortName(leader.displayName || 'Khách', 10))}</span> <b>${best}/${total}</b>`
        : `🏁 <span class="rm-hide-sm">Cả nhóm </span><b>0/${total}</b>`);

    // Gom người đứng gần nhau vào cùng một mốc -> hết cảnh avatar chồng thành đống
    const STEP = 5;                                   // mỗi mốc rộng 5%
    const groups = new Map();
    runners.forEach(m => {
        const pct = Math.min(100, Math.round(100 * done(m) / total));
        const key = Math.round(pct / STEP) * STEP;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(m);
    });

    const marks = [...groups.entries()].map(([pct, list]) => {
        const mine = list.some(m => m.uid === uid());
        const head = list.slice(0, mine ? 1 : 2);
        const rest = list.length - head.length;
        const names = list.map(m => `${escapeHtml(shortName(m.displayName || 'Khách', 12))} ${done(m)}/${total}`).join(' · ');
        return `<div class="rm-rmark ${mine ? 'is-me' : ''}" style="left:${pct}%" title="${names}">
            <div class="rm-rfaces">
                ${head.map(m => `${done(m) === best && best > 0 ? '<span class="rm-rcrown">👑</span>' : ''}${avatarHtml(m, 'sm')}`).join('')}
                ${rest > 0 ? `<span class="rm-rmore">+${rest}</span>` : ''}
            </div>
            ${mine ? `<span class="rm-rtag">Bạn · ${done(meNow || {})}/${total}</span>` : ''}
        </div>`;
    }).join('');

    setHtml(box, `
        <div class="rm-race-top" title="Bấm để xem / gập đường đua">
            <span class="rm-race-label">🏁 Cả nhóm tới đâu rồi</span>
            <span class="flex-1"></span>
            <button class="rm-icon-btn rm-race-toggle" data-race-toggle title="Ẩn dải tiến độ"><i class="fas fa-eye-slash"></i></button>
        </div>
        <div class="rm-race-lane" role="img" aria-label="${escapeHtml(leader ? `Tiến độ cả nhóm: ${shortName(leader.displayName || 'Khách', 14)} dẫn đầu ${best}/${total}` : `Tiến độ cả nhóm: chưa ai chọn câu nào`)}${meNow ? `; bạn ${done(meNow)}/${total}` : ''}">
            <div class="rm-rticks">
                ${[0, 25, 50, 75, 100].map(p => `<span style="left:${p}%"><i></i><b>${Math.round(total * p / 100)}</b></span>`).join('')}
            </div>
            ${marks}
        </div>`);
}

// ---------- Ai đang nhận giảng câu này ----------
function renderExplainer(i) {
    const chip = el('explainer-chip');
    if (!chip) return;
    const ex = explainerOf(i);
    chip.classList.toggle('hidden', !ex);
    if (ex) chip.innerHTML = `🎙 <b>${escapeHtml(shortName(ex.name || 'Ai đó', 10))}</b> nhận giảng`;
}

// ---------- Điểm bay lên khi chốt trúng ----------
function popScore(i) {
    const key = `${i}:${chosenOf(i)}`;
    if (popped.has(key)) return;
    popped.add(key);
    const layer = el('reaction-layer');
    if (!layer) return;
    // chuỗi: đếm ngược từ câu này về trước, bao lâu còn chốt trúng liên tiếp
    let streak = 0;
    for (let k = i; k >= 0; k--) {
        const c = chosenOf(k);
        const a = myAnswer(k);
        if (c === null || !a) break;
        if (!isAccepted(k, a.i)) break;
        streak++;
    }
    const st = questionStats(i);
    const all = st.total >= 2 && st.correctCount === st.total;
    const node = document.createElement('div');
    node.className = 'rm-pop';
    node.innerHTML = `<b>+10</b><span>${all ? 'Cả phòng cùng đúng' : streak >= 2 ? `Chuỗi ${streak} câu đúng` : 'Chọn đúng'}</span>`;
    layer.appendChild(node);
    setTimeout(() => node.remove(), 2000);
}

// ---------- Bảng phiếu: nhóm đang nghiêng về đâu ----------
function renderConsensus(i, stats, mine, chosen, announced) {
    const box = el('consensus-bar');
    const opts = stripOptionLabels(optsOf(questionAt(i)));
    const totalMembers = room.members.length || 1;
    const answered = stats.total;
    const ready = room.members.filter(m => readyOf(m, i)).length;
    const top = stats.counts.length ? stats.counts.reduce((b, n, k) => (n > stats.counts[b] ? k : b), 0) : 0;
    const pct = answered ? Math.round(100 * stats.counts[top] / answered) : 0;
    const unanimous = answered >= 2 && pct === 100;
    // Hoà phiếu thì phải nói là hoà, đừng chỉ đại một ý
    const tied = stats.counts.map((n, k) => (n === stats.counts[top] && n > 0 ? k : -1)).filter(k => k >= 0);
    const unclear = room.members.filter(m => unclearOf(m, i));
    const dissent = room.members.filter(m => dissentOf(m, i));
    const asks = openAsksOf(i);        // thắc mắc ❓ chưa ai giải đáp — chủ trì nhìn là biết chốt được chưa
    const showWho = announced || isShown(i) || !!room.session?.liveStats;
    const essay = isEssay(questionAt(i));
    const online = room.members.filter(isOnline);
    const missing = announced || essay ? [] : online.filter(m => typeof answerOf(m, i)?.i !== 'number');
    const slow = slowOf(i);
    const picked = room.members.filter(m => typeof answerOf(m, i)?.i === 'number');
    const guessN = showWho ? picked.filter(m => answerOf(m, i).guess).length : 0;
    const betN = showWho ? picked.filter(m => !answerOf(m, i).guess && (Number(answerOf(m, i).bet) || 1) > 1).length : 0;
    const elimN = talkOpen(i) && !essay ? opts.map((_, k) => elimsOf(i, k).length) : [];
    const names = (list) => escapeHtml(list.map(m => shortName(m.displayName || 'Khách', 10)).join(', '));
    const team = [
        missing.length && missing.length < online.length ? `<span class="rm-vt is-miss"><span class="rm-vt-lb">Chưa chọn</span>${avatarStack(missing, 4, 'xs')}${canControl()
            ? `<button type="button" class="rm-vt-btn" data-nudge title="Gửi lời nhắc (rung + tiếng) tới: ${names(missing)}">🔔 Nhắc</button>` : ''}</span>` : '',
        slow.length ? `<span class="rm-vt is-slow" title="${names(slow)} xin thêm chút thời gian">⏳ ${names(slow.slice(0, 2))}${slow.length > 2 ? ` +${slow.length - 2}` : ''} xin đợi</span>` : '',
        guessN ? `<span class="rm-vt" title="Chọn rồi nhưng tự nhận là đoán">🎲 ${guessN} chỉ đoán</span>` : '',
        betN ? `<span class="rm-vt" title="Tự tin tới mức cược ×2 / ×3">🔥 ${betN} cược mạnh</span>` : '',
        elimN.some(n => n) ? `<span class="rm-vt is-elim"><span class="rm-vt-lb">🧩 Đã loại</span>${elimN.map((n, k) => n
            ? `<button type="button" class="rm-vt-btn" data-goto-opt="${k}" title="${n} người đã loại ${L(k)} — bấm xem lý do">${L(k)}<b>${n}</b></button>` : '').join('')}</span>` : '',
    ].filter(Boolean);

    // Đáp án nhóm chốt có khớp đáp án trong file không (trước ở khối kết luận — đã bỏ vì lặp ô xanh + chip)
    const fileNote = () => {
        const ref = refIdxOf(questionAt(i));
        if (ref === null) return '';
        if (isSplit(i)) return ` · file ghi <b>${L(ref)}</b>`;
        return acceptedOf(i).includes(ref) ? ' · <span class="rm-vok">✓ khớp đáp án file</span>'
            : ` · <span class="rm-vwarn">file ghi <b>${L(ref)}</b> — nên kiểm lại nguồn</span>`;
    };

    // Số phiếu từng phương án nằm NGAY TRONG ô phương án (xem renderOptions),
    // ở đây chỉ còn thứ ô phương án không nói được: tóm tắt, trạng thái nhóm, huy hiệu, độ khó.

    // --- huy hiệu vui sau khi chốt ---
    const badges = [];
    if (announced) {
        const start = startOf(i);
        const winners = room.members.filter(m => isAccepted(i, answerOf(m, i)?.i));
        if (start) {
            const fast = winners.filter(m => answerOf(m, i)?.at > start)
                .sort((a, b) => answerOf(a, i).at - answerOf(b, i).at)[0];
            if (fast) badges.push(`⚡ Nhanh nhất: ${escapeHtml(shortName(fast.displayName || 'Khách', 10))} · ${((answerOf(fast, i).at - start) / 1000).toFixed(1)}s`);
        }
        if (answered >= 3 && winners.length && winners.length / answered <= .4) {
            badges.push(`🦸 Cứu tinh: ${winners.map(m => escapeHtml(shortName(m.displayName || 'Khách', 10))).join(', ')}`);
        }
        const author = noteAuthorOf(i);
        if (author?.name) badges.push(`🧠 Người viết giải thích: ${escapeHtml(shortName(author.name, 10))}`);
        if (answered >= 2 && winners.length === answered) badges.push('🎯 Cả phòng cùng trúng!');
    }

    // --- bình chọn độ khó (sau khi chốt) ---
    const DIFFS = [['easy', '😌', 'Dễ'], ['ok', '😐', 'Vừa'], ['hard', '😵', 'Khó']];
    const myDiff = diffOf(myMember(), i);
    const diffCount = (v) => room.members.filter(m => diffOf(m, i) === v).length;
    const voted = DIFFS.reduce((n, [v]) => n + diffCount(v), 0);
    const diffBar = announced ? `
        <div class="rm-diffbar">
            <span class="rm-label">Câu này khó không?</span>
            ${DIFFS.map(([v, e, lb]) => `<button class="rm-diff-btn ${myDiff === v ? 'on' : ''}" data-diff="${v}">${e} ${lb}${diffCount(v) ? ` ${diffCount(v)}` : ''}</button>`).join('')}
            ${voted && diffCount('hard') >= Math.ceil(voted / 2) ? '<span class="rm-chip warn">nhóm thấy khó — nên ôn lại</span>' : ''}
        </div>` : '';

    // Chỉ nói điều Ô ĐÁP ÁN chưa nói: "đang nghiêng về B 75%" thì ô B đã tô sẵn "3 · 75%",
    // "nhóm chốt B" thì chip trạng thái + ô xanh + kết luận đã nói -> bỏ, tránh lặp.
    const note = isBlind(i) ? '🙈 Đang giấu phiếu — chờ chủ trì lật bài'
        : !answered ? ''
        : announced ? `<b>${Math.round(100 * stats.correctCount / answered)}%</b> chọn trúng${fileNote()}`
        : isSplit(i) ? `🤝 Nhóm <b>chưa thống nhất</b> — không tính điểm, mọi quan điểm được ghi nhận${fileNote()}`
        : unanimous && showWho ? `Cả nhóm cùng chọn <b>${L(top)}</b>`
        : tied.length > 1 && showWho ? `Đang hoà <b>${tied.map(L).join(' / ')}</b>` : '';

    // Cực hạn: một hàng mặt cả nhóm — ai chọn gì (hoặc ✓ khi phiếu đang giấu), ai còn đang nghĩ
    if (isMono()) {
        const canSee = showWho && !isBlind(i);
        const seen = room.members.filter(m => isOnline(m) || typeof answerOf(m, i)?.i === 'number');
        const line = [`<b>${answered}</b>/${totalMembers} đã chọn`, note,
            isShown(i) && !announced && refIdxOf(questionAt(i)) === null ? 'Máy chưa có đáp án câu này' : '',
            !announced && slow.length ? `⏳ ${names(slow.slice(0, 2))} xin đợi` : '',
            missing.length && missing.length < online.length && canControl() ? `<button type="button" class="rm-mates-nudge" data-nudge title="Gửi lời nhắc tới: ${names(missing)}">Nhắc ${missing.length} bạn</button>` : ''];
        const mates = seen.slice(0, 24);
        const nameOf = (m) => (m.uid === uid() ? 'Bạn' : shortName(m.displayName || 'Khách', 12));
        // Khung (ảnh + tên) chỉ dựng khi người trong phòng đổi; đổi câu / có phiếu mới thì vá chữ cái -> không nháy, không tải lại ảnh
        const who = JSON.stringify([seen.length, mates.map(m => [m.uid, m.displayName, m.emoji, m.photoURL])]);
        if (box.querySelector(':scope > .rm-mates')?.__who !== who) {
            setHtml(box, `<ul class="rm-mates${seen.length > 8 ? ' is-many' : ''}" aria-label="Cả nhóm">${mates.map(m =>
                `<li><span aria-hidden="true">${avatarHtml(m, 'sm')}<b></b></span><em>${escapeHtml(nameOf(m))}</em><span class="rm-vh"></span></li>`).join('')}${
                seen.length > 24 ? `<li><em>+${seen.length - 24}</em></li>` : ''}</ul><p class="rm-mates-line"></p>`);
            box.firstElementChild.__who = who;
        }
        const list = box.firstElementChild;
        mates.forEach((m, n) => {
            const k = answerOf(m, i)?.i;
            const has = typeof k === 'number';
            const off = has && announced && !isAccepted(i, k);
            const tag = !has ? '' : canSee ? L(k) : '✓';
            const li = list.children[n];
            if (li.__s === tag + off) return;
            li.__s = tag + off;
            li.classList.toggle('is-wait', !has);
            const what = !has ? 'chưa chọn' : canSee ? `chọn ${tag}` : 'đã chọn';
            li.title = `${nameOf(m)} ${what}`;
            li.lastElementChild.textContent = what;
            const b = li.querySelector('b');
            b.textContent = tag;
            b.classList.toggle('is-off', off);
        });
        return void setHtml(list.nextElementSibling, line.filter(Boolean).map(t => `<span>${t}</span>`).join(''));
    }

    setHtml(box, `
        <div class="rm-vprog" title="${answered}/${totalMembers} người đã chọn"><span style="width:${Math.round(100 * answered / totalMembers)}%"></span></div>
        <div class="rm-vote-head">
            <span><b>${answered}</b>/${totalMembers} đã chọn</span>
            ${note ? `<span>·</span><span>${note}</span>` : ''}
            <div class="flex-1"></div>
            ${answered >= 2 && answered === totalMembers && !announced ? '<span class="rm-chip ok">🎉 Đủ cả nhóm</span>' : ''}
            ${ready ? `<span class="rm-chip ok"><i class="fas fa-check"></i>${ready} báo xong</span>` : ''}
            ${dissent.length ? `<span class="rm-chip warn" title="${escapeHtml(dissent.map(m => m.displayName || '').join(', '))}">✋ ${dissent.length} bảo lưu</span>` : ''}
            ${unclear.length ? `<span class="rm-chip warn" title="${escapeHtml(unclear.map(m => m.displayName || '').join(', '))}">🤔 ${unclear.length} chưa hiểu</span>` : ''}
            ${asks.length ? `<button type="button" class="rm-chip warn" data-open-ask title="Bấm để tới thắc mắc: ${escapeHtml(asks.map(a => a.member.displayName || 'Khách').join(', '))}">❓ ${asks.length} chưa giải đáp</button>` : ''}
        </div>

        ${team.length ? `<div class="rm-vote-team">${team.join('')}</div>` : ''}
        ${badges.length ? `<div class="rm-vote-badges">${badges.map(b => `<span class="rm-badge-chip">${b}</span>`).join('')}</div>` : ''}
        ${diffBar}`);
}

/** Ai đang xin "⏳ đợi mình" ở câu i (hết hạn sau 3 phút hoặc khi người đó chọn xong sau lúc xin). */
export function slowOf(i) {
    return room.members.filter(m => m.slow?.q === i && Date.now() - (m.slow.at || 0) < 180000
        && !((answerOf(m, i)?.at || 0) > m.slow.at) && isOnline(m));
}

// ---------- "Việc của tôi": MỘT hàng chip ngay dưới phương án ----------
// Trước đây là thẻ 2 hàng có nhãn nằm ở cột phụ -> trên điện thoại bị giấu trong khay
// "Ghi chú", muốn bấm "Cần bàn" phải mở khay. Nay luôn thấy, và ô "Vì sao" chỉ bung
// khi bấm chip 💬 (hoặc khi đã có lý do).
function renderSelfBar(i, mine, q) {
    const bar = el('self-bar');
    const me = myMember();
    const mark = getMark(q.question);
    const r = mark ? MARK_REASONS[mark] : null;
    const announced = isAnnounced(i);
    const ex = explainerOf(i);
    const iExplain = ex?.uid === uid();
    // "Việc của bạn ở câu này" (bản 29): các bước có dấu ✓, bước kế tiếp nhấp nháy nhẹ, bấm là tới đúng chỗ.
    // Bước cuối (🏁 Báo xong) chính là nút "Xong" cũ (giữ data-ready).
    const hasText = (v) => !!String(v || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() || /<img/i.test(String(v || ''));
    const talked = argsOf(i).some(a => a.uid === uid()) || questionMsgs(i).some(m => m.uid === uid());
    const essay = isEssay(q);
    const steps = essay
        ? [['write', '✍️', 'Viết bài chung', doneOf(me, i)], ['talk', '💬', 'Nhận xét', talked], ['ready', '🏁', 'Báo xong', readyOf(me, i)]]
        : [['pick', '👆', 'Chọn đáp án', !!mine, !mine && !canAnswer(i)], ['why', '💭', 'Ghi lý do', hasText(mine?.why || whyOf(me, i))],
            ['talk', '💬', 'Góp ý', talked], ['ready', '🏁', 'Báo xong', readyOf(me, i)]];
    const next = steps.findIndex(s => !s[3] && !s[4]);
    const TIP = { pick: 'Chạm một ô A/B/C/D (hoặc phím A–D)', why: 'Viết vì sao bạn chọn — có thể dán ảnh (phím R)', write: 'Gõ vào bài làm chung (phím W)',
        talk: 'Góp ý / hỏi / trả lời trong luồng bàn luận (phím D)', ready: 'Báo cho chủ trì là bạn xong câu này' };
    setHtml(bar, `
        <ol class="rm-steps4" aria-label="Việc của bạn ở câu này">${steps.map(([k, ic, lb, done, skip], n) => `<li>
            <button type="button" class="rm-step4 ${done ? 'is-done' : ''} ${skip ? 'is-skip' : ''} ${n === next ? 'is-next' : ''}"
                data-step="${k}" ${k === 'ready' ? 'data-ready' : ''} title="${TIP[k]}${skip ? ' — câu đã khoá' : ''}">
                <b>${done ? '✓' : skip ? '–' : n + 1}</b><span>${ic} ${k === 'ready' && done ? 'Đã báo xong' : lb}</span>
            </button></li>`).join('')}</ol>
        <div class="rm-selfchips">
            ${!announced ? `<button data-slow class="rm-mini ${slowOf(i).some(m => m.uid === uid()) ? 'is-on' : ''}" title="Báo chủ trì: mình cần thêm chút thời gian (tự tắt khi chọn xong / sau 3 phút)">⏳ ${slowOf(i).some(m => m.uid === uid()) ? 'Đang xin đợi' : 'Đợi mình'}</button>` : ''}
            <button data-flag class="rm-mini ${flagOf(me, i) ? 'is-flag' : ''}" title="Báo cho cả nhóm: câu này cần bàn thêm">🗣 Cần bàn</button>
            ${announced ? `<button data-unclear class="rm-mini ${unclearOf(me, i) ? 'is-flag' : ''}" title="Chốt rồi mà vẫn chưa hiểu">🤔 Chưa hiểu</button>` : ''}
            <button data-explain-me class="rm-mini ${iExplain ? 'is-on' : ''}" title="Nhận giảng câu này cho cả nhóm">
                🎙 ${iExplain ? 'Mình giảng' : ex ? `${escapeHtml(shortName(ex.name || 'Ai đó', 8))} giảng` : 'Giảng'}
            </button>
            <div class="relative">
                <button data-mark-toggle class="rm-mini ${r ? 'is-on' : ''}" title="Đánh dấu để ôn lại"><i class="fas ${r ? r.icon : 'fa-bookmark'}"></i>${r ? r.short : 'Đánh dấu'}</button>
                <div id="mark-menu" class="rm-menu hidden">
                    ${Object.entries(MARK_REASONS).map(([k, m]) => `
                        <button data-mark="${k}" class="rm-menu-item ${mark === k ? 'is-active' : ''}">
                            <span class="rm-menu-ic" style="background:${m.bg};color:${m.color}"><i class="fas ${m.icon}"></i></span>${m.label}</button>`).join('')}
                    ${mark ? '<button data-mark="__unmark" class="rm-menu-item"><span class="rm-menu-ic" style="background:#fee2e2;color:#ef4444"><i class="fas fa-flag-checkered"></i></span>Bỏ đánh dấu</button>' : ''}
                </div>
            </div>
        </div>`);
}

// Ô trống thì hiện chữ gợi ý mờ
function markEmpty(root) {
    root.querySelectorAll('[data-live-edit]').forEach(n => {
        n.dataset.empty = isBlank(n) ? '1' : '0';
    });
}

// ---------- Khối "Ghi chú của tôi & sửa đề" ----------
function renderMyBlock(i, q, opts) {
    const box = el('my-block');
    const ek = currentEditKey() || '';
    if (box.dataset.qi === String(i) && (ek === 'note' || ek === 'issue')) return;
    box.dataset.qi = String(i);
    const edited = editOf(i);
    const note = getNote(q.question);
    if (!changed('my', [i, ek, note, getMark(q.question), issueOf(i), edited, opts])) return;
    const issue = issueOf(i);
    box.innerHTML = `
        <div data-live-wrap>
            ${edited || issue ? `<div class="flex items-center gap-2 mb-2 flex-wrap">
                ${edited ? '<span class="rm-chip warn">đề đã được nhóm sửa</span>' : ''}
                ${issue ? '<span class="rm-chip bad">có báo lỗi</span>' : ''}
            </div>` : ''}
            <div class="flex items-center gap-2 mb-1.5 flex-wrap">
                <span class="rm-label">Ghi chú riêng — chỉ mình bạn thấy</span>
                <span data-live-status></span>
                <div class="flex-1"></div>
                <span class="text-[10px] text-muted">đồng bộ với trang làm bài</span>
            </div>
            <div class="rm-md" contenteditable="true" data-live-edit="note"
                 data-placeholder="Ghi lại điều cần nhớ ở câu này… (Ctrl+V dán ảnh)">${renderRich(note)}</div>

            <div class="flex items-center gap-2 mt-4 mb-1.5 flex-wrap">
                <span class="rm-label">Báo lỗi đề — cả nhóm cùng thấy</span>
                <div class="flex-1"></div>
                ${edited ? '<button data-reset-edit class="rm-chip bad"><i class="fas fa-rotate-left"></i>Trả câu về bản gốc</button>' : ''}
            </div>
            <div class="rm-md" contenteditable="true" data-live-edit="issue"
                 data-placeholder="Ví dụ: thiếu dữ kiện, 2 đáp án cùng đúng…">${renderRich(issue)}</div>
            <p class="text-[11px] text-muted mt-3">
                <i class="fas fa-circle-info mr-1"></i>Sửa nội dung câu hỏi: bấm đúp vào câu hỏi ở trên.
                Sửa phương án: rê chuột vào phương án rồi bấm nút bút chì.
            </p>
        </div>`;
    markEmpty(box);
    renderMath(box);
}

// ---------- Đồng hồ bàn luận của cả nhóm ----------
let talkDone = 0, wasUp = false;
export function tickTalk() {
    const chip = el('talk-chip');
    if (!chip) return;
    const until = talkUntil();
    const left = Math.round((until - Date.now()) / 1000);
    if (!until || left < 0) {
        chip.classList.add('hidden');
        // Hết giờ bàn: báo một lần (trước đây chip lặng lẽ biến mất) — chỉ khi vừa hết, không báo lại lúc mới vào phòng
        if (until && until !== talkDone && Date.now() - until < 4000) { talkDone = until; beep('join'); showToast('⏰ Hết giờ bàn.', 'info', 2200); }
        return;
    }
    chip.classList.remove('hidden');
    el('talk-left').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    chip.classList.toggle('urgent', left <= 10);
}

// ---------- Đồng hồ (chỉ chế độ cầm trịch) ----------
export function tickTimer() {
    const ring = el('timer-ring');
    const s = room.session;
    if (!ring) return;
    const i = currentIndex();
    if (!hasSession() || s.ended || isCoop() || !s.deadline || isAnnounced(i)) { ring.classList.add('hidden'); return; }
    const left = (s.deadline - Date.now()) / 1000;
    ring.classList.remove('hidden');
    ring.style.setProperty('--p', Math.max(0, Math.min(100, (left / (s.timerSec || 30)) * 100)));
    ring.querySelector('span').textContent = left > 0 ? Math.ceil(left) : '0';
    ring.classList.toggle('urgent', left <= 5 && left > 0);
    if (left <= 0 && !s.locked && canControl()) updateDoc(refs.session(), { locked: true }).catch(() => {});
    const up = timeUp();
    if (up !== wasUp) { wasUp = up; renderQuiz(); }          // vừa hết giờ: ô đáp án mờ đi ngay, không đợi snapshot
}

// ---------- Sự kiện ----------
// Lời ghim đã ẩn (theo phòng, chỉ trong phiên trình duyệt này)
const pinKey = () => 'roomPinX_' + room.roomId;
const pinDismissed = () => { try { return sessionStorage.getItem(pinKey()) || ''; } catch (e) { return ''; } };

export function initStage() {
    initAnswerHub();
    initScrollHold();
    window.addEventListener('room:minimal', () => { if (hasSession() && !el('quiz-live')?.classList.contains('hidden')) repaintOptions(); });
    el('pinned-note-x')?.addEventListener('click', () => {
        try { sessionStorage.setItem(pinKey(), room.session?.pinnedNote || ''); } catch (e) {}
        el('pinned-note')?.classList.add('hidden');
    });
    el('options-area')?.addEventListener('click', (e) => {
        if (e.target.closest('[contenteditable]') || e.target.closest('[data-edit-opt-text]')) return;
        const btn = e.target.closest('[data-opt]');
        if (btn) submitAnswer(effectiveIndex(), Number(btn.dataset.opt));
    });

    // Điều hướng + gập khối (uỷ quyền trên cả vùng làm bài)
    el('quiz-live')?.addEventListener('click', (e) => {
        const nav = e.target.closest('[data-nav]');
        if (nav) {
            const d = nav.dataset.nav;
            if (d === 'focus') return followHost();
            if (d === 'prev' || d === 'next') return setViewIndex(effectiveIndex() + (d === 'next' ? 1 : -1));
        }
        if (e.target.closest('#question-pill')) {
            const map = el('question-map');
            const opening = map.classList.contains('hidden');
            if (opening) mapFilter = 'all';
            map.innerHTML = questionMapHtml(effectiveIndex());
            map.classList.toggle('hidden');
            if (opening) map.querySelector('.rm-mcell.now')?.scrollIntoView({ block: 'center' });
            return;
        }
        if (e.target.closest('[data-mapclose]')) return void el('question-map').classList.add('hidden');
        const mf = e.target.closest('[data-mapfilter]');
        if (mf) {
            mapFilter = mf.dataset.mapfilter;
            el('question-map').innerHTML = questionMapHtml(effectiveIndex());
            return;
        }
        if (e.target.closest('[data-mapjump]')) {
            el('question-map').classList.add('hidden');
            return jumpToUnanswered();
        }
        const jump = e.target.closest('[data-jump]');
        if (jump) {
            el('question-map').classList.add('hidden');
            return setViewIndex(Number(jump.dataset.jump));
        }
        if (e.target.closest('#left-chip')) return jumpToUnanswered();
        if (e.target.closest('[data-race-toggle]')) return toggleRace(true);
        const src = e.target.closest('[data-qsrc]');
        if (src) return void src.classList.toggle('is-open');
    });
    // Điện thoại: bản đồ câu là tờ trượt có màn mờ (bản 54) -> bấm ra ngoài chỉ ĐÓNG tờ, không "xuyên" xuống chọn nhầm đáp án
    document.addEventListener('click', (e) => {
        const map = el('question-map');
        if (!map || map.classList.contains('hidden') || !matchMedia('(max-width: 767px)').matches) return;
        if (e.target.closest('#question-map, #question-pill')) return;
        map.classList.add('hidden');
        e.stopPropagation();
        e.preventDefault();
    }, true);
    document.addEventListener('click', (e) => {
        if (!e.target.closest('#question-pill') && !e.target.closest('#question-map')) el('question-map')?.classList.add('hidden');
        if (!e.target.closest('[data-mark-toggle]') && !e.target.closest('#mark-menu')) el('mark-menu')?.classList.add('hidden');
    });

    const bar = el('self-bar');
    bar?.addEventListener('click', (e) => {
        const i = effectiveIndex();
        const me = myMember();
        if (e.target.closest('[data-mark-toggle]')) return void el('mark-menu')?.classList.toggle('hidden');
        // Các bước "việc của bạn" (bước 🏁 có data-ready -> rơi xuống nhánh báo xong bên dưới)
        const step = e.target.closest('[data-step]')?.dataset.step;
        const go = (node) => { node?.scrollIntoView({ block: 'center', behavior: 'smooth' }); node?.focus?.({ preventScroll: true }); };
        if (step === 'pick') return void el('options-area')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        if (step === 'why') {
            const w = document.querySelector('#options-area [data-live-edit="why"]');
            if (!w) { showToast('Chọn một đáp án trước đã nhé 👆', 'info', 1600); return void el('options-area')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
            return void go(w);
        }
        if (step === 'write') return void go(document.querySelector('#answer-block [data-live-edit="explain"]'));
        if (step === 'talk') return void focusHub();
        const mk = e.target.closest('[data-mark]');
        if (mk) {
            const reason = mk.dataset.mark;
            setMark(questionAt(i).question, reason);
            memberWrite({ [`marks.q${i}`]: reason === '__unmark' ? null : reason }).catch(() => {});
            el('mark-menu')?.classList.add('hidden');
            return renderQuiz();
        }
        if (e.target.closest('[data-flag]')) return void memberWrite({ [`flags.q${i}`]: !flagOf(me, i) }).catch(() => {});
        if (e.target.closest('[data-slow]')) {
            const on = slowOf(i).some(m => m.uid === uid());
            return void updateDoc(refs.member(), { slow: on ? null : { q: i, at: Date.now() } }).catch(() => {});
        }
        if (e.target.closest('[data-ready]')) return void memberWrite({ [`ready.q${i}`]: !readyOf(me, i) }).catch(() => {});
        if (e.target.closest('[data-unclear]')) return void memberWrite({ [`unclear.q${i}`]: !unclearOf(me, i) }).catch(() => {});
        if (e.target.closest('[data-explain-me]')) {
            const ex = explainerOf(i);
            const mineNow = ex?.uid === uid();
            return void updateDoc(refs.session(), {
                [`explainer.q${i}`]: mineNow ? null : { uid: uid(), name: me?.displayName || 'Ai đó' },
            }).catch(() => {});
        }
    });

    // Bình chọn độ khó (trong bảng phiếu, sau khi chốt)
    el('consensus-bar')?.addEventListener('click', (e) => {
        if (e.target.closest('[data-nudge]') && canControl()) {
            const i = effectiveIndex();
            const who = room.members.filter(isOnline).filter(m => typeof answerOf(m, i)?.i !== 'number' && m.uid !== uid());
            const by = myMember()?.displayName || 'Chủ trì';
            who.forEach(m => updateDoc(refs.member(m.uid), { nudge: { q: i, at: Date.now(), by } }).catch(() => {}));
            return void showToast(who.length ? `🔔 Đã nhắc ${who.length} bạn chọn câu ${i + 1}.` : 'Ai cũng chọn rồi.', 'success', 2200);
        }
        const b = e.target.closest('[data-diff]');
        if (!b) return;
        const i = effectiveIndex();
        const cur = diffOf(myMember(), i);
        memberWrite({ [`diff.q${i}`]: cur === b.dataset.diff ? null : b.dataset.diff }).catch(() => {});
    });

    // Dải viên kẹo: bấm là nhảy tới câu đó
    el('quiz-result')?.addEventListener('click', (e) => {
        if (e.target.closest('#result-allstats')) { toggleAllStats(); renderResults(); }
        if (e.target.closest('#result-notes-btn')) downloadMyNotes();
        if (e.target.closest('#result-review-btn')) window.dispatchEvent(new Event('room:save-review'));
    });

    el('q-track')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-jump]');
        if (b) setViewIndex(Number(b.dataset.jump));
    });

    // Lăn chuột dọc = cuộn dải câu ngang (đề dài mới cần)
    el('q-track')?.addEventListener('wheel', (e) => {
        const t = e.currentTarget;
        if (t.scrollWidth <= t.clientWidth || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
        e.preventDefault();
        t.scrollLeft += e.deltaY;
    }, { passive: false });

    // Bản 54: dải câu tự căn lại về câu đang xem mỗi khi bề ngang của nó đổi (lúc từ ẩn -> hiện, chip bên cạnh
    // đổi cỡ khi font nạp xong, xoay iPad) — trước đây chỉ căn một lần nên có máy thấy toàn câu 25–37 mà không thấy câu đang làm.
    // Người dùng đang tự vuốt dải thì để yên.
    const trk = el('q-track');
    if (trk && window.ResizeObserver) {
        let touched = 0;
        trk.addEventListener('pointerdown', () => { touched = Date.now(); }, { passive: true });
        new ResizeObserver(() => { if (Date.now() - touched > 4000) centerTrack(false); }).observe(trk);
    }
    initRail();

    try { raceOff = localStorage.getItem('roomRaceOff') === '1'; } catch (e) {}

    // --- Sửa tại chỗ: nhận nội dung từ room-editor rồi ghi lên Firestore ---

    // Nội dung ĐANG LƯU của một ô sửa ở câu i — để nối ảnh vào cuối khi ô đó không còn trên màn
    const storedOf = (key, i) => {
        const q = questionAt(i);
        if (key === 'goal') return room.roomDoc?.goal || '';
        if (key === 'explain') return storedExp(i);
        if (key.startsWith('part:')) return partsOf(i)?.['p' + key.slice(5)] || '';
        if (key === 'note') return q ? getNote(q.question) : '';
        if (key === 'issue') return issueOf(i);
        if (key === 'why') return whyOf(myMember(), i);
        if (key.startsWith('extra:')) return q?.[key.slice(6)] || '';
        if (key === 'question') return q?.question || '';
        if (key === 'case') return q?.caseText || q?.case || '';
        if (key.startsWith('optexp:')) return storedExp(i, Number(key.split(':')[1]));
        return null;                                   // chữ phương án: không nối ảnh kiểu này
    };

    window.addEventListener('room:edit', (e) => {
        let { key, html, qi, appendHtml, full } = e.detail || {};
        const i = typeof qi === 'number' ? qi : effectiveIndex();
        if (appendHtml) {
            const cur = storedOf(key, i);
            if (cur === null) return;
            html = sanitizeHtml((cur ? renderRich(cur) : '') + appendHtml);
        }
        if (key === 'goal') return void updateDoc(refs.room(), { goal: html }).catch(() => {});
        const q = questionAt(i);
        if (!q || !hasSession()) return;
        pingTyping(i);
        if (key === 'why') {
            if (!myAnswer(i)) return;
            return void memberWrite({ [`answers.q${i}.why`]: html }).catch(() => {});
        }
        if (key === 'explain') return void saveExp(i, null, html, full).catch(() => {});
        // Bài làm chung nhiều ô (answerFormat): mỗi ô một field — hai người gõ hai ô không đè nhau
        if (key.startsWith('part:')) return void sessionWrite({
            [`parts.q${i}.p${key.slice(5)}`]: html,
            [`notesBy.q${i}`]: { name: myMember()?.displayName || 'Ai đó', at: Date.now() },
        }).catch(() => {});
        // Mở rộng / Ghi nhớ của nhóm (bản 26) — đè bản file, ghi tên người sửa
        if (key === 'extra:expanded' || key === 'extra:note') {
            const f = key.slice(6);
            return void sessionWrite({
                [`extra.q${i}.${f}`]: html,
                [`extraBy.q${i}.${f}`]: { name: myMember()?.displayName || 'Ai đó', at: Date.now() },
            }).catch(() => {});
        }
        if (key === 'note') { setNote(q.question, html); return void renderNotebook(i); }   // đèn 📝 ở mục lục sổ tay
        if (key === 'issue') return void sessionWrite({ [`issues.q${i}`]: html }).catch(() => {});
        if (key === 'question') return void sessionWrite({ [`edits.q${i}.question`]: html }).catch(() => {});
        // Ca lâm sàng: lưu theo CA -> mọi câu trong chùm đổi theo (tên ca giữ chữ trơn)
        if (key === 'case' || key === 'casetitle') {
            const ck = caseKeyAt(i);
            if (!ck) return;
            return void sessionWrite({
                [`caseEdits.${ck}.${key === 'case' ? 'text' : 'title'}`]: key === 'case' ? html : plainOf(html).slice(0, 120),
                [`caseBy.${ck}`]: { name: myMember()?.displayName || 'Ai đó', at: Date.now() },
            }).catch(() => {});
        }
        if (key.startsWith('optexp:')) {
            return void saveExp(i, Number(key.split(':')[1]), html, full).catch(() => {});
        }
        if (key.startsWith('opttext:')) {
            const k = Number(key.split(':')[1]);
            const list = stripOptionLabels(optsOf(q)).slice();
            list[k] = html;
            return void sessionWrite({ [`edits.q${i}.options`]: list }).catch(() => {});
        }
    });

    // Phiếu ca lâm sàng: chấm nhảy câu trong chùm · gập/mở (nhớ theo ca) · trả về bản gốc
    el('case-box')?.addEventListener('click', async (e) => {
        const jump = e.target.closest('[data-case-jump]');
        if (jump) return void setViewIndex(Number(jump.dataset.caseJump));
        const i = effectiveIndex();
        if (e.target.closest('[data-case-fold]')) {
            const ck = caseKeyAt(i);
            caseFold.set(ck, !caseFold.get(ck));
            return void renderCase(i, questionAt(i));
        }
        if (e.target.closest('[data-case-reset]')) {
            const ck = caseKeyAt(i);
            if (!ck || !await showConfirm('Trả ca lâm sàng về bản gốc trong file? Chỗ nhóm đã sửa ở ca này sẽ mất (mọi câu trong chùm).',
                { confirmText: 'Trả về bản gốc', tone: 'warning' })) return;
            caseShown.text = caseShown.title = null;
            sessionWrite({ [`caseEdits.${ck}`]: null, [`caseBy.${ck}`]: null }).catch(() => {});
        }
    });
    // Tên ca một dòng: Enter = xong
    el('case-box')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.closest?.('[data-live-edit="casetitle"]')) { e.preventDefault(); e.target.blur(); }
    });

    // Bấm / chạm ĐÚP vào chữ phương án -> sửa chữ (bản 56, thay bút chì hiện khi rê chuột). Phương án CHƯA chọn thì bấm đúp = chọn nó
    // (chạm 1 lần đã chọn rồi) nên bỏ qua; ô mình đã chọn (bấm lại là no-op) hoặc câu đã khóa thì cho sửa.
    // "Đã chọn từ TRƯỚC cú bấm đầu" phải ghi lại lúc ấn xuống: tới khi sự kiện đúp bắn thì cú bấm đầu đã chọn ô đó rồi (sơn ngay tại máy).
    let press = { idx: -1, mine: false, t: 0 };
    el('options-area')?.addEventListener('pointerdown', (e) => {
        const card = e.target.closest('.rm-ocard');
        if (!card) return;
        const idx = Number(card.dataset.card);
        if (press.idx === idx && Date.now() - press.t < 700) { press.t = Date.now(); return; }      // lần ấn thứ hai của cú đúp
        press = { idx, mine: myAnswer(effectiveIndex())?.i === idx, t: Date.now() };
    }, true);
    window.addEventListener('room:dbl', (e) => {
        const t = e.detail.target.closest?.('#options-area .rm-otext');
        const card = t?.closest('.rm-ocard');
        if (!card || e.detail.target.closest('[data-live-edit], a, img')) return;
        const idx = Number(card.dataset.card);
        const i = effectiveIndex();
        if (canAnswer(i) && !(press.idx === idx && press.mine)) return;
        editingOpt = idx;
        renderQuiz();
    });
    // Nút "✏️ Sửa chữ X" trong khay (và bút chì cũ nếu còn) -> biến chữ của phương án đó thành ô gõ
    el('options-area')?.addEventListener('click', (e) => {
        const pen = e.target.closest('[data-edit-opt-text]');
        if (pen) {
            e.stopPropagation();
            editingOpt = Number(pen.dataset.editOptText);
            return renderQuiz();
        }
    }, true);
    document.addEventListener('focusout', (e) => {
        if (e.target.closest?.('[data-live-edit^="opttext:"]')) {
            editingOpt = null;
            setTimeout(renderQuiz, 250);
        }
    });

    const blockClicks = (e) => {
        const i = effectiveIndex();
        const q = questionAt(i);
        if (!q) return;
        if (e.target.closest('[data-open-chat]')) return void openDiscussion();
        if (e.target.closest('[data-reset-edit]')) return void sessionWrite({ [`edits.q${i}`]: null }).catch(() => {});
    };
    el('answer-block')?.addEventListener('click', blockClicks);
    el('my-block')?.addEventListener('click', blockClicks);
    window.addEventListener('room:view', (e) => { if (hasSession()) setViewIndex(Number(e.detail) || 0); });
    // Qua bộ lập lịch vẽ chung (gộp theo khung hình, hoãn khi đang chạm/cuộn) thay vì vẽ thẳng — tin chat của người khác
    // đến lúc mình đang kéo dải câu / cuộn là thủ phạm làm cử chỉ bị ngắt (study-room-main.js · paintWhenIdle)
    window.addEventListener('room:chat', () => { if (hasSession()) setState({}); });
    el('race')?.addEventListener('click', (e) => {
        const av = e.target.closest('[title]');
        // dòng tóm tắt là nút gập/xổ (room-mobile.js), chỉ mặt người trên đường đua mới mở bảng Nhóm
        if (av && !e.target.closest('[data-race-toggle]') && !e.target.closest('.rm-race-top')) window.dispatchEvent(new CustomEvent('room:panel', { detail: 'members' }));
    });

    // Một vòng duy nhất, tự co giãn: 250ms khi đang có đồng hồ chạy, 1s lúc bình
    // thường, 2s khi tab bị ẩn — thay cho 2 setInterval chạy suốt cả buổi.
    (function tickLoop() {
        tickTimer();
        tickTalk();
        const s = room.session;
        const dangChay = !!(s && !s.ended && ((!isCoop() && s.deadline) || talkUntil() > Date.now()));
        setTimeout(tickLoop, document.hidden ? 2000 : dangChay ? 250 : 1000);
    })();
}
