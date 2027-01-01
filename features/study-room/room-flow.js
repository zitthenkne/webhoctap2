import { setSideTab, currentSideTab, renderAnswerHub } from './room-answer.js';
import { canRoam, canControl } from './room-state.js';
import { isMono } from './room-ui.js';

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

    placeHud();
    const live = document.getElementById('quiz-live');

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
    parkHud();
    const pin = document.getElementById('pinned-note');
    if (pin && pinPlaceholder?.parentNode) pinPlaceholder.after(pin);
    pin?.classList.remove('is-compact', 'is-open');
    delete document.body.dataset.phase;
    key = null;
    lastIndex = null;
    manualKey = null;
}

// ---------- Bản 80: điện thoại — chip trạng thái HUD + lời ghim thu vào MỘT bong bóng tròn nổi, kéo đi đâu cũng được ----------
// Bong bóng nói bằng KÝ HIỆU: viền = giai đoạn (vàng chọn · xanh trời bàn · bạc hà chốt; có đồng hồ thì viền chạy theo giờ),
// giữa = số câu còn chưa chọn (xong hết: ✓), chấm hồng = nhóm ở câu khác, 📌 = có lời ghim. Chạm = bung khay chip đầy đủ
// (dùng lại đúng các chip sẵn có, không chép; chọn câu vẫn ở dock). Kéo như bong bóng chat: thả ra tự hít vào mép gần nhất, nhớ theo máy.
const phone = matchMedia('(max-width: 640px)');
const BUB_KEY = 'roomHudBub';
let bub = null, pop = null;
const byId = (id) => document.getElementById(id);
const shown = (id) => { const n = byId(id); return n && !n.classList.contains('hidden') ? n : null; };

function ensureBub() {
    if (bub) return;
    bub = document.createElement('button');
    bub.type = 'button'; bub.id = 'hud-bub'; bub.className = 'rm-hudbub'; bub.hidden = true;
    bub.setAttribute('aria-expanded', 'false'); bub.setAttribute('aria-controls', 'hud-pop');
    bub.innerHTML = '<span class="rm-hudbub-n"></span>';
    pop = document.createElement('div');
    pop.id = 'hud-pop'; pop.className = 'rm-hudpop'; pop.hidden = true;
    // nằm TRONG #quiz-live: các chip nhận việc qua uỷ quyền click của #quiz-live (room-quiz-stage.js), rời phòng thì ẩn theo
    (byId('quiz-live') || document.body).append(pop, bub);
    dragBub();
    // bấm một chip có việc (về câu nhóm, nhảy câu chưa chọn, xem đường đua) -> làm việc đó rồi thu lại
    pop.addEventListener('click', (e) => { if (e.target.closest('button') && !e.target.closest('#pinned-note')) setOpen(false); });
    document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !e.target.closest?.('#hud-pop, #hud-bub')) setOpen(false); }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) setOpen(false); });
    let raf = 0;
    new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paintBub(); }); })
        .observe(pop, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style'] });
    phone.addEventListener('change', placeHud);
    addEventListener('resize', () => { placeBub(); if (!pop.hidden) placePop(); });
}

