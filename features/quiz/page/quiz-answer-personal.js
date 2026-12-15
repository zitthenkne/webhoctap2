export function bindLongPress(btn, { onLong, onClick, canStart = () => true, vibrate = () => {} }) {
    let pressTimer = null, cueTimer = null, longPressed = false;
    let pStartX = 0, pStartY = 0;
    const triggerLong = () => {
        if (longPressed) return;
        longPressed = true;
        if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
        if (cueTimer) { clearTimeout(cueTimer); cueTimer = null; }
        btn.classList.remove('answer-holding');
        vibrate(18);
        onLong();
    };
    const cancelPress = () => {
        if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
        if (cueTimer) { clearTimeout(cueTimer); cueTimer = null; }
        btn.classList.remove('answer-holding');
    };
    btn.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) { longPressed = false; return; }
        if (!canStart()) return;
        longPressed = false;
        pStartX = e.clientX; pStartY = e.clientY;
        const touch = e.pointerType === 'touch';
        const cue = () => { cueTimer = null; btn.classList.add('answer-holding'); vibrate(6); };
        if (touch) cueTimer = setTimeout(cue, 120); else cue();
        pressTimer = setTimeout(triggerLong, touch ? 500 : 380);
    });
    btn.addEventListener('pointerup', cancelPress);
    btn.addEventListener('pointermove', (e) => {
        if (Math.abs(e.clientX - pStartX) > 12 || Math.abs(e.clientY - pStartY) > 12) cancelPress();
    });
    btn.addEventListener('pointercancel', cancelPress);
    btn.addEventListener('pointerleave', cancelPress);
    btn.addEventListener('contextmenu', (e) => { e.preventDefault(); triggerLong(); });
    btn.addEventListener('click', (e) => {
        if (longPressed) { e.preventDefault(); e.stopImmediatePropagation(); longPressed = false; return; }
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
            e.preventDefault(); e.stopImmediatePropagation(); return;
        }
        onClick(e);
    });
}

export function pick5050(nOptions, correctIdx, already = []) {
    const incorrectIndices = [];
    for (let i = 0; i < nOptions; i++) {
        if (i !== correctIdx && !already.includes(i)) incorrectIndices.push(i);
    }
    for (let i = incorrectIndices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [incorrectIndices[i], incorrectIndices[j]] = [incorrectIndices[j], incorrectIndices[i]];
    }
    return incorrectIndices.slice(0, 2);
}
