import { struckNow, strikeStore, strikeAdd } from './room-polish.js';
import { toggleDictation } from '../quiz/page/quiz-dictation.js';
import { showMemeFor, getCatMemeEnabled, setMemeEnabled } from '../quiz/page/quiz-cat-meme.js';
import { showToast } from '../../core/utils.js';
import { room, isAnnounced, isAccepted, optsOf, refIdxOf } from './room-state.js';
import { canAnswer, effectiveIndex } from './room-quiz-stage.js';
import { loadPersonalCss } from './room-personal.js';
import { isMono } from './room-ui.js';

let current = null;
let listening = false;
let editTarget = null;
let savedRange = null;
const seenUnrevealed = new Set();
const memeShown = new Set();

document.addEventListener('focusin', (event) => {
    const target = event.target.closest?.('[data-live-edit].is-editing');
    if (target) { editTarget = target; savedRange = null; }
});
document.addEventListener('selectionchange', () => {
    if (!editTarget || !editTarget.contains(document.activeElement) && document.activeElement !== editTarget) return;
    const selection = document.getSelection();
    if (selection?.rangeCount && editTarget.contains(selection.anchorNode) && editTarget.contains(selection.focusNode)) {
        savedRange = selection.getRangeAt(0).cloneRange();
    }
});

// 50:50 đã dùng ở câu nào (theo đúng phiên, cạnh kho gạch của room-polish.js)
const usedKey = () => strikeStore() + '_5050';
const used5050 = () => { try { return JSON.parse(localStorage.getItem(usedKey()) || '[]'); } catch (e) { return []; } };

export function onRender(ctx) {
    current = ctx;
    const key = `${strikeStore()}:${ctx.index}`;       // theo phiên: làm lại đề thì meme hiện lại
    if (!isAnnounced(ctx.index)) seenUnrevealed.add(key);
    else if (!isMono() && getCatMemeEnabled() && seenUnrevealed.has(key) && !memeShown.has(key)) {
        const mine = ctx.optionsEl?.querySelector('.rm-ocard.is-mine[data-card]');
        if (mine) {
            memeShown.add(key);
            const ok = isAccepted(ctx.index, Number(mine.dataset.card));
            loadPersonalCss().then(() => showMemeFor(ok, key));
        }
    }
}

export function run(id) {
    if (id === '5050') {
        if (room.session?.allow5050 !== true) { showToast('Chủ phòng chưa bật 50:50'); return; }
        const count = optsOf(current?.q).length;
        // đáp án trong FILE (chưa chốt vẫn có); câu nhiều đáp án thì không dùng 50:50
        const correct = refIdxOf(current?.q);
        if (count < 3 || correct === null || correct < 0 || correct >= count || current.q?.correctAnswerIndexes?.length > 1) { showToast('Câu này không dùng được 50:50'); return; }
        if (!canAnswer(effectiveIndex())) { showToast('Câu này đã khóa'); return; }
        const used = used5050();
        if (used.includes(current.index)) { showToast('Đã dùng 50:50 ở câu này'); return; }
        const already = struckNow().filter(i => i >= 0 && i < count && i !== correct);
        const need = count - 2 - already.length;            // gạch tới khi còn đúng 2 phương án (câu 5 ý phải gạch 3)
        if (need <= 0) { showToast('Chỉ còn 2 phương án rồi'); return; }
        const pool = [...Array(count).keys()].filter(i => i !== correct && !already.includes(i)).sort(() => Math.random() - 0.5);
        strikeAdd(pool.slice(0, need));
        try { localStorage.setItem(usedKey(), JSON.stringify([...used, current.index])); } catch (e) {}
    } else if (id === 'dictate') {
        if (!window.SpeechRecognition && !window.webkitSpeechRecognition) { showToast('Trình duyệt này chưa hỗ trợ đọc chính tả', 'info'); return; }
        const live = () => editTarget?.isConnected && editTarget.classList.contains('is-editing');
        if (!listening && !live()) { showToast('Chạm đúp vào ô ghi chú trước', 'info'); return; }   // đang nghe thì vẫn cho bấm dừng
        toggleDictation(() => editTarget, { on() { listening = true; showToast('Đang nghe — bấm lại để dừng', 'info'); }, off() { listening = false; }, interim() {} }, { insert: text => {
            if (!live()) return;                            // ô đã thôi sửa — đừng chèn vào chữ đã lưu
            const target = editTarget;
            const range = savedRange;
            target.focus();
            if (range && target.contains(range.commonAncestorContainer)) {
                const selection = document.getSelection();
                selection.removeAllRanges();
                selection.addRange(range);
            }
            document.execCommand('insertText', false, text);
            const selection = document.getSelection();
            if (selection?.rangeCount && target.contains(selection.anchorNode) && target.contains(selection.focusNode)) {
                savedRange = selection.getRangeAt(0).cloneRange();
            }
        } });
    } else if (id === 'meme') {
        const on = !getCatMemeEnabled();
        setMemeEnabled(on);
        showToast(`Meme mèo: ${on ? 'bật' : 'tắt'}`);
    }
}
