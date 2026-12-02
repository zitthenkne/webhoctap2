const coachKey = 'wd-coach-seen';
const steps = [
    ['[data-quick-admit]', 'Nhận BN, hệ thống gợi ý giường phù hợp'],
    ['section.wd-room-stage', 'Bấm giường để mở hồ sơ, kéo để chuyển giường'],
    ['[data-action="edit-beds"]', 'Chỉnh bố cục, kéo cửa tới đâu cũng được'],
];

if (!new URLSearchParams(location.search).has('smoke') && !navigator.webdriver) {
    let seen = false;
    try { seen = !!localStorage.getItem(coachKey); } catch { seen = true; }
    if (!seen) setTimeout(startCoach, 1000);
}

function startCoach() {
    let index = 0, target;
    const shades = Array.from({ length: 4 }, () => {
        const el = document.createElement('div'); el.className = 'wd-coach-shade'; document.body.append(el); return el;
    });
    const bubble = document.createElement('div');
    bubble.className = 'wd-coach-bubble';
    bubble.setAttribute('role', 'dialog');
    bubble.setAttribute('aria-label', 'Hướng dẫn phòng bệnh');
    bubble.innerHTML = '<p></p><div class="wd-coach-footer"><span class="wd-coach-count"></span><button type="button" class="wd-coach-skip">Bỏ qua</button><button type="button" class="wd-coach-next">Tiếp</button></div>';
    document.body.append(bubble);
    const finish = () => {
        try { localStorage.setItem(coachKey, '1'); } catch {}
        shades.forEach(el => el.remove()); bubble.remove();
        document.removeEventListener('keydown', onKey); window.removeEventListener('resize', position); window.removeEventListener('scroll', position, true);
    };
    const onKey = event => { if (event.key === 'Escape') finish(); };
    function position() {
        if (!target?.isConnected) return show();
        const r = target.getBoundingClientRect(), pad = 6;
        const left = Math.max(0, r.left - pad), right = Math.min(innerWidth, r.right + pad), top = Math.max(0, r.top - pad), bottom = Math.min(innerHeight, r.bottom + pad);
        const boxes = [[0,0,innerWidth,top],[0,bottom,innerWidth,innerHeight-bottom],[0,top,left,bottom-top],[right,top,innerWidth-right,bottom-top]];
        shades.forEach((el, i) => { const [x,y,w,h] = boxes[i]; Object.assign(el.style, {left:x+'px',top:y+'px',width:Math.max(0,w)+'px',height:Math.max(0,h)+'px'}); });
        const width = bubble.offsetWidth, height = bubble.offsetHeight, x = Math.max(12, Math.min(innerWidth-width-12, left));
        const above = bottom + 12 + height > innerHeight && top >= height + 12;
        bubble.classList.toggle('is-above', above);
        bubble.style.left = x+'px'; bubble.style.top = Math.max(12, Math.min(innerHeight-height-12, above ? top-height-12 : bottom+12))+'px';
        bubble.style.setProperty('--coach-arrow', Math.max(12, Math.min(width-24, (left+right)/2-x))+'px');
    }
    function show() {
        while (index < steps.length && !(target = document.querySelector(steps[index][0]))) index++;
        if (index >= steps.length) return finish();
        target.scrollIntoView({ block:'center', inline:'nearest' });
        bubble.querySelector('p').textContent = steps[index][1];
        bubble.querySelector('.wd-coach-count').textContent = `● ${index + 1}/3`;
        bubble.querySelector('.wd-coach-next').textContent = index === steps.length - 1 ? 'Xong' : 'Tiếp';
        position();
    }
    bubble.querySelector('.wd-coach-skip').addEventListener('click', finish);
    bubble.querySelector('.wd-coach-next').addEventListener('click', () => { index++; show(); });
    document.addEventListener('keydown', onKey); window.addEventListener('resize', position); window.addEventListener('scroll', position, true);
    show();
}
