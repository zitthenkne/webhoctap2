import { mountTools, openScratch, openCalc, refreshTools } from '../quiz/page/quiz-tools.js';
import { loadPersonalCss } from './room-personal.js';
import { studyQuizId, room } from './room-state.js';
import { effectiveIndex } from './room-quiz-stage.js';

let mounted = false;

function mount() {
    if (mounted) return;
    loadPersonalCss();
    mountTools({
        scope: 'room',
        getQuizId: studyQuizId,
        getIndex: effectiveIndex,
        getCount: () => room.session?.questions?.length || 0,
        getStartedAt: () => room.session?.startedAtMs || null,
        isActive: () => !!room.session?.questions?.length && !document.getElementById('quiz-live')?.classList.contains('hidden'),
        navHeight: () => { const n = document.getElementById('mobile-nav'); return n && n.offsetParent ? n.offsetHeight : 0; },
        canUseShortcuts: () => false,
    });
    mounted = true;
}

export function run(id) {
    mount();
    if (id === 'scratch') openScratch();
    else if (id === 'calc') openCalc();
}

export function onRender() {
    if (mounted) refreshTools();
}
