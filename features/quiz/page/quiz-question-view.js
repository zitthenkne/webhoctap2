// File: features/quiz/page/quiz-question-view.js
// Hiển thị & tương tác với CÂU HỎI hiện tại: render showQuestion, chọn đáp án,
// loại trừ đáp án, trợ giúp 50:50, HUD, tính giờ từng câu, chuyển câu trước/sau.
// Tách từ quiz-page.js — logic giữ nguyên.

import { showToast, showConfirm } from '../../../core/utils.js';
import { openQuestionEditor } from '../quiz-editor.js';
import { state, saveQuizState } from '../quiz-state.js';
import { renderMath, triggerConfetti, parseMarkdown, stripOptionLabels, isMultiAnswer, getCorrectIndexes, isAnswerCorrect } from '../quiz-helpers.js';
import { updateProgressBar, renderQuizProgressBar, syncQuizNavPanel } from '../quiz-ui.js';
import { feedback, announce, getVibrate, scrollQuizTo, scrollQuizToTop, sfx } from './quiz-page-prefs.js';
import { centerQuizCard } from './quiz-center.js';
import { hideCatMeme, preloadCurrentMemes, showCatMeme } from './quiz-cat-meme.js';
import { renderMarkControl, setupMarkControl, refreshMarkedPanel, applyMark } from './quiz-marks.js';
import { renderPersonalNotePanel, setupPersonalNote } from './quiz-notes-panel.js';
import { applyAnnotationsAll, dismissNoteEditor } from './quiz-annotations.js';
import { caseKeyOf, caseCollapseState } from './quiz-cases.js';
import { syncCasePeek } from './quiz-case-peek.js';
import { applyNavVisibility, attachToggleNavEvent } from './quiz-page-setup.js';
import { updateMobileNav } from './quiz-mobile-nav.js';
import { scheduleAutoNext, cancelAutoNext, focusExplanation } from './quiz-auto-next.js';
import { endQuiz } from './quiz-session.js';
import { currentQuizId, pushStudyToCloud } from './quiz-study-sync.js';
import { gradeSrsAnswer } from '../quiz-srs-store.js';
import { isEssay, isPendingEssay } from '../quiz-essay-core.js';
import { essayCardHtml, setupEssay, isEssayRevealed, caseRevealsHtml, noteCaseProgress, lockMcqIfNeeded } from './quiz-essay.js';
import { reasoningCardHtml, revealReasoning } from './quiz-reasoning.js';
// Icon giấy nháp — bản sao của SCRATCH_ICON (page/quiz-tools.js). CỐ Ý không import: offline mà cache lỡ có quiz-tools.js bản cũ
// (thiếu export) thì cả trang làm bài chết trắng; chép 1 chuỗi SVG an toàn hơn.
const SCRATCH_ICON = '<svg class="qt-scratch-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M13.5 2.5h-7a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6"/>'
    + '<path d="M2.5 7h4M2.5 12h4M2.5 17h4"/>'
    + '<path d="M9 17.2c1.1-1.5 2-1.5 2.8 0s1.8 1.5 2.9 0"/>'
    + '<path d="M20.6 3.4a1.5 1.5 0 0 0-2.1 0l-5.6 5.6-.7 2.8 2.8-.7 5.6-5.6a1.5 1.5 0 0 0 0-2.1z"/></svg>';

