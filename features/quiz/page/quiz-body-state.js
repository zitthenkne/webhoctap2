export function setupBodyState() {
    const sync = () => {
        const landing = document.getElementById('quiz-landing');
        const section = document.getElementById('quizSection');
        const container = document.getElementById('quiz-container');
        const workspace = document.getElementById('quiz-workspace');
        const startbar = document.getElementById('mobile-start-bar');
        const timer = document.getElementById('timerDisplay');
        const tabnext = document.getElementById('tablet-next-fab');
        const popover = document.getElementById('quiz-settings-popover');
        const states = {
            'qs-landing-on': !!landing && !landing.classList.contains('hidden'),
            'qs-landing-off': !!landing && landing.classList.contains('hidden'),
            'qs-quiz-off': !!section && section.classList.contains('hidden'),
            'qs-container-off': !!container && container.classList.contains('hidden'),
            'qs-results': !!workspace && workspace.classList.contains('results-active'),
            'qs-startbar': !!startbar && startbar.classList.contains('show'),
            'qs-timer': !!timer && !timer.classList.contains('hidden'),
            'qs-tabnext': !!tabnext && !tabnext.hasAttribute('hidden'),
            'qs-popover': !!popover && !popover.classList.contains('hidden-pop'),
            'qs-in-quiz': !!container && !container.classList.contains('hidden') && !!section && container.contains(section) && !section.classList.contains('hidden')
        };
        document.body.classList.toggle('qs-landing-on', states['qs-landing-on']);
        document.body.classList.toggle('qs-landing-off', states['qs-landing-off']);
        document.body.classList.toggle('qs-quiz-off', states['qs-quiz-off']);
        document.body.classList.toggle('qs-container-off', states['qs-container-off']);
        document.body.classList.toggle('qs-results', states['qs-results']);
        document.body.classList.toggle('qs-startbar', states['qs-startbar']);
        document.body.classList.toggle('qs-timer', states['qs-timer']);
        document.body.classList.toggle('qs-tabnext', states['qs-tabnext']);
        document.body.classList.toggle('qs-popover', states['qs-popover']);
        document.body.classList.toggle('qs-in-quiz', states['qs-in-quiz']);
    };

    sync();
    let pending = false;
    new MutationObserver(() => {
        if (pending) return;
        pending = true;
        queueMicrotask(() => {
            pending = false;
            sync();
        });
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] });
}
