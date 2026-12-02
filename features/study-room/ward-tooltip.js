const selector = '#ward-room-root [title], #ward-room-root [data-tip], #ward-dept-root [title], #ward-dept-root [data-tip]';
let timer, owner, bubble, lastTouch = 0;

const style = document.createElement('style');
style.textContent = `.wd-tooltip{position:fixed;z-index:2147483647;box-sizing:border-box;max-width:min(240px,calc(100vw - 16px));padding:6px 10px;border-radius:8px;background:var(--ward-ink);color:#fff;font:600 12px/1.4 sans-serif;overflow-wrap:anywhere;pointer-events:none}.wd-tooltip::after{content:"";position:absolute;left:var(--tip-arrow);border:6px solid transparent;border-top-color:var(--ward-ink);top:100%;transform:translateX(-50%)}.wd-tooltip[data-below]::after{top:auto;bottom:100%;border-top-color:transparent;border-bottom-color:var(--ward-ink)}`;
document.head.append(style);

function hide() {
    clearTimeout(timer);
    if (owner && bubble) {
        const ids = (owner.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== bubble.id);
        if (ids.length) owner.setAttribute('aria-describedby', ids.join(' '));
        else owner.removeAttribute('aria-describedby');
    }
    bubble?.remove(); bubble = null; owner = null;
}
function targetOf(node) {
    const el = node instanceof Element ? node.closest(selector) : null;
    return el && !el.matches('input, textarea') ? el : null;
}
function show(el) {
    hide();
    if (!el.isConnected) return;
    if (el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); }
    if (!el.dataset.tip) return;
    owner = el; bubble = document.createElement('div');
    bubble.id = 'ward-shared-tooltip'; bubble.className = 'wd-tooltip'; bubble.setAttribute('role', 'tooltip');
    bubble.textContent = el.dataset.tip; document.body.append(bubble);
    el.setAttribute('aria-describedby', [el.getAttribute('aria-describedby'), bubble.id].filter(Boolean).join(' '));
    const rect = el.getBoundingClientRect(), tip = bubble.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - tip.width / 2, innerWidth - tip.width - 8));
    const below = rect.top - tip.height - 6 < 8;
    bubble.toggleAttribute('data-below', below);
    bubble.style.left = `${left}px`;
    bubble.style.top = `${Math.max(8, Math.min(below ? rect.bottom + 6 : rect.top - tip.height - 6, innerHeight - tip.height - 8))}px`;
    bubble.style.setProperty('--tip-arrow', `${Math.max(8, Math.min(tip.width - 8, rect.left + rect.width / 2 - left))}px`);
}
document.addEventListener('pointerdown', event => { if (event.pointerType === 'touch') { lastTouch = Date.now(); hide(); } }, true);
document.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return;
    const el = targetOf(event.target);
    if (!el || el !== event.target) return;
    if (el.hasAttribute('title')) { el.dataset.tip = el.getAttribute('title'); el.removeAttribute('title'); }
    hide(); timer = setTimeout(() => show(el), 350);
}, true);
document.addEventListener('pointerleave', event => { if (targetOf(event.target) === event.target) hide(); }, true);
document.addEventListener('focusin', event => {
    const el = targetOf(event.target);
    if (el === event.target && Date.now() - lastTouch > 1000 && el.matches(':focus-visible')) show(el);
});
document.addEventListener('focusout', event => { if (targetOf(event.target) === event.target) hide(); });
document.addEventListener('scroll', hide, true);
document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
