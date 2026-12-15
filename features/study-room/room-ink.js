import { ensureMarkup } from './ca-nhan-markup.js';
import { loadPersonalCss } from './room-personal.js';
import { mountInk, openInkLightbox } from '../quiz/page/quiz-ink.js';
import { studyQuizId } from './room-state.js';
import { showToast } from '../../core/utils.js';

let on = false;
let mounted = false;
let closeTimer;

export function run(id) {
    if (id !== 'ink') return;
    on = !on;
    if (on && !mounted) {
        loadPersonalCss();
        const box = ensureMarkup('img-lightbox');
        mountInk({ root: document.getElementById('quiz-live'), quizId: studyQuizId, inline: false });
        const close = () => {
            box.classList.remove('show');
            clearTimeout(closeTimer);
            closeTimer = setTimeout(() => {
                box.classList.add('hidden');
                box.querySelector('img')?.removeAttribute('src');
            }, 200);
        };
        box.addEventListener('click', e => {
            if (e.target.closest('[data-ink-act="close"]')) {
                e.stopPropagation();
                close();
            }
        }, true);
        box.addEventListener('click', e => {
            if (e.target === box || e.target.closest('[data-ink-act="close"]')) close();
        });
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape' && !box.classList.contains('hidden')) close();
        });
        window.__roomInkOpen = img => {
            if (!on || !img.closest('#quiz-live') || img.closest('[data-live-edit].is-editing')) return false;
            clearTimeout(closeTimer);
            openInkLightbox(img);
            return true;
        };
        mounted = true;
    }
    showToast(on ? 'Bật vẽ lên hình — chạm hình để vẽ' : 'Đã tắt vẽ lên hình');
}
