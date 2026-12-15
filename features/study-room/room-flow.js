import { setSideTab, currentSideTab, renderAnswerHub } from './room-answer.js';
import { canRoam, canControl } from './room-state.js';

let key = null;
let lastIndex = null;
let manualKey = null;
let pinPlaceholder = null;
let wide = document.body.classList.contains('nb-wide');

function placeHub() {
    const hub = document.getElementById('answer-block');
    const pane = document.getElementById('nb-talk');
    const tab = document.querySelector('[data-side-tab="talk"]');
    if (tab) tab.hidden = !wide;
    if (!hub || !pane) return;
    if (wide && hub.parentElement !== pane) pane.appendChild(hub);
    else if (!wide && hub.parentElement === pane) {
        const footer = document.querySelector('.rm-col-main > footer.rm-quiz-footer');
        if (footer) footer.before(hub);
    }
}

document.addEventListener('click', (event) => {
    if (event.target.closest?.('[data-side-tab]')) manualKey = key;
}, true);

function syncWide() {
    const next = document.body.classList.contains('nb-wide');
    if (next !== wide) {
        wide = next;
        placeHub();
        if (lastIndex !== null) renderAnswerHub(lastIndex, true);
        if (!wide && currentSideTab() === 'talk') {
            setSideTab('q');
            manualKey = null;
        }
        else if (wide && key && manualKey !== key && currentSideTab() !== 'all') {
            setSideTab(document.body.dataset.phase === 'done' ? 'q' : 'talk');
        }
    }
}

new MutationObserver(syncWide).observe(document.body, { attributes: true, attributeFilter: ['class'] });

document.getElementById('pinned-note-text')?.addEventListener('click', () => {
    document.getElementById('pinned-note')?.classList.toggle('is-open');
});

export function flowRendered({ index, phase, total }) {
    if (document.body.dataset.phase !== phase) document.body.dataset.phase = phase;
    const nextKey = index + ':' + phase;
    const changed = key !== nextKey;
    const changedQuestion = lastIndex !== index;
    key = nextKey;
    lastIndex = index;
    syncWide();
    placeHub();
    if (changed && wide && manualKey !== key && (currentSideTab() !== 'all' || changedQuestion)) {
        setSideTab(phase === 'done' ? 'q' : 'talk');
    }
    if (changed && phase === 'done' && !wide) {
        document.querySelector('#notebook.is-inline.is-mini [data-nb-open]')?.click();
    }

    const pin = document.getElementById('pinned-note');
    if (pin && !pinPlaceholder) {
        pinPlaceholder = document.createComment('Vị trí lời ghim');
        pin.before(pinPlaceholder);
    }
    const live = document.getElementById('quiz-live');
    const topbar = live?.querySelector('.rm-topbar-row');
    if (pin && live && !live.classList.contains('hidden') && topbar) {
        if (pin.parentElement !== topbar || pin !== topbar.lastElementChild) topbar.appendChild(pin);
        pin.classList.add('is-compact');
    }

    const card = live?.querySelector('.rm-statuscard');
    const nextButtons = card?.querySelectorAll('.rm-flow-next');
    if (card && phase === 'done' && canRoam() && !canControl() && index < total - 1) {
        let next = nextButtons[0];
        nextButtons.forEach((node, i) => { if (i) node.remove(); });
        if (!next) {
            next = document.createElement('div');
            next.className = 'rm-flow-next';
            next.innerHTML = '<button type="button" data-nav="next">Câu tiếp <i class="fas fa-arrow-right"></i></button>';
        }
        if (next !== card.lastElementChild) card.appendChild(next);
    } else nextButtons?.forEach(node => node.remove());
}

export function flowLeft() {
    const pin = document.getElementById('pinned-note');
    if (pin && pinPlaceholder?.parentNode) pinPlaceholder.after(pin);
    pin?.classList.remove('is-compact', 'is-open');
    delete document.body.dataset.phase;
    key = null;
    lastIndex = null;
    manualKey = null;
}