const escapeHtml = (value) => String(value).replace(/[&<>\"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

// Câu vừa hiển thị trước đó — dùng để biết khi nào THỰC SỰ chuyển sang câu khác
// (để cuộn lên đầu trang) so với khi chỉ vẽ lại cùng một câu (đổi cỡ chữ, ghi chú…).
let _lastShownIndex = -1;

// --- #17: chỉ dùng 1 cột khi bản thân đáp án dài (không tính giải thích) ---
function answersNeedSingleColumn(options) {
    if (!Array.isArray(options)) return false;
    return options.some(opt => {
        const t = String(opt == null ? '' : opt);
        if (t.length > 85) return true;            // đáp án dài
        if (/\n/.test(t)) return true;             // nhiều dòng
        if (/!\[.*?\]\(.*?\)/.test(t)) return true; // có ảnh
        if (/(^|\n)\s*[-*+]\s+/.test(t)) return true; // danh sách
        if (/\|.*\|/.test(t)) return true;         // bảng
        if (/```/.test(t)) return true;            // khối mã / mermaid
        if (/\$\$/.test(t)) return true;           // công thức khối
        return false;
    });
}

// --- Gập/mở khối "Mở rộng kiến thức": nhớ lựa chọn cho các câu sau (lưu trên máy) ---
function kbMoreFolded() {
    try { return localStorage.getItem('quiz_kb_more_folded') === '1'; } catch (e) { return false; }
}
// Điện thoại: giải thích của các đáp án sai mà mình KHÔNG chọn chỉ hiện 2 dòng (CSS) — chạm để đọc hết
let _expPeekWired = false;
function wireExpPeek() {
    if (_expPeekWired) return;
    const sec = document.getElementById('quizSection');
    if (!sec) return;
    sec.addEventListener('click', (e) => {
        const exp = e.target.closest('.option-explanation.exp-wrong-normal');
        if (exp && !String(window.getSelection() || '').trim()) exp.classList.toggle('is-open');
    });
    _expPeekWired = true;
}
function setupKbFold() {
    wireExpPeek();
    const area = document.getElementById('expanded-area');
    const btn = area && area.querySelector('.kb-fold');
    if (!btn) return;
    btn.addEventListener('click', () => {
        const folded = !area.classList.contains('is-folded');
        area.classList.toggle('is-folded', folded);
        btn.setAttribute('aria-expanded', String(!folded));
        const t = btn.querySelector('.kb-fold-txt');
        if (t) t.textContent = folded ? 'Mở' : 'Thu gọn';
        try { localStorage.setItem('quiz_kb_more_folded', folded ? '1' : '0'); } catch (e) { }
    });
}

// Ôn ngắt quãng: nhớ lịch hẹn vừa chấm cho câu này (quiz-boost.js vẽ viên "Hẹn ôn: N ngày nữa"); đúng mà hẹn ≥ 7 ngày thì thêm tiếng "nhớ lâu"
function noteSrs(qText, g) {
    if (!g) return;
    (state._srsNext = state._srsNext || {})[qText] = { ivl: g.ivl, ok: g.isCorrect };
    if (g.isCorrect && g.ivl >= 7) sfx('srsFar');
}

// --- #11: tính thời gian cho từng câu ---
export function accrueTime() {
    if (state._timingIndex !== null && state._timingEnterAt) {
        const dt = Math.max(0, Math.round((Date.now() - state._timingEnterAt) / 1000));
        if (!Array.isArray(state.questionTimes)) state.questionTimes = [];
        state.questionTimes[state._timingIndex] = (state.questionTimes[state._timingIndex] || 0) + dt;
    }
}
function startTiming(idx) {
    accrueTime();
    state._timingIndex = idx;
    state._timingEnterAt = Date.now();
}

// --- #2: cập nhật thanh HUD dính ---
function updateHud() {
    const hud = document.getElementById('quiz-hud');
    if (hud) hud.style.display = '';
    const counter = document.getElementById('hud-counter');
    const fill = document.getElementById('hud-progress-fill');
    const total = state.questions.length;
    if (counter) counter.textContent = `Câu ${state.currentIndex + 1}/${total}`;
    const answered = state.userAnswers.filter(a => a !== null && a !== undefined).length;
    if (fill) fill.style.width = (total ? Math.round((answered / total) * 100) : 0) + '%';
}

// --- #4: loại trừ đáp án (gạch bỏ) + chạm để khôi phục ---
function applyEliminatedStyles() {
    const elim = state.eliminatedAnswers[state.currentIndex] || [];
    document.querySelectorAll('.answer-btn').forEach(btn => {
        const idx = parseInt(btn.getAttribute('data-index'));
        btn.classList.toggle('answer-eliminated', elim.includes(idx));
    });
}
function toggleEliminate(idx) {
    // Chỉ cho loại trừ khi câu CHƯA trả lời
    const ans = state.userAnswers[state.currentIndex];
    if (ans !== null && ans !== undefined) return;
    const cur = state.eliminatedAnswers[state.currentIndex] || [];
    if (cur.includes(idx)) {
        state.eliminatedAnswers[state.currentIndex] = cur.filter(i => i !== idx);
    } else {
        state.eliminatedAnswers[state.currentIndex] = [...cur, idx];
    }
    sfx(cur.includes(idx) ? 'unstrike' : 'strike');
    applyEliminatedStyles();
    if (getVibrate() && navigator.vibrate) navigator.vibrate(10);
    saveQuizState();
}
// Khóa nút đáp án SAU KHI trả lời bằng class thay vì thuộc tính `disabled`.
// Lý do: nút <button disabled> bị trình duyệt chặn luôn việc bôi đen chữ bên trong,
// khiến không thể ghi chú lên đáp án/giải thích. Việc chặn chọn lại đáp án đã được
// bảo đảm bởi guard `userAnswers !== null` trong handleAnswerClick & toggleEliminate.
function setAnswerLock(btn, locked) {
    if (!btn) return;
    btn.classList.toggle('answer-locked', !!locked);
    btn.setAttribute('aria-disabled', locked ? 'true' : 'false');
}

function setupAnswerInteractions() {
    applyEliminatedStyles();
    document.querySelectorAll('.answer-btn').forEach(btn => {
        const idx = parseInt(btn.getAttribute('data-index'));
        let pressTimer = null;
        let cueTimer = null;
        let longPressed = false;
        let pStartX = 0, pStartY = 0;
        // Kích hoạt gạch bỏ MỘT lần cho mỗi cú giữ (khóa longPressed chống double-toggle:
        // trên Android timer 380ms + sự kiện contextmenu có thể cùng bắn -> nếu toggle 2 lần
        // sẽ hòa nhau = như chưa làm gì. Ở đây cái nào tới trước thì làm, cái sau bị chặn).
        const triggerLong = () => {
            if (longPressed) return;
            longPressed = true;
            if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
            if (cueTimer) { clearTimeout(cueTimer); cueTimer = null; }
            btn.classList.remove('answer-holding');
            if (getVibrate() && navigator.vibrate) navigator.vibrate(18);
            toggleEliminate(idx);
        };
        const startPress = (e) => {
            // Bỏ chuột phải (đã có contextmenu lo) và câu đã trả lời (không cho gạch nữa)
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            const ans = state.userAnswers[state.currentIndex];
            if (ans !== null && ans !== undefined) return;
            longPressed = false;
            pStartX = e.clientX; pStartY = e.clientY;
            // Phản hồi khi bắt đầu giữ: vòng đỏ lớn dần trong 380ms -> biết là đang gạch.
            // Cảm ứng: chờ 120ms mới hiện vòng + rung. Ngón đang CUỘN/CHẠM NHANH đã buông hoặc
            // bị hủy trước đó -> hết cảnh lướt trang / chọn đáp án mà ô cứ nháy đỏ như sắp gạch.
            const touch = e.pointerType === 'touch';
            const cue = () => {
                cueTimer = null;
                btn.classList.add('answer-holding');
                if (getVibrate() && navigator.vibrate) navigator.vibrate(6);
            };
            if (touch) cueTimer = setTimeout(cue, 120); else cue();
            pressTimer = setTimeout(triggerLong, touch ? 500 : 380);
        };
        const cancelPress = () => {
            if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
            if (cueTimer) { clearTimeout(cueTimer); cueTimer = null; }
            btn.classList.remove('answer-holding');
        };
        const movePress = (e) => {
            // chỉ hủy nếu di chuyển đáng kể (cuộn trang), bỏ qua rung tay nhẹ
            if (Math.abs(e.clientX - pStartX) > 12 || Math.abs(e.clientY - pStartY) > 12) cancelPress();
        };
        btn.addEventListener('pointerdown', startPress);
        btn.addEventListener('pointerup', cancelPress);
        btn.addEventListener('pointermove', movePress);
        btn.addEventListener('pointercancel', cancelPress);
        btn.addEventListener('pointerleave', cancelPress);
        // Giữ lâu trên cảm ứng (Android) / chuột phải (desktop) đều bắn contextmenu -> gạch bỏ.
        // Có khóa longPressed nên không đụng với timer 380ms.
        btn.addEventListener('contextmenu', (e) => { e.preventDefault(); triggerLong(); });
        btn.addEventListener('click', (e) => {
            // Vừa giữ lâu -> đã loại trừ, không tính là chọn
            if (longPressed) { e.preventDefault(); e.stopImmediatePropagation(); longPressed = false; return; }
            // Đang bôi đen chữ trong đáp án (để ghi chú) -> không tính là chọn đáp án
            const sel = window.getSelection();
            if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
                e.preventDefault(); e.stopImmediatePropagation(); return;
            }
            // Chạm vào đáp án đã loại -> KHÔI PHỤC thay vì chọn (tránh chọn nhầm)
            const elim = state.eliminatedAnswers[state.currentIndex] || [];
            if (elim.includes(idx)) {
                e.preventDefault(); e.stopImmediatePropagation();
                toggleEliminate(idx);
                return;
            }
            handleAnswerClick(e);
        });
    });
}

// 50:50 loại một phương án: khóa + gạch mờ phần đáp án, nhưng HIỆN "Tại sao sai" ngay trong ô
// để hiểu vì sao nó bị loại. (.opacity-20 giữ làm dấu "đã bị 50:50" cho CSS cũ; .is-5050-out trả lại độ rõ.)
function mark5050Out(btn, idx, question) {
    btn.disabled = true;
    btn.classList.add('opacity-20', 'is-5050-out', 'border-gray-300', 'cursor-not-allowed');
    btn.classList.remove('hover:bg-[#FFB6C1]/50', 'hover:border-[#FF69B4]', 'hover:scale-[1.01]', 'hover:-translate-y-0.5');
    const expDiv = btn.querySelector('.option-explanation');
    if (!expDiv || !expDiv.classList.contains('hidden')) return; // đã trả lời: giải thích đã vẽ sẵn
    const why = question && question.optionExplanations && question.optionExplanations[idx]
        && String(question.optionExplanations[idx]).trim();
    expDiv.innerHTML = '<span class="font-semibold text-xs uppercase tracking-wider block mb-1 opacity-80"><i class="fas fa-life-ring mr-1"></i>50:50 loại · Tại sao sai:</span>'
        + (why ? parseMarkdown(why) : '<span class="exp-5050-none">Bộ đề chưa có giải thích riêng cho phương án này.</span>');
    expDiv.className = 'option-explanation exp-5050 mt-2 text-sm md:text-base font-normal border-t pt-1.5 transition-all duration-300';
    if (why) renderMath(expDiv);
}

export function handle5050Help() {
    if (state.userAnswers[state.currentIndex] !== null || state.used5050Questions[state.currentIndex]) return;
    const correctAnswerIdx = state.questions[state.currentIndex].correctAnswerIndex;
    const answerBtns = document.querySelectorAll('.answer-btn');
    if (answerBtns.length <= 2) {
        showToast('Không thể sử dụng 50:50 khi số đáp án ít hơn hoặc bằng 2!');
        return;
    }

    const incorrectIndices = [];
    answerBtns.forEach((btn, idx) => {
        if (idx !== correctAnswerIdx) {
            incorrectIndices.push(idx);
        }
    });

    for (let i = incorrectIndices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [incorrectIndices[i], incorrectIndices[j]] = [incorrectIndices[j], incorrectIndices[i]];
    }

    const toHide = incorrectIndices.slice(0, 2);

    const question = state.questions[state.currentIndex];
    answerBtns.forEach((btn, idx) => {
        if (toHide.includes(idx)) mark5050Out(btn, idx, question);
    });

    state.used5050Questions[state.currentIndex] = toHide;

    const btn5050 = document.getElementById('help-5050-btn');
    if (btn5050) {
        btn5050.disabled = true;
        btn5050.classList.add('opacity-50', 'cursor-not-allowed');
        btn5050.classList.remove('hover:bg-blue-100');
    }

    // Pill độ chắc chắn -> trạng thái tự động "Đã dùng trợ giúp" (khóa, không bấm đổi nữa)
    const confBtn = document.getElementById('confidence-toggle');
    if (confBtn) {
        confBtn.classList.remove('conf-guess');
        confBtn.classList.add('conf-helped');
        confBtn.disabled = true;
        confBtn.setAttribute('title', 'Bạn đã dùng trợ giúp 50:50 cho câu này');
        confBtn.innerHTML = '<i class="fas fa-life-ring"></i> Đã dùng trợ giúp';
    }

    // Tự đánh dấu câu là "Hay, để dành xem lại" — không ghi đè nếu đã được đánh dấu lý do khác
    let autoMarked = false;
    if (!state.markedQuestions.includes(state.currentIndex)) {
        applyMark(state.currentIndex, 'interesting');
        autoMarked = true;
        const markControl = document.getElementById('mark-control');
        if (markControl) {
            markControl.outerHTML = renderMarkControl();
            setupMarkControl();
        }
        refreshMarkedPanel();
    }

    showToast(autoMarked
        ? 'Đã loại 2 đáp án sai • Đánh dấu câu "Hay, để dành xem lại"'
        : 'Đã loại bỏ 2 đáp án sai!');
}

// Đếm số từ của câu hỏi (bỏ markdown/HTML/công thức để đếm sát thực tế)
function countQuestionWords(raw) {
    if (!raw) return 0;
    const text = String(raw)
        .replace(/\$[^$]*\$/g, ' ')        // công thức KaTeX $...$
        .replace(/`[^`]*`/g, ' ')          // code inline
        .replace(/<[^>]+>/g, ' ')          // thẻ HTML
        .replace(/[#*_>~\-\[\]()!]/g, ' ') // ký hiệu markdown
        .trim();
    if (!text) return 0;
    return text.split(/\s+/).length;
}

// Chọn cỡ chữ câu hỏi theo lựa chọn người dùng + độ dài câu.
// Câu > 40 từ giảm 1 bậc, > 80 từ giảm 2 bậc (tự co thêm trên mobile nhờ lớp responsive).
function getQuestionSizeClass(fontSize, rawQuestion) {
    // Thang cỡ chữ từ nhỏ -> lớn (mobile : md trở lên)
    const ladder = [
        'text-sm md:text-base',
        'text-base md:text-lg',
        'text-lg md:text-xl',
        'text-lg md:text-2xl',  // = "normal" mặc định
        'text-xl md:text-2xl',
        'text-2xl md:text-3xl', // = "large"
    ];
    const baseIdx = fontSize === 'small' ? 1 : fontSize === 'large' ? 5 : 3;
    const words = countQuestionWords(rawQuestion);
    let drop = 0;
    if (words > 80) drop = 2;
    else if (words > 40) drop = 1;
    const idx = Math.max(0, baseIdx - drop);
    return ladder[idx];
}

// Mạng yếu: ảnh trong đề / giải thích tải muộn, hiện ra là đẩy cả thẻ nhảy (giật cả màn hình khi chuyển câu, khi chọn
// đáp án xong hiện giải thích). Lúc rảnh tải sẵn ảnh của câu đang xem (cả phần giải thích) + câu kế tiếp vào cache.
const _warmedQs = new WeakSet();
function warmQuestionImages(idx) {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 300));
    idle(() => {
        for (const i of [idx, idx + 1]) {
            const q = state.questions[i];
            if (!q || typeof q !== 'object' || _warmedQs.has(q)) continue;
            _warmedQs.add(q);
            const raw = [q.caseText, q.question, ...(q.answers || q.options || []), q.explanation, ...(q.optionExplanations || []), q.note, q.expanded]
                .filter(s => typeof s === 'string' && s).join('\n\n');
            if (!/!\[|<img/i.test(raw)) continue;
            for (const m of parseMarkdown(raw).matchAll(/<img[^>]+src="([^"]+)"/g)) {
                const src = m[1].replace(/&amp;/g, '&');
                if (!src.startsWith('data:')) new Image().src = src;
            }
        }
    });
}

export function showQuestion() {
    dismissNoteEditor(); // lưu ghi chú cụm từ của câu cũ trước khi thay DOM
    // Đang làm bài -> mở khóa nhóm điều khiển làm bài trong bảng thiết lập
    document.body.classList.add('quiz-active');
    // Chỉ cuộn lên đầu khi THỰC SỰ chuyển sang câu khác (không cuộn khi vẽ lại cùng câu
    // do đổi cỡ chữ / thêm ghi chú…) để nội dung câu hỏi luôn nằm gọn ở giữa màn hình.
    const indexChanged = _lastShownIndex !== state.currentIndex;
    // Hướng trượt: tiến (câu sau) trượt vào từ phải, lùi (câu trước) từ trái.
    const slideDir = state.currentIndex >= _lastShownIndex ? 'next' : 'prev';
    if (indexChanged && _lastShownIndex >= 0) { sfx(slideDir); announce(`Câu ${state.currentIndex + 1} trên ${state.questions.length}`); }   // tiếng "vút" trái/phải theo hướng chuyển câu (vào phiên thì im) + báo cho trình đọc màn hình
    _lastShownIndex = state.currentIndex;
    // Sang câu con khác của CÙNG ca: tình huống đã đọc rồi -> không kéo về đầu trang
    // (phải lướt qua cả ca lần nữa); sau khi vẽ sẽ cuộn thẳng tới đề bài.
    const prevPanelEarly = indexChanged ? document.getElementById('clinical-case-panel') : null;
    const nextCaseKey = caseKeyOf(state.questions[state.currentIndex]);
    const stayInCase = !!(prevPanelEarly && nextCaseKey && prevPanelEarly.getAttribute('data-case-id') === nextCaseKey);
    // Đang ở XA đầu trang (cuối thẻ có Mở rộng dài): nhảy thẳng lên đầu TRƯỚC khi thay thẻ. Thẻ mới ngắn hơn hẳn nên nếu
    // thay trước, vị trí cuộn vượt quá đáy trang -> iPad nảy/kẹp lại bằng hoạt ảnh, lộ nền trơn bên dưới kéo lên một khúc.
    // Quãng gần thì cuộn mượt SAU khi thay (xem scrollQuizTo).
    if (indexChanged) {
        hideCatMeme();
        if (window.scrollY > Math.min(260, window.innerHeight * 0.3)) {
            // Cùng ca: khung ca đứng yên nên đề bài mới nằm đúng chỗ đề bài cũ -> đưa tới đó, khỏi vượt đáy
            const qt = stayInCase ? document.querySelector('#quizSection .question-text') : null;
            window.scrollTo(0, qt ? Math.max(0, qt.getBoundingClientRect().top + window.scrollY - (window.innerWidth < 768 ? 72 : 16)) : 0);
        }
    }
    // Vẽ lại câu = mọi đếm ngược "tự chuyển câu" của câu cũ đều hết hiệu lực
    cancelAutoNext();
    // Tải trước meme cho câu này ngay khi đang đọc đề -> trả lời là hiện liền, không trễ
    preloadCurrentMemes();
    warmQuestionImages(state.currentIndex);
    updateProgressBar();
    const question = state.questions[state.currentIndex];
    const quizSection = document.getElementById('quizSection');

    let aSizeClass = 'text-base md:text-lg';
    if (state.currentFontSize === 'small') {
        aSizeClass = 'text-sm md:text-base';
    } else if (state.currentFontSize === 'large') {
        aSizeClass = 'text-lg md:text-xl';
    }
    // Cỡ chữ câu hỏi "thông minh": câu dài thì tự thu nhỏ 1–2 bậc cho dễ đọc,
    // đặc biệt trên màn hình nhỏ. Vẫn tôn trọng lựa chọn A-/A/A+ của người dùng.
    const qSizeClass = getQuestionSizeClass(state.currentFontSize, question && question.question);

    if (!question || !question.question) {
        quizSection.innerHTML = `<p class="text-red-500 text-center p-6">Lỗi: Không thể tải dữ liệu câu hỏi. Dữ liệu có thể bị hỏng.</p>`;
        return;
    }

    // Câu tự luận (không phương án): ô bài làm thay cho ô đáp án — xem quiz-essay.js
    const essay = isEssay(question);
    // Ca mở dần: ghi nhận đã xem tới câu này (có thể khóa các câu trước) TRƯỚC khi vẽ
    noteCaseProgress(state.currentIndex);
    const answerOptions = essay ? [] : stripOptionLabels(question.answers || question.options);
    if (!answerOptions || !Array.isArray(answerOptions)) {
        quizSection.innerHTML = `<p class="text-red-500 text-center p-6">Lỗi: Câu hỏi này không có đáp án. Dữ liệu có thể bị hỏng.</p>`;
        return;
    }

    let title = state.quizMode === 'practice'
        ? (state._pickInfo ? `${state._pickInfo.wrong ? 'Câu sai' : 'Câu từ tìm kiếm'} ${state.currentIndex + 1}<span class="q-of"> / ${state.questions.length}</span>` : 'Luyện tập lại')
        : `Câu hỏi ${state.currentIndex + 1}<span class="q-of"> / ${state.questions.length}</span>`;
    saveQuizState();

    startTiming(state.currentIndex);

    // #17: chỉ chuyển 1 cột khi BẢN THÂN đáp án dài (không tính phần giải thích),
    // để câu trả lời ngắn vẫn giữ bố cục 2 cột đồng nhất kể cả khi hiện giải thích.
    const useSingleCol = answersNeedSingleColumn(answerOptions);
    const answersGridClass = useSingleCol ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-1 md:grid-cols-2 gap-4';

    // Câu nhiều đáp án đúng: chỉ bật khi câu có trường correctAnswerIndexes.
    // Ô đáp án đổi thành hình vuông (checkbox) + có badge nhắc "chọn nhiều".
    const isMulti = isMultiAnswer(question);
    const letterShape = isMulti ? 'rounded-md' : 'rounded-full';
    const multiCount = isMulti ? getCorrectIndexes(question).length : 0;

    // #7: trạng thái nút độ chắc chắn (mặc định "chắc chắn", ẩn mình)
    const isGuess = state.confidence[state.currentIndex] === 'guess';
    // Đã dùng 50:50 cho câu này -> pill chuyển sang trạng thái tự động "Đã dùng trợ giúp" (khóa lại)
    const usedHelp = !!state.used5050Questions[state.currentIndex];

    // Tên bộ đề hiển thị tinh tế phía trên "Câu hỏi N" (eyebrow nhỏ, 1 dòng, tự cắt nếu dài)
    const setName = (state.quizData && state.quizData.title) ? String(state.quizData.title).trim() : '';
    const setNameSafe = setName
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    // Khung "Ca lâm sàng" dùng chung cho các câu cùng caseId — luôn hiện, có nút thu gọn.
    const caseText = question.caseText ? String(question.caseText).trim() : '';
    let casePanelHtml = '';
    if (caseText) {
        const caseKey = caseKeyOf(question);
        // Bản D1: điện thoại + câu con thứ 2 trở đi → mặc định GẬP (cả ca ~560px chiếm trọn màn, câu hỏi nằm dưới màn, mỗi câu con lại phải cuộn qua ca).
        // Người dùng bấm "Mở ca" / "Thu gọn" thì nhớ theo ca (caseCollapseState) và tôn trọng lựa chọn đó.
        const savedCollapse = caseKey ? caseCollapseState[caseKey] : undefined;
        const collapsed = savedCollapse !== undefined ? !!savedCollapse : (window.innerWidth < 768 && (question.__caseSeq || 0) > 1);
        const caseTitleRaw = (question.caseTitle && String(question.caseTitle).trim()) || 'Ca lâm sàng';
        const caseTitleSafe = caseTitleRaw
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const caseKeySafe = caseKey
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const caseTotal = question.__caseTotal || 0;
        const caseSeq = question.__caseSeq || 0;
        const seqLabel = (caseTotal > 1)
            ? `Câu ${caseSeq}/${caseTotal} trong ca` : '';
        // Điều hướng nhanh giữa các câu con cùng ca (các câu cùng caseId đứng liền nhau):
        // chấm số nhảy thẳng tới câu, tô theo trạng thái đã/chưa trả lời + câu hiện tại.
        let caseDotsHtml = '';
        if (caseTotal > 1 && caseSeq >= 1) {
            const firstIdx = state.currentIndex - (caseSeq - 1);
            let dots = '';
            for (let k = 0; k < caseTotal; k++) {
                const gi = firstIdx + k;
                const answered = state.userAnswers[gi] !== null && state.userAnswers[gi] !== undefined;
                const isCur = gi === state.currentIndex;
                const cls = isCur
                    ? 'bg-cyan-600 text-white border-cyan-600 ring-2 ring-cyan-300'
                    : (answered ? 'bg-cyan-100 text-cyan-700 border-cyan-300' : 'bg-white/70 text-cyan-500 border-cyan-200 hover:bg-cyan-100');
                // Lớp trạng thái cùng ngữ nghĩa với bảng số câu (quiz-ui.js navStateClass)
                const st = isCur ? 'is-current'
                    : !answered ? ''
                        : (!state.quizOptions.showAnswerImmediately || isPendingEssay(state.questions[gi], state.userAnswers[gi])) ? 'is-answered'
                            : (isAnswerCorrect(state.questions[gi], state.userAnswers[gi]) ? 'is-correct' : 'is-wrong');
                dots += `<button type="button" class="case-dot ${st} w-7 h-7 rounded-full border text-xs font-bold transition ${cls}" data-case-jump="${gi}" title="Tới câu ${k + 1} của ca"${isCur ? ' aria-current="true"' : ''}>${k + 1}</button>`;
            }
            caseDotsHtml = `<div class="case-dots mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Điều hướng câu trong ca">${dots}</div>`;
        }
        casePanelHtml = `
        <div id="clinical-case-panel" class="clinical-case mb-5 rounded-xl border border-cyan-200 bg-cyan-50/70 p-4 shadow-sm${caseSeq === 1 && caseTotal > 1 ? ' case-new' : ''}${collapsed ? ' is-collapsed' : ''}" data-case-id="${caseKeySafe}" data-case-total="${caseTotal}">
            <div class="flex items-start justify-between gap-2">
                <div class="flex items-start gap-2 min-w-0 text-cyan-800">
                    <i class="fas fa-notes-medical flex-shrink-0 mt-0.5"></i>
                    <span class="font-bold leading-snug break-words min-w-0">${caseTitleSafe}</span>
                    ${seqLabel ? `<span class="hidden sm:inline-block flex-shrink-0 px-2 py-0.5 rounded-full bg-cyan-100 text-cyan-700 text-xs font-semibold border border-cyan-200">${seqLabel}</span>` : ''}
                </div>
                <button type="button" id="case-toggle-btn" class="flex-shrink-0 inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg border border-cyan-300 text-cyan-700 bg-white/70 hover:bg-cyan-100 transition text-xs font-semibold" aria-expanded="${collapsed ? 'false' : 'true'}" title="Ẩn/hiện nội dung ca lâm sàng">
                    <i class="fas fa-chevron-${collapsed ? 'down' : 'up'}"></i>
                    <span class="case-toggle-label hidden sm:inline">${collapsed ? 'Mở ca' : 'Thu gọn'}</span>
                </button>
            </div>
            ${seqLabel ? `<div class="sm:hidden mt-1 text-xs font-semibold text-cyan-700">${seqLabel}</div>` : ''}            <div id="case-body" data-annot="case" class="case-body mt-3 text-gray-800 leading-relaxed max-h-72 overflow-y-auto pr-1 ${collapsed ? 'hidden' : ''}">${parseMarkdown(caseText)}${caseRevealsHtml(state.currentIndex)}</div>
            ${caseDotsHtml}
            <div class="case-resize" role="separator" aria-orientation="horizontal" tabindex="0"
                aria-label="Kéo để chỉnh chiều cao khung ca" title="Kéo để chỉnh chiều cao khung ca · bấm đúp để về mặc định"><i class="fas fa-grip-lines"></i></div>
        </div>`;
    }

    // Chuyển câu mà vẫn ở CÙNG ca: nhớ vị trí cuộn của khung ca để vẽ lại không nhảy về đầu
    const prevCasePanel = document.getElementById('clinical-case-panel');
    const prevCaseKey = prevCasePanel ? prevCasePanel.getAttribute('data-case-id') : null;
    const prevCaseBody = document.getElementById('case-body');
    const prevCaseScroll = prevCasePanel ? [prevCasePanel.scrollTop, prevCaseBody ? prevCaseBody.scrollTop : 0] : null;

    quizSection.innerHTML = `
    <div class="bg-white rounded-2xl shadow-lg p-6 quiz-card">
        <div class="flex justify-between items-start gap-3 mb-4">
            <div class="min-w-0 flex-1">
                ${setNameSafe ? `<div class="quiz-setname focus-hide" title="${setNameSafe}"><i class="fas fa-book-open"></i><span class="quiz-setname-text">${setNameSafe}</span></div>` : ''}
                <h2 class="quiz-question-heading text-xl font-bold text-gray-700">${title}</h2>
            </div>
            <div class="q-head-tools">
                <button type="button" id="listen-btn" class="q-tool-btn" title="Nghe đọc câu hỏi (phím R) · bấm giữ để đổi giọng" aria-label="Nghe đọc câu hỏi" aria-pressed="false"><i class="fas fa-volume-up"></i></button>
                <button type="button" id="copy-q-btn" class="q-tool-btn" title="Sao chép câu hỏi + đáp án (phím K)" aria-label="Sao chép câu hỏi và đáp án"><i class="fas fa-copy"></i></button>
                <button type="button" id="pen-btn" class="q-tool-btn" title="Bút tô nhanh — vuốt Apple Pencil / kéo chuột qua chữ là tô, ghi chú (phím J)" aria-label="Bút tô nhanh" aria-pressed="${document.body.classList.contains('qz-pen-on')}"><i class="fas fa-highlighter"></i></button>
                <button type="button" id="scratch-btn" class="q-tool-btn" title="Giấy nháp — viết bằng Apple Pencil / bút / ngón tay (phím W)" aria-label="Giấy nháp" aria-pressed="false">${SCRATCH_ICON}</button>
                <button type="button" id="calc-btn" class="q-tool-btn" title="Máy tính + công thức y khoa (phím L)" aria-label="Máy tính" aria-pressed="false"><i class="fas fa-calculator"></i></button>
                <button type="button" id="edit-question-btn" class="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-lg border border-pink-300 text-[#FF69B4] bg-pink-50 hover:bg-pink-100 hover:text-pink-600 transition" title="Sửa đáp án, giải thích, ghi chú, mở rộng cho câu này" aria-label="Sửa câu hỏi">
                    <i class="fas fa-pen-to-square"></i>
                </button>
            </div>
        </div>
        <div class="quiz-meta-chips mb-2 flex flex-wrap items-center gap-2 focus-hide">
            ${question.mixFrom?.title && String(question.mixFrom.title).trim() ? `<span class="inline-block px-3 py-1 rounded-full bg-violet-100 text-violet-700 text-xs font-semibold border border-violet-200 max-w-full truncate"><i class="fas fa-shuffle mr-1"></i> <span class="chip-k">Bộ đề: </span>${escapeHtml(String(question.mixFrom.title).trim())}</span>` : ''}
            ${question.topic && String(question.topic).trim() && String(question.topic).trim().toLowerCase() !== 'chung' ? `<span class="inline-block px-3 py-1 rounded-full bg-blue-100 text-blue-700 text-xs font-semibold border border-blue-200"><i class="fas fa-tag mr-1"></i> <span class="chip-k">Chủ đề: </span>${question.topic}</span>` : ''}
            ${question.level && question.level.trim() ? `<span class="inline-block px-3 py-1 rounded-full bg-purple-100 text-purple-700 text-xs font-semibold border border-purple-200"><i class="fas fa-layer-group mr-1"></i> <span class="chip-k">Mức độ: </span>${question.level}</span>` : ''}
            ${question.source && question.source.trim() ? `<span class="inline-block px-3 py-1 rounded-full bg-pink-100 text-pink-700 text-xs font-semibold border border-pink-200"><i class="fas fa-book mr-1"></i> <span class="chip-k">Nguồn: </span>${question.source}</span>` : ''}
            ${state.streak > 0 ? `<span id="streak-badge" class="inline-block px-3 py-1 rounded-full bg-orange-100 text-orange-700 text-xs font-semibold border border-orange-200 animate-pulse"><i class="fas fa-fire mr-1 text-orange-500 animate-bounce"></i> Chuỗi đúng: ${state.streak}</span>` : ''}
            ${essay ? '<span class="q-essay-chip"><i class="fas fa-pen"></i> Tự luận</span>' : ''}
            ${Number(question.maxScore) > 0 ? `<span class="q-essay-chip is-pts">${String(question.maxScore).replace('.', ',')} điểm</span>` : ''}
            ${isMulti ? `<span class="inline-block px-3 py-1 rounded-full bg-teal-100 text-teal-700 text-xs font-semibold border border-teal-200"><i class="fas fa-list-check mr-1"></i> Chọn nhiều đáp án${multiCount ? ` (chọn ${multiCount})` : ''}</span>` : ''}
        </div>
        ${casePanelHtml}
        <div class="question-text font-semibold text-gray-800 my-6 text-left ${qSizeClass}" data-annot="q">${parseMarkdown(question.question)}</div>
        <div id="answers-container" class="${answersGridClass}">
            ${answerOptions.map((answer, index) => `
                <button class="answer-btn p-4 border border-pink-200 rounded-xl text-left hover:bg-[#FFB6C1]/50 hover:border-[#FF69B4] hover:scale-[1.01] hover:-translate-y-0.5 transition-all ${aSizeClass}" data-index="${index}">
                    <div class="flex items-start">
                        <span class="answer-letter inline-block w-8 h-8 ${letterShape} bg-pink-50 text-[#FF69B4] border border-pink-200 text-center leading-7 font-bold mr-2 text-sm flex-shrink-0">${String.fromCharCode(65 + index)}</span>
                        <div class="flex-1">
                            <div class="answer-content" data-annot="a${index}">${parseMarkdown(answer)}</div>
                            <div class="option-explanation mt-2 text-xs md:text-sm font-normal border-t pt-1.5 border-dashed border-gray-300/30 hidden transition-all duration-300" data-annot="oe${index}"></div>
                        </div>
                    </div>
                </button>
            `).join('')}
        </div>
        ${isMulti ? `
        <div id="multi-confirm-wrap" class="mt-4 flex justify-end">
            <button type="button" id="multi-confirm-btn" class="px-5 py-2 rounded-lg bg-[#FF69B4] text-white font-semibold hover:bg-opacity-80 transition disabled:opacity-40 disabled:cursor-not-allowed" disabled>
                <i class="fas fa-check-double mr-2"></i>Xác nhận đáp án
            </button>
        </div>` : ''}
        <div class="q-tools mt-4 flex flex-wrap justify-between items-center gap-2">
            <button type="button" id="confidence-toggle" class="${usedHelp ? 'conf-helped' : (isGuess ? 'conf-guess' : '')}" ${usedHelp ? 'disabled' : ''} title="${usedHelp ? 'Bạn đã dùng trợ giúp 50:50 cho câu này' : 'Đánh dấu nếu bạn chỉ đoán câu này — sẽ được gợi ý ôn lại ở phần kết quả'}">
                <i class="fas ${usedHelp ? 'fa-life-ring' : (isGuess ? 'fa-dice' : 'fa-circle-check')}"></i> ${usedHelp ? 'Đã dùng trợ giúp' : (isGuess ? 'Đoán' : 'Chắc chắn')}
            </button>
            <div class="flex flex-wrap justify-end gap-2">
            <button type="button" id="help-5050-btn" class="px-4 py-2 rounded-lg border border-blue-400 text-blue-700 bg-blue-50 hover:bg-blue-100 transition flex items-center gap-2">
                <i class="fas fa-life-ring"></i> Trợ giúp 50:50
            </button>
            ${renderMarkControl()}
            </div>
        </div>
        ${reasoningCardHtml(question)}
        ${question.note && question.note.trim() ? `
        <div id="explanation-area" class="kb-card kb-memo hidden">
            <div class="kb-head">
                <span class="kb-ic" aria-hidden="true"><i class="fas fa-lightbulb"></i></span>
                <span class="kb-title">Ghi nhớ</span>
                <span class="kb-sub">mẹo nhớ nhanh</span>
            </div>
            <div class="kb-body" data-annot="note">${parseMarkdown(question.note)}</div>
        </div>` : `<div id="explanation-area" class="hidden"></div>`}
        <div id="expanded-area" class="kb-card kb-more hidden${kbMoreFolded() ? ' is-folded' : ''}">
            <button type="button" class="kb-head kb-fold" aria-expanded="${kbMoreFolded() ? 'false' : 'true'}" title="Gập / mở phần mở rộng (nhớ cho các câu sau)">
                <span class="kb-ic" aria-hidden="true"><i class="fas fa-book-open"></i></span>
                <span class="kb-title">Mở rộng kiến thức</span>
                <span class="kb-fold-txt">${kbMoreFolded() ? 'Mở' : 'Thu gọn'}</span>
                <i class="fas fa-chevron-down kb-chev" aria-hidden="true"></i>
            </button>
            <div class="kb-body" data-annot="expand">${question.expanded ? parseMarkdown(question.expanded) : ''}</div>
        </div>
        <div class="quiz-card-nav mt-8 flex justify-between">
            <button id="prevBtn" class="px-6 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition ${state.currentIndex === 0 || state.quizMode === 'practice' ? 'invisible' : ''}">
                <i class="fas fa-arrow-left mr-2"></i>Câu trước
            </button>
            <button id="nextBtn" class="px-6 py-2 bg-[#FF69B4] text-white rounded-lg hover:bg-opacity-80 transition hidden">
                ${state.currentIndex === state.questions.length - 1 ? 'Nộp bài' : 'Câu tiếp'} <i class="fas ${state.currentIndex === state.questions.length - 1 ? 'fa-flag-checkered' : 'fa-arrow-right'} ml-2"></i>
            </button>
        </div>
        <p class="quiz-kbd-hint focus-hide">
            ${essay ? '<span><kbd class="kbd-key">Esc</kbd> rời ô gõ để dùng phím tắt</span>' : '<span><kbd class="kbd-key">A</kbd>–<kbd class="kbd-key">D</kbd> chọn đáp án</span>'}
            <span><kbd class="kbd-key">←</kbd><kbd class="kbd-key">→</kbd> chuyển câu</span>
            <span><kbd class="kbd-key">Enter ⏎</kbd> câu tiếp</span>
            ${caseText ? '<span><kbd class="kbd-key">V</kbd> xem lại ca</span>' : ''}
            <button type="button" class="q-kbd-more" data-open-kbd><kbd class="kbd-key">?</kbd> tất cả phím tắt</button>
        </p>
    </div>
    `;

    if (essay) {
        // Ô bài làm thay khối đáp án; 50:50 vô nghĩa với tự luận. Giữ "Chắc chắn/Đoán" + nút sửa câu (modal có chế độ tự luận)
        document.getElementById('answers-container').outerHTML = essayCardHtml(question, state.currentIndex);
        document.getElementById('help-5050-btn')?.remove();
        // Hướng tư duy ngay dưới phiếu chấm (đã mở đáp án) / tờ bài làm, trước bài mẫu đầy đủ
        const reasonCard = document.getElementById('reason-area');
        if (reasonCard) document.querySelector('#essay-area .er, #essay-area .essay-sheet')?.after(reasonCard);
    }

    // Hiệu ứng trượt-vào theo hướng chuyển câu (chỉ khi thực sự đổi câu, không khi vẽ lại)
    if (indexChanged) {
        const card = quizSection.firstElementChild;
        if (card) card.classList.add(slideDir === 'prev' ? 'q-slide-prev' : 'q-slide-next');
        if (!stayInCase) centerQuizCard();   // thẻ thấp hơn khung nhìn thì canh giữa trên-dưới, không thì đỉnh thẻ ở đầu trang
    }
    // Cùng ca với câu vừa xem: khung ca đứng yên (CSS chỉ trượt phần câu hỏi) + giữ vị trí cuộn
    const sameCase = !!(caseText && prevCaseKey && prevCaseKey === caseKeyOf(question));
    if (sameCase) {
        const card = quizSection.firstElementChild;
        if (card) card.classList.add('q-same-case');
        const panel = document.getElementById('clinical-case-panel');
        const body = document.getElementById('case-body');
        if (panel) panel.scrollTop = prevCaseScroll[0];
        if (body) body.scrollTop = prevCaseScroll[1];
        if (stayInCase) {
            // Ca đã đọc rồi -> cuộn thẳng tới đề bài (khung ca vẫn ngay phía trên, kéo lên là thấy)
            const qText = quizSection.querySelector('.question-text');
            if (!qText) scrollQuizToTop();
            else {
                const offset = window.innerWidth < 768 ? 72 : 16;   // chừa thanh trên cùng (mobile)
                scrollQuizTo(Math.max(0, qText.getBoundingClientRect().top + window.scrollY - offset));
            }
        }
    }

    // Ca mở dần: vừa sang câu mang thông tin bổ sung -> cuộn khung ca tới đúng khối mới (khối cuối, dễ bị khuất)
    const newReveal = indexChanged && document.querySelector('#case-body .case-reveal.is-new');
    if (newReveal) {
        const body = document.getElementById('case-body');
        body.scrollTop += newReveal.getBoundingClientRect().top - body.getBoundingClientRect().top - 8;
    }

    // Nút nổi "Xem lại ca" theo dõi khung ca của câu vừa vẽ (ẩn nếu câu không thuộc ca nào)
    syncCasePeek();

    // Đưa bảng số câu (cột trái) và ghi chú cá nhân (cột phải) ra hai bên hông trên màn rộng.
    // Màn hẹp / chế độ tập trung sẽ tự xếp lại 1 cột (xem quiz-enhance.css).
    const navPanel = document.getElementById('quiz-nav-panel');
    if (navPanel) {
        if (navPanel.querySelectorAll('.quiz-nav-btn').length !== state.questions.length) {
            navPanel.innerHTML = renderQuizProgressBar();
        }
        syncQuizNavPanel();
        // Gắn ở ĐÂY (trước các return sớm bên dưới) để bảng số câu luôn bấm được,
        // kể cả khi xem lại câu đã trả lời ở chế độ không hiện đáp án ngay.
        setupNavPanelJump();
        navPanel.classList.remove('hidden');
    }
    const notePanel = document.getElementById('quiz-note-panel');
    if (notePanel) {
        notePanel.innerHTML = renderPersonalNotePanel();
        notePanel.classList.remove('hidden');
        // Nối logic ghi chú ngay tại đây để hoạt động trên MỌI nhánh render
        // (kể cả khi xem lại câu đã trả lời ở chế độ không hiện đáp án ngay -> return sớm)
        setupPersonalNote(question);
    }
    const workspaceEl = document.getElementById('quiz-workspace');
    if (workspaceEl) workspaceEl.classList.remove('results-active');

    // Đồng bộ bảng "Câu đã đánh dấu" (số đếm + danh sách) — đặt ở MỌI nhánh render,
    // kể cả khi xem lại câu đã trả lời ở chế độ không xem đáp án ngay (return sớm bên dưới).
    refreshMarkedPanel();

    renderMath(quizSection);
    attachToggleNavEvent();
    applyNavVisibility();

    // Chạy cho MỌI trạng thái câu (kể cả khi revisit câu đã trả lời ở chế độ không xem đáp án ngay)
    // #2: cập nhật thanh HUD dính (số câu + tiến trình)
    updateHud();
    // Thanh điều hướng đáy (mobile) + bảng nhảy câu: đồng bộ ở MỌI nhánh render
    // (đặt trước các return sớm bên dưới để không bị bỏ sót khi xem lại câu đã trả lời).
    updateMobileNav();
    // Nút "Sửa câu hỏi": mở modal chỉnh sửa đáp án/giải thích/ghi chú/mở rộng (chạy ở mọi nhánh render)
    const editBtn = document.getElementById('edit-question-btn');
    if (editBtn) editBtn.addEventListener('click', openQuestionEditor);
    setupKbFold();
    // Nút thu gọn / mở lại khung ca lâm sàng (lưu trạng thái theo caseId trong phiên)
    const caseToggleBtn = document.getElementById('case-toggle-btn');
    if (caseToggleBtn) {
        caseToggleBtn.addEventListener('click', () => {
            const panel = document.getElementById('clinical-case-panel');
            const body = document.getElementById('case-body');
            if (!panel || !body) return;
            const caseKey = panel.getAttribute('data-case-id') || '';
            const willCollapse = !body.classList.contains('hidden');
            body.classList.toggle('hidden', willCollapse);
            panel.classList.toggle('is-collapsed', willCollapse);
            if (caseKey) caseCollapseState[caseKey] = willCollapse;
            caseToggleBtn.setAttribute('aria-expanded', willCollapse ? 'false' : 'true');
            const icon = caseToggleBtn.querySelector('i');
            if (icon) icon.className = `fas fa-chevron-${willCollapse ? 'down' : 'up'}`;
            const label = caseToggleBtn.querySelector('.case-toggle-label');
            if (label) label.textContent = willCollapse ? 'Mở ca' : 'Thu gọn';
        });
    }
    // Bấm vào 2 dòng xem trước (khi ca đang gập) = mở ca
    const caseBodyEl = document.getElementById('case-body');
    if (caseBodyEl && caseToggleBtn) {
        caseBodyEl.addEventListener('click', () => { if (caseBodyEl.classList.contains('hidden')) caseToggleBtn.click(); });
    }
    // Chấm điều hướng giữa các câu con cùng ca lâm sàng
    document.querySelectorAll('.case-dot[data-case-jump]').forEach(dot => {
        dot.addEventListener('click', () => {
            const gi = parseInt(dot.getAttribute('data-case-jump'), 10);
            if (!isNaN(gi) && gi !== state.currentIndex) {
                state.currentIndex = gi;
                showQuestion();
            }
        });
    });
    // #7: nút độ chắc chắn (tinh tế, mặc định "chắc chắn")
    const confBtn = document.getElementById('confidence-toggle');
    // Khi đã dùng 50:50, pill là nhãn trạng thái "Đã dùng trợ giúp" (khóa) -> không gắn toggle.
    if (confBtn && !state.used5050Questions[state.currentIndex]) {
        confBtn.addEventListener('click', () => {
            if (state.confidence[state.currentIndex] === 'guess') {
                delete state.confidence[state.currentIndex];
            } else {
                state.confidence[state.currentIndex] = 'guess';
            }
            saveQuizState();
            const guess = state.confidence[state.currentIndex] === 'guess';
            confBtn.classList.toggle('conf-guess', guess);
            confBtn.innerHTML = `<i class="fas ${guess ? 'fa-dice' : 'fa-circle-check'}"></i> ${guess ? 'Đoán' : 'Chắc chắn'}`;
        });
    }
    if (essay) {
        setupEssay(state.currentIndex);
        if (isEssayRevealed(state.currentIndex)) {
            document.getElementById('explanation-area')?.classList.remove('hidden');
            if (question.expanded && String(question.expanded).trim()) document.getElementById('expanded-area')?.classList.remove('hidden');
            revealReasoning(question);
        }
        // Tự luận: bỏ qua / quay lại lúc nào cũng được -> nút Câu tiếp luôn hiện
        const nextBtn = document.getElementById('nextBtn');
        if (nextBtn) { nextBtn.classList.remove('hidden'); nextBtn.addEventListener('click', showNextQuestion, { once: true }); }
        if (state.quizMode === 'normal' && state.currentIndex > 0) document.getElementById('prevBtn').addEventListener('click', showPreviousQuestion);
        setupMarkControl();
        applyAnnotationsAll();
        return;
    }

    const answeredIdx = state.userAnswers[state.currentIndex];
    const btn5050 = document.getElementById('help-5050-btn');
    const hiddenIndices = state.used5050Questions[state.currentIndex];

    if (hiddenIndices) {
        const answerBtns = document.querySelectorAll('.answer-btn');
        answerBtns.forEach((btn, idx) => {
            if (hiddenIndices.includes(idx)) mark5050Out(btn, idx, question);
        });
    }

    if (btn5050) {
        // 50:50 không có nghĩa với câu nhiều đáp án đúng -> ẩn hẳn.
        if (isMultiAnswer(question)) {
            btn5050.style.display = 'none';
        } else if (answeredIdx !== null || hiddenIndices) {
            btn5050.disabled = true;
            btn5050.classList.add('opacity-50', 'cursor-not-allowed');
            btn5050.classList.remove('hover:bg-blue-100');
        } else {
            btn5050.onclick = handle5050Help;
        }
    }

    if (isMultiAnswer(question)) {
        // Câu nhiều đáp án: xử lý riêng (chọn nhiều ô -> bấm "Xác nhận" mới chấm).
        if (answeredIdx !== null && answeredIdx !== undefined) {
            const arr = Array.isArray(answeredIdx) ? answeredIdx : [answeredIdx];
            document.querySelectorAll('.answer-btn').forEach(b => setAnswerLock(b, true));
            if (state.quizOptions.showAnswerImmediately) {
                revealMultiAnswer(question, arr);
            } else {
                document.querySelectorAll('.answer-btn').forEach(btn => {
                    const i = parseInt(btn.getAttribute('data-index'));
                    if (arr.includes(i)) btn.classList.add('bg-blue-100', 'border-blue-400');
                });
            }
            const nextBtn = document.getElementById('nextBtn');
            if (nextBtn) { nextBtn.classList.remove('hidden'); nextBtn.addEventListener('click', showNextQuestion, { once: true }); }
        } else if (!lockMcqIfNeeded(state.currentIndex)) {
            setupAnswerInteractions();
            applyMultiSelectionStyles();
            const confirmBtn = document.getElementById('multi-confirm-btn');
            if (confirmBtn) confirmBtn.addEventListener('click', confirmMultiAnswer);
        }
    } else if (answeredIdx !== null && answeredIdx !== undefined) {
        if (!state.quizOptions.showAnswerImmediately) {
            document.querySelectorAll('.answer-btn').forEach((btn, idx) => {
                setAnswerLock(btn, true);
                if (idx === answeredIdx) {
                    btn.classList.add('bg-blue-100', 'border-blue-400');
                }
            });
            const explanationArea = document.getElementById('explanation-area');
            if (explanationArea) explanationArea.classList.add('hidden');
            const nextBtn = document.getElementById('nextBtn');
            if (nextBtn) {
                nextBtn.classList.remove('hidden');
                nextBtn.addEventListener('click', showNextQuestion, { once: true });
            }
            applyAnnotationsAll();
            return;
        }
        document.querySelectorAll('.answer-btn').forEach((btn, idx) => {
            setAnswerLock(btn, true);
            const isCorrectAnswer = (idx === state.questions[state.currentIndex].correctAnswerIndex);
            const isSelectedAnswer = (idx === answeredIdx);

            if (isSelectedAnswer) {
                btn.classList.add('ring-2', 'ring-[#FF69B4]', 'answer-picked');
            }
            if (isCorrectAnswer) {
                btn.classList.add('bg-green-200', 'border-green-400', 'text-green-800', 'font-bold', 'hover:bg-green-200', 'hover:border-green-400');
                if (isSelectedAnswer) btn.classList.add('correct-answer-pulse');
            } else if (isSelectedAnswer) {
                btn.classList.add('bg-red-200', 'border-red-400', 'text-red-800', 'wrong-answer-shake', 'hover:bg-red-200', 'hover:border-red-400');
            } else {
                btn.classList.remove('hover:bg-[#FFB6C1]/50', 'hover:border-[#FF69B4]');
            }

            const expDiv = btn.querySelector('.option-explanation');
            if (expDiv) {
                if (isCorrectAnswer) {
                    const correctExp = (question.optionExplanations && question.optionExplanations[idx] && question.optionExplanations[idx].trim())
                        || (question.explanation && question.explanation.trim());
                    if (correctExp) {
                        expDiv.innerHTML = `<span class="font-semibold text-xs uppercase tracking-wider block mb-1 opacity-80"><i class="fas fa-check-circle mr-1"></i>Tại sao đúng:</span>${parseMarkdown(correctExp)}`;
                        expDiv.classList.remove('hidden');
                        expDiv.className = "option-explanation exp-correct mt-2 text-sm md:text-base font-normal border-t pt-1.5 border-green-300/40 text-green-950 transition-all duration-300";
                        renderMath(expDiv);
                    }
                } else {
                    if (question.optionExplanations && question.optionExplanations[idx] && question.optionExplanations[idx].trim()) {
                        expDiv.innerHTML = `<span class="font-semibold text-xs uppercase tracking-wider block mb-1 opacity-80"><i class="fas fa-times-circle mr-1"></i>Tại sao sai:</span>${parseMarkdown(question.optionExplanations[idx])}`;
                        expDiv.classList.remove('hidden');
                        if (isSelectedAnswer) {
                            expDiv.className = "option-explanation exp-wrong-selected mt-2 text-sm md:text-base font-normal border-t pt-1.5 border-red-300/40 text-red-950 transition-all duration-300";
                        } else {
                            expDiv.className = "option-explanation exp-wrong-normal mt-2 text-sm md:text-base font-normal border-t pt-1.5 border-pink-200/50 text-gray-600 transition-all duration-300";
                        }
                        renderMath(expDiv);
                    }
                }
            }
        });
        const explanationArea = document.getElementById('explanation-area');
        if (explanationArea) explanationArea.classList.remove('hidden');
        const expandedArea = document.getElementById('expanded-area');
        if (expandedArea && question.expanded && String(question.expanded).trim()) {
            expandedArea.classList.remove('hidden');
        }
        revealReasoning(question);
        const nextBtn = document.getElementById('nextBtn');
        if (nextBtn) {
            nextBtn.classList.remove('hidden');
            nextBtn.addEventListener('click', showNextQuestion, { once: true });
        }
    } else if (!lockMcqIfNeeded(state.currentIndex)) {
        setupAnswerInteractions();
    }
    if (state.quizMode === 'normal' && state.currentIndex > 0) {
        document.getElementById('prevBtn').addEventListener('click', showPreviousQuestion);
    }
    setupMarkControl();
    // #9: áp dụng ghi chú trực quan cho mọi vùng (đề, đáp án, giải thích, mở rộng, ghi chú)
    applyAnnotationsAll();
}

// Gắn MỘT lần cho cả bảng: bấm ô số nào thì nhảy tới câu đó (kể cả bấm trúng chấm đánh dấu).
let _navJumpWired = false;
function setupNavPanelJump() {
    if (_navJumpWired) return;
    const panel = document.getElementById('quiz-nav-panel');
    if (!panel) return;
    panel.addEventListener('click', (e) => {
        // "Câu chưa làm": câu chưa trả lời kế tiếp sau câu đang xem (hết thì vòng lại từ đầu)
        if (e.target.closest('#nav-next-unanswered')) {
            const total = state.questions.length;
            for (let k = 1; k <= total; k++) {
                const i = (state.currentIndex + k) % total;
                const a = state.userAnswers[i];
                if (a === null || a === undefined) {
                    if (i !== state.currentIndex) {
                        state.currentIndex = i;
                        saveQuizState();
                        showQuestion();
                    }
                    return;
                }
            }
            showToast('Bạn đã trả lời tất cả các câu.', 'info');
            return;
        }
        const btn = e.target.closest('.quiz-nav-btn');
        if (!btn) return;
        const idx = parseInt(btn.dataset.qidx, 10);
        if (!isNaN(idx) && idx !== state.currentIndex) {
            state.currentIndex = idx;
            saveQuizState();
            showQuestion();
        }
    });
    _navJumpWired = true;
}

export function showPreviousQuestion() {
    if (state.currentIndex > 0) {
        state.currentIndex--;
        saveQuizState();
        showQuestion();
    }
}

export async function showNextQuestion() {
    if (state.currentIndex < state.questions.length - 1) {
        state.currentIndex++;
        saveQuizState();
        showQuestion();
    } else {
        const unanswered = state.userAnswers.filter(a => a === null).length;
        if (unanswered > 0 || state.markedQuestions.length > 0) {
            const ok = await showConfirm(
                `Bạn còn ${unanswered} câu chưa trả lời và ${state.markedQuestions.length} câu đã đánh dấu. Bạn chắc chắn muốn nộp bài?`,
                { title: 'Nộp bài?', confirmText: 'Nộp bài', cancelText: 'Tiếp tục làm', tone: 'warning' }
            );
            if (!ok) return;
        }
        endQuiz();
    }
}

/* ----------------------------------------------------------------
   Câu NHIỀU đáp án đúng: chọn nhiều ô rồi bấm "Xác nhận" mới chấm.
   Lựa chọn tạm lưu ở state.multiSelections[idx]; xác nhận -> userAnswers[idx] = mảng.
   ---------------------------------------------------------------- */
function applyMultiSelectionStyles() {
    const sel = state.multiSelections[state.currentIndex] || [];
    document.querySelectorAll('.answer-btn').forEach(btn => {
        const idx = parseInt(btn.getAttribute('data-index'));
        const on = sel.includes(idx);
        btn.classList.toggle('bg-blue-100', on);
        btn.classList.toggle('border-blue-400', on);
        btn.classList.toggle('ring-2', on);
        btn.classList.toggle('ring-blue-300', on);
    });
    const confirmBtn = document.getElementById('multi-confirm-btn');
    if (confirmBtn) confirmBtn.disabled = sel.length === 0;
}

function handleMultiToggle(e) {
    const idx = state.currentIndex;
    if (state.userAnswers[idx] !== null && state.userAnswers[idx] !== undefined) return; // đã xác nhận rồi
    const optIdx = parseInt(e.currentTarget.getAttribute('data-index'));
    if (isNaN(optIdx)) return;
    const cur = state.multiSelections[idx] || [];
    state.multiSelections[idx] = cur.includes(optIdx) ? cur.filter(i => i !== optIdx) : [...cur, optIdx];
    sfx(cur.includes(optIdx) ? 'toggleOff' : 'toggleOn');
    applyMultiSelectionStyles();
    if (getVibrate() && navigator.vibrate) navigator.vibrate(8);
}

// Tô màu đúng/sai cho câu nhiều đáp án (dùng lại lúc chấm và lúc quay lại câu đã làm).
function revealMultiAnswer(question, selected) {
    const correctSet = getCorrectIndexes(question);
    document.querySelectorAll('.answer-btn').forEach(btn => {
        setAnswerLock(btn, true);
        const idx = parseInt(btn.getAttribute('data-index'));
        const isCorrectAnswer = correctSet.includes(idx);
        const isSelected = selected.includes(idx);
        btn.classList.remove('bg-blue-100', 'border-blue-400', 'ring-2', 'ring-blue-300');
        if (isCorrectAnswer) {
            btn.classList.add('bg-green-200', 'border-green-400', 'text-green-800', 'font-bold', 'hover:bg-green-200', 'hover:border-green-400');
            if (isSelected) btn.classList.add('correct-answer-pulse');
        } else if (isSelected) {
            btn.classList.add('bg-red-200', 'border-red-400', 'text-red-800', 'wrong-answer-shake', 'hover:bg-red-200', 'hover:border-red-400');
        } else {
            btn.classList.remove('hover:bg-[#FFB6C1]/50', 'hover:border-[#FF69B4]');
        }
        const expDiv = btn.querySelector('.option-explanation');
        if (expDiv) {
            if (isCorrectAnswer) {
                const correctExp = (question.optionExplanations && question.optionExplanations[idx] && question.optionExplanations[idx].trim())
                    || (question.explanation && question.explanation.trim());
                if (correctExp) {
                    expDiv.innerHTML = `<span class="font-semibold text-xs uppercase tracking-wider block mb-1 opacity-80"><i class="fas fa-check-circle mr-1"></i>Tại sao đúng:</span>${parseMarkdown(correctExp)}`;
                    expDiv.className = "option-explanation exp-correct mt-2 text-sm md:text-base font-normal border-t pt-1.5 border-green-300/40 text-green-950 transition-all duration-300";
                    renderMath(expDiv);
                }
            } else if (question.optionExplanations && question.optionExplanations[idx] && question.optionExplanations[idx].trim()) {
                expDiv.innerHTML = `<span class="font-semibold text-xs uppercase tracking-wider block mb-1 opacity-80"><i class="fas fa-times-circle mr-1"></i>Tại sao sai:</span>${parseMarkdown(question.optionExplanations[idx])}`;
                expDiv.className = isSelected
                    ? "option-explanation exp-wrong-selected mt-2 text-sm md:text-base font-normal border-t pt-1.5 border-red-300/40 text-red-950 transition-all duration-300"
                    : "option-explanation exp-wrong-normal mt-2 text-sm md:text-base font-normal border-t pt-1.5 border-pink-200/50 text-gray-600 transition-all duration-300";
                renderMath(expDiv);
            }
        }
    });
    const explanationArea = document.getElementById('explanation-area');
    if (explanationArea) explanationArea.classList.remove('hidden');
    const expandedArea = document.getElementById('expanded-area');
    if (expandedArea && question.expanded && String(question.expanded).trim()) expandedArea.classList.remove('hidden');
    applyAnnotationsAll();
    revealReasoning(question);
}

function confirmMultiAnswer() {
    const idx = state.currentIndex;
    if (state.userAnswers[idx] !== null && state.userAnswers[idx] !== undefined) return;
    const sel = (state.multiSelections[idx] || []).slice().sort((a, b) => a - b);
    if (sel.length === 0) return;

    state.userAnswers[idx] = sel;
    const question = state.questions[idx];
    const isCorrect = isAnswerCorrect(question, sel);

    if (state.quizMode === 'srs') {
        const qText = (question.question || '').trim();
        noteSrs(qText, gradeSrsAnswer(currentQuizId(), qText, isCorrect));
        pushStudyToCloud();
    }

    const wrap = document.getElementById('multi-confirm-wrap');
    if (wrap) wrap.classList.add('hidden');

    if (state.quizOptions.showAnswerImmediately) {
        feedback(isCorrect, isCorrect ? state.streak + 1 : 0, isCorrect ? 0 : state.streak);
        announce(isCorrect ? `Đúng.${state.streak + 1 >= 3 ? ' Chuỗi ' + (state.streak + 1) + '.' : ''}` : `Sai. Đáp án đúng là ${getCorrectIndexes(question).map(i => String.fromCharCode(65 + i)).join(', ')}.`);
        showCatMeme(isCorrect);
        if (isCorrect) { state.score++; state.streak++; triggerConfetti(); }
        else { state.streak = 0; }
        revealMultiAnswer(question, sel);
    } else {
        document.querySelectorAll('.answer-btn').forEach(btn => {
            setAnswerLock(btn, true);
            btn.classList.remove('ring-2', 'ring-blue-300');
        });
    }

    const nextBtn = document.getElementById('nextBtn');
    if (nextBtn) { nextBtn.classList.remove('hidden'); nextBtn.addEventListener('click', showNextQuestion, { once: true }); }
    saveQuizState();
    updateMobileNav(); syncQuizNavPanel();
}

export function handleAnswerClick(e) {
    // Câu nhiều đáp án: mỗi lần bấm là bật/tắt lựa chọn, chưa chấm cho tới khi "Xác nhận".
    if (isMultiAnswer(state.questions[state.currentIndex])) { handleMultiToggle(e); return; }

    if (!state.quizOptions.showAnswerImmediately) {
        const selectedBtn = e.currentTarget;
        const selectedIdx = parseInt(selectedBtn.getAttribute('data-index'));
        if (isNaN(selectedIdx)) return;
        if (state.userAnswers[state.currentIndex] !== null) return;
        state.userAnswers[state.currentIndex] = selectedIdx;
        if (getVibrate() && navigator.vibrate) navigator.vibrate(12);
        sfx('pick');   // chế độ nộp mới chấm: chỉ một tiếng "tách" xác nhận đã chọn, không lộ đúng/sai
        selectedBtn.classList.add('bg-blue-100', 'border-blue-400');
        const answerBtns = document.querySelectorAll('.answer-btn');
        answerBtns.forEach(btn => setAnswerLock(btn, true));
        const nextBtn = document.getElementById('nextBtn');
        if (nextBtn) {
            nextBtn.classList.remove('hidden');
            nextBtn.addEventListener('click', showNextQuestion, { once: true });
        }
        updateMobileNav(); syncQuizNavPanel();
        saveQuizState();
        return;
    }

    const selectedBtn = e.currentTarget;
    const selectedIdx = parseInt(selectedBtn.getAttribute('data-index'));
    if (isNaN(selectedIdx)) return;

    if (state.userAnswers[state.currentIndex] !== null) return;

    state.userAnswers[state.currentIndex] = selectedIdx;
    const isCorrect = selectedIdx === state.questions[state.currentIndex].correctAnswerIndex;
    if (state.quizMode === 'srs') {
        // Chấm lịch ôn ngắt quãng ngay lúc trả lời (mỗi câu chỉ chấm một lần —
        // guard userAnswers !== null ở trên chặn chấm lại khi khôi phục phiên).
        const qText = (state.questions[state.currentIndex].question || '').trim();
        noteSrs(qText, gradeSrsAnswer(currentQuizId(), qText, isCorrect));
        pushStudyToCloud();
    }
    feedback(isCorrect, isCorrect ? state.streak + 1 : 0, isCorrect ? 0 : state.streak); // #15: rung/âm thanh phản hồi (âm leo theo chuỗi đúng, đứt chuỗi có tiếng riêng)
    announce(isCorrect ? `Đúng.${state.streak + 1 >= 3 ? ' Chuỗi ' + (state.streak + 1) + '.' : ''}` : `Sai. Đáp án đúng là ${getCorrectIndexes(state.questions[state.currentIndex]).map(i => String.fromCharCode(65 + i)).join(', ')}.`);
    showCatMeme(isCorrect); // meme con mèo vui khi đúng / khóc khi sai
    if (isCorrect) {
        state.score++;
        state.streak++;
        triggerConfetti();
    } else {
        state.streak = 0;
    }

    const question = state.questions[state.currentIndex];

    document.querySelectorAll('.answer-btn').forEach((btn, idx) => {
        setAnswerLock(btn, true);
        const isCorrectAnswer = (idx === question.correctAnswerIndex);
        const isSelectedAnswer = (idx === selectedIdx);
        if (isSelectedAnswer) btn.classList.add('answer-picked');   // nhãn "Bạn chọn" (CSS)

        if (isCorrectAnswer) {
            btn.classList.add('bg-green-200', 'border-green-400', 'text-green-800', 'font-bold');
            btn.classList.add('hover:bg-green-200', 'hover:border-green-400');
            if (isSelectedAnswer) {
                btn.classList.add('correct-answer-pulse');
            }
        }
        else if (isSelectedAnswer) {
            btn.classList.add('bg-red-200', 'border-red-400', 'text-red-800');
            btn.classList.add('wrong-answer-shake');
            btn.classList.add('hover:bg-red-200', 'hover:border-red-400');
        } else {
            btn.classList.remove('hover:bg-[#FFB6C1]/50', 'hover:border-[#FF69B4]');
        }

        const expDiv = btn.querySelector('.option-explanation');
        if (expDiv) {
            if (isCorrectAnswer) {
                const correctExp = (question.optionExplanations && question.optionExplanations[idx] && question.optionExplanations[idx].trim())
                    || (question.explanation && question.explanation.trim());
                if (correctExp) {
                    expDiv.innerHTML = `<span class="font-semibold text-xs uppercase tracking-wider block mb-1 opacity-80"><i class="fas fa-check-circle mr-1"></i>Tại sao đúng:</span>${parseMarkdown(correctExp)}`;
                    expDiv.classList.remove('hidden');
                    expDiv.className = "option-explanation exp-correct mt-2 text-sm md:text-base font-normal border-t pt-1.5 border-green-300/40 text-green-950 transition-all duration-300";
                    renderMath(expDiv);
                }
            } else {
                if (question.optionExplanations && question.optionExplanations[idx] && question.optionExplanations[idx].trim()) {
                    expDiv.innerHTML = `<span class="font-semibold text-xs uppercase tracking-wider block mb-1 opacity-80"><i class="fas fa-times-circle mr-1"></i>Tại sao sai:</span>${parseMarkdown(question.optionExplanations[idx])}`;
                    expDiv.classList.remove('hidden');
                    if (isSelectedAnswer) {
                        expDiv.className = "option-explanation exp-wrong-selected mt-2 text-sm md:text-base font-normal border-t pt-1.5 border-red-300/40 text-red-950 transition-all duration-300";
                    } else {
                        expDiv.className = "option-explanation exp-wrong-normal mt-2 text-sm md:text-base font-normal border-t pt-1.5 border-pink-200/50 text-gray-600 transition-all duration-300";
                    }
                    renderMath(expDiv);
                }
            }
        }
    });

    const explanationArea = document.getElementById('explanation-area');
    if (explanationArea) explanationArea.classList.remove('hidden');

    const expandedArea = document.getElementById('expanded-area');
    if (expandedArea && question.expanded && String(question.expanded).trim()) {
        expandedArea.classList.remove('hidden');
    }
    revealReasoning(question);

    const nextBtn = document.getElementById('nextBtn');
    if (nextBtn) {
        nextBtn.classList.remove('hidden');
        nextBtn.addEventListener('click', showNextQuestion, { once: true });
    }

    // Đã trả lời -> cập nhật tiến trình trên thanh điều hướng đáy (mobile) và lưu ngay lập tức
    updateMobileNav(); syncQuizNavPanel();
    saveQuizState();

    // Trên màn hẹp: kéo đáp án đúng + phần "Tại sao đúng" vào giữa màn hình
    focusExplanation(question.correctAnswerIndex);
    // Trả lời ĐÚNG thì tự sang câu sau (nếu người dùng bật) — sai thì để yên cho đọc giải thích
    if (isCorrect && state.currentIndex < state.questions.length - 1) scheduleAutoNext(showNextQuestion);
}