// vùng được đậu: dưới thanh đầu trang, trên dock, cách mép 8px
function bounds() {
    const size = bub.offsetWidth || 48;
    const top = Math.round(document.querySelector('header.rm-bar')?.getBoundingClientRect().bottom || 0) + 8;
    const host = byId('host-bar')?.getBoundingClientRect();      // Cực hạn: thanh chủ trì nằm sát trên dock — nút tròn đậu trên nó
    const bottom = Math.round(Math.min(byId('mobile-nav')?.getBoundingClientRect().top || innerHeight, isMono() && host?.height ? host.top : Infinity)) - size - 10;
    return { size, top, bottom: Math.max(top, bottom), right: innerWidth - size - 8 };
}
function readPos() { try { return JSON.parse(localStorage.getItem(BUB_KEY)) || null; } catch (e) { return null; } }
// mặc định: mép phải, ngay trên dock (chỗ ngón cái); vị trí nhớ theo "mép trái/phải + tỉ lệ chiều cao"
function placeBub() {
    if (!bub || bub.hidden) return;
    const b = bounds(), pos = readPos();
    const x = pos?.side === 'l' ? 8 : b.right;
    const y = Math.round(b.top + (pos ? pos.y : 1) * (b.bottom - b.top));
    bub.style.left = x + 'px'; bub.style.top = y + 'px';
}
function dragBub() {
    let start = null, moved = false;
    bub.addEventListener('pointerdown', (e) => {
        if (e.button > 0) return;
        const r = bub.getBoundingClientRect();
        start = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId };
        moved = false;
    });
    bub.addEventListener('pointermove', (e) => {
        if (!start || e.pointerId !== start.id) return;
        if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
        if (!moved) { moved = true; bub.setPointerCapture(e.pointerId); bub.classList.add('is-drag'); setOpen(false); }
        const b = bounds();
        bub.style.left = Math.min(b.right, Math.max(8, e.clientX - start.dx)) + 'px';
        bub.style.top = Math.min(b.bottom, Math.max(b.top, e.clientY - start.dy)) + 'px';
    });
    const end = (e) => {
        if (!start || e.pointerId !== start.id) return;
        start = null;
        if (!moved) return;
        bub.classList.remove('is-drag');
        const b = bounds(), r = bub.getBoundingClientRect();
        const side = r.left + r.width / 2 < innerWidth / 2 ? 'l' : 'r';
        const y = b.bottom > b.top ? (r.top - b.top) / (b.bottom - b.top) : 1;
        try { localStorage.setItem(BUB_KEY, JSON.stringify({ side, y: Math.round(Math.min(1, Math.max(0, y)) * 1000) / 1000 })); } catch (err) {}
        placeBub();                                      // hít vào mép gần nhất (có transition)
    };
    bub.addEventListener('pointerup', end);
    bub.addEventListener('pointercancel', end);
    // chạm (không kéo) = bung / thu khay
    bub.addEventListener('click', (e) => { if (moved) { e.preventDefault(); moved = false; return; } setOpen(pop.hidden); });
}
function setOpen(on) {
    if (!pop) return;
    pop.hidden = !on;
    bub.classList.toggle('is-open', on);
    bub.setAttribute('aria-expanded', String(on));
    if (on) placePop();
}
// khay mở về phía còn chỗ: cạnh mép bong bóng đang đậu, lên trên nếu dưới thiếu chỗ
function placePop() {
    const r = bub.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    const left = r.left + r.width / 2 < innerWidth / 2 ? r.left : r.right - w;
    const below = r.bottom + 8, dockTop = byId('mobile-nav')?.getBoundingClientRect().top || innerHeight;
    const top = below + h <= dockTop - 8 ? below : r.top - 8 - h;
    pop.style.left = Math.min(innerWidth - w - 8, Math.max(8, left)) + 'px';
    pop.style.top = Math.max(8, top) + 'px';
    pop.style.transformOrigin = `${left > r.left - 1 ? 'left' : 'right'} ${top < r.top ? 'bottom' : 'top'}`;
}
function paintBub() {
    if (!bub || bub.hidden) return;
    const ring = shown('timer-ring');
    const left = shown('left-chip') ? parseInt(byId('left-text')?.textContent.replace(/\D+/g, ' ').trim(), 10) : 0;
    const n = left > 0 ? String(left) : '✓';
    const t = bub.firstElementChild;
    if (t.textContent !== n) t.textContent = n;
    bub.style.setProperty('--p', ring ? (parseFloat(ring.style.getPropertyValue('--p')) || 0) : 100);
    bub.classList.toggle('has-timer', !!ring);
    bub.classList.toggle('is-urgent', !!ring?.classList.contains('urgent'));
    bub.classList.toggle('has-talk', !!shown('talk-chip'));
    bub.classList.toggle('has-focus', !!shown('focus-chip'));      // nhóm đang ở câu khác -> chấm hồng
    bub.classList.toggle('has-pin', !!shown('pinned-note'));       // chủ trì có lời ghim -> 📌
    // đọc màn hình: đọc đủ như khay
    const label = ['Trạng thái câu này', byId('phase-chip')?.textContent.trim(), left > 0 && `còn ${left} câu chưa chọn`,
        shown('focus-chip') && 'nhóm đang ở câu khác', shown('pinned-note') && 'có lời ghim'].filter(Boolean).join(', ');
    if (bub.getAttribute('aria-label') !== label) bub.setAttribute('aria-label', label);
}
function placeHud() {
    ensureBub();
    const live = byId('quiz-live');
    const on = phone.matches && !!live && !live.classList.contains('hidden');
    const row = live?.querySelector('.rm-topbar-row');
    const chips = document.querySelector('.rm-hudchips');
    const pin = byId('pinned-note');
    if (pin && !pinPlaceholder) {
        pinPlaceholder = document.createComment('Vị trí lời ghim');
        pin.before(pinPlaceholder);
    }
    if (on) {
        if (chips && chips.parentElement !== pop) pop.prepend(chips);
        if (pin && (pin.parentElement !== pop || pin !== pop.lastElementChild)) pop.appendChild(pin);
        pin?.classList.remove('is-compact');
    } else {
        if (chips && row && chips.parentElement !== row) (byId('hud-opts') || row.lastElementChild).after(chips);
        if (pin && live && !live.classList.contains('hidden') && row) {
            if (pin.parentElement !== row || pin !== row.lastElementChild) row.appendChild(pin);
            pin.classList.add('is-compact');
        }
        setOpen(false);
    }
    const wasHidden = bub.hidden;
    bub.hidden = !on;
    document.body.classList.toggle('hud-bub', on);
    if (on) { if (wasHidden) placeBub(); paintBub(); }
}
function parkHud() {
    if (!bub) return;
    const row = document.querySelector('#quiz-live .rm-topbar-row');
    const chips = document.querySelector('.rm-hudchips');
    if (chips && row && chips.parentElement !== row) (byId('hud-opts') || row.lastElementChild).after(chips);
    setOpen(false);
    bub.hidden = true;
    document.body.classList.remove('hud-bub');
}
