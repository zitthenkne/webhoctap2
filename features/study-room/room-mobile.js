// room-mobile.js — giao diện điện thoại: dock đáy một tầng + các khay trượt.
// Ý tưởng: màn chính chỉ để CÂU HỎI · PHƯƠNG ÁN · BẢNG PHIẾU; ghi chú, giải thích,
// thảo luận, thanh chủ trì và menu đều nằm trong khay, mở ra mới thấy.
// Khay không hề dời DOM — chỉ bật/tắt class trên <body> rồi CSS lo phần trượt lên,
// nhờ vậy mọi listener sẵn có của các module khác vẫn chạy nguyên.
import { room, hasSession, canControl, isShown } from './room-state.js';
import { haptic } from './room-boost.js';
import { effectiveIndex, setViewIndex } from './room-quiz-stage.js';
import { focusHub } from './room-answer.js';

const el = (id) => document.getElementById(id);
const isPhone = () => window.matchMedia('(max-width: 767px)').matches;

// 'tools' = cột ghi chú/giải thích · 'host' = thanh chủ trì · 'more' = menu · 'panel' = bảng bên
let openSheet = null;
let openPanel = null;                              // tab bảng bên đang mở trong khay 'panel' (discuss/members/rank)
let cancelDrag = () => {};
// Nút Back của điện thoại đóng khay thay vì rời phòng: mở khay = thêm 1 mục lịch sử
let histOn = false, skipPop = 0, pendPush = false;
const pushHist = () => {
    if (histOn || !isPhone()) return;
    if (skipPop) { pendPush = true; return; }       // back() của khay cũ chưa chạy xong — đẩy sau, kẻo nó lùi mất mục mới
    histOn = true;
    history.pushState({ rmSheet: 1 }, '');
};
addEventListener('popstate', () => {
    if (skipPop) {                                  // do chính ta gọi history.back()
        skipPop--;
        if (!skipPop && pendPush) { pendPush = false; if (openSheet) pushHist(); }
        return;
    }
    if (histOn) { histOn = false; closeSheet(true); }
});
const SHEET_KEY = 'roomSheetH';                    // chiều cao khay người dùng đã kéo (px)

const sheetNode = () => (
    openSheet === 'tools' ? document.querySelector('.rm-col-side')
    : openSheet === 'host' ? el('host-bar')
    : openSheet === 'more' ? el('m-more')
    : openSheet === 'panel' ? el('side-panel')
    : null
);

function clearSheetSize(node) {
    if (!node) return;
    node.style.height = '';
    node.style.maxHeight = '';
}

function closeSheet(keepHist = false) {
    cancelDrag();
    if (histOn && !keepHist) { histOn = false; skipPop++; history.back(); }
    clearSheetSize(sheetNode());
    document.body.classList.remove('sheet-tools', 'sheet-host');
    el('m-more')?.classList.add('hidden');
    el('m-scrim')?.classList.add('hidden');
    const panel = el('side-panel');
    if (panel && isPhone()) { panel.classList.add('hidden'); panel.classList.remove('flex'); }
    openSheet = null;
    openPanel = null;
    paintDock();
}

function showSheet(name) {
    if (openSheet === name) return closeSheet();
    closeSheet(true);
    openSheet = name;
    pushHist();
    el('m-scrim')?.classList.remove('hidden');
    if (name === 'tools') document.body.classList.add('sheet-tools');
    else if (name === 'host') document.body.classList.add('sheet-host');
    else if (name === 'more') el('m-more')?.classList.remove('hidden');
    if (name !== 'more') {                          // menu Thêm ngắn, cứ để tự co
        let h = 0;
        try { h = Number(localStorage.getItem(SHEET_KEY)) || 0; } catch (e) {}
        const node = sheetNode();
        if (h && node) { node.style.maxHeight = 'none'; node.style.height = Math.min(h, innerHeight * 0.92) + 'px'; }   // lưu từ màn dọc, mở lại ở màn ngang
    }
    paintDock();
}

// ---------- Kéo tay nắm để đổi chiều cao khay ----------
function initSheetDrag() {
    let node = null, y0 = 0, h0 = 0;
    cancelDrag = () => {
        if (!node) return;
        node.style.transition = '';
        node = null;
        document.querySelectorAll('.rm-sheet-grip.is-drag').forEach(g => g.classList.remove('is-drag'));
    };

    document.addEventListener('pointerdown', (e) => {
        const grip = e.target.closest?.('.rm-sheet-grip');
        if (!grip || !isPhone() || !openSheet) return;
        node = sheetNode();
        if (!node) return;
        e.preventDefault();
        grip.classList.add('is-drag');
        try { grip.setPointerCapture?.(e.pointerId); } catch (err) {}   // con trỏ giả lập có thể ném lỗi
        y0 = e.clientY;
        h0 = node.getBoundingClientRect().height;
        node.style.transition = 'none';
        node.style.maxHeight = 'none';
        node.style.height = h0 + 'px';
    });

    document.addEventListener('pointermove', (e) => {
        if (!node) return;
        const max = window.innerHeight * 0.92;
        const h = Math.max(90, Math.min(max, h0 + (y0 - e.clientY)));
        node.style.height = h + 'px';
    });

    const done = () => {
        document.querySelectorAll('.rm-sheet-grip.is-drag').forEach(g => g.classList.remove('is-drag'));
        if (!node) return;
        node.style.transition = '';
        const h = node.getBoundingClientRect().height;
        const cur = node;
        node = null;
        if (h < 150) {                              // kéo tụt xuống thì coi như đóng
            clearSheetSize(cur);
            return closeSheet();
        }
        if (openSheet !== 'more') {                 // menu Thêm ngắn, đừng lấy nó làm chuẩn cho khay khác
            try { localStorage.setItem(SHEET_KEY, String(Math.round(h))); } catch (e) {}
        }
    };
    document.addEventListener('pointerup', done);
    document.addEventListener('pointercancel', done);
}

/** Dock phải hợp cảnh: sảnh chờ khác lúc đang làm bài, chủ trì mới có nút chủ trì. */
export function paintDock() {
    document.body.classList.toggle('has-quiz', hasSession() && !room.session?.ended);
    document.body.classList.toggle('on-board', !el('stage-board')?.classList.contains('hidden'));
    document.body.classList.toggle('is-host', canControl());
    const c = el('dock-counter');
    if (c && hasSession()) {
        const t = `Câu ${effectiveIndex() + 1}/${room.session.questions.length}`;
        if (c.textContent !== t) c.textContent = t;      // cùng chữ thì đừng thay nút chữ (kéo theo dàn trang)
    }
    // Khay "Ghi chú" nay chỉ còn ghi chú riêng + báo lỗi đề: phần đáp án & bàn luận đã nằm
    // ngay dưới phương án (room-answer.js) nên khỏi đổi nhãn "Giải thích" như trước.
    document.querySelectorAll('#mobile-nav [data-m]').forEach(b => {
        const k = b.dataset.m;
        const on = (k === 'tools' && openSheet === 'tools')
            || (k === 'host' && openSheet === 'host')
            || (k === 'more' && openSheet === 'more')
            || (k === 'chat' && openSheet === 'panel');
        b.classList.toggle('is-on', on);
    });
}

function openPanelSheet(name) {
    if (openSheet === 'panel' && openPanel === name && !el('side-panel').classList.contains('hidden')) return closeSheet();
    closeSheet(true);
    openSheet = 'panel';
    openPanel = name;
    pushHist();
    el('m-scrim')?.classList.remove('hidden');
    window.dispatchEvent(new CustomEvent('room:panel', { detail: name }));
    paintDock();
}

export function initMobile() {
    window.addEventListener('room:chat-sheet', () => openPanelSheet('discuss'));
    // --- Dock ---
    el('mobile-nav')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-m]');
        if (!b) return;
        const k = b.dataset.m;
        if (k === 'prev' || k === 'next') {
            closeSheet();
            return setViewIndex(effectiveIndex() + (k === 'next' ? 1 : -1));
        }
        if (k === 'jump') {
            // Chặn cú bấm nổi lên document: bộ đóng-khi-bấm-ra-ngoài (room-quiz-stage.js)
            // thấy đích là nút dock -> đóng ngay bản đồ vừa mở (lỗi cũ: bấm "Câu x/y" không lên gì).
            e.stopPropagation();
            closeSheet();
            return void el('question-pill')?.click();
        }
        // Đang làm bài: "Bàn luận" đưa thẳng tới khối Đáp án & bàn luận ngay dưới đề (chỗ bàn chính),
        // chat tự do vẫn mở được từ nút "Chat" trong khối đó. Ở sảnh chờ vẫn là khay chat.
        if (k === 'chat' && document.body.classList.contains('has-quiz') && el('stage-quiz') && !el('stage-quiz').classList.contains('hidden')) {
            closeSheet();
            if (focusHub()) return;
        }
        if (k === 'chat' || k === 'members' || k === 'rank') return openPanelSheet({ chat: 'discuss', members: 'members', rank: 'rank' }[k]);
        if (k === 'toquiz') {
            closeSheet();
            return void document.querySelector('#stage-tabs [data-stage="quiz"]')?.click();
        }
        if (k === 'tools' || k === 'host' || k === 'more') return showSheet(k);
    });

    // --- Menu "Thêm" ---
    el('m-more')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-more]');
        if (!b) return;
        const k = b.dataset.more;
        if (!b.hasAttribute('data-keep')) closeSheet();          // công tắc (âm thanh, tự chuyển câu…) giữ khay mở để bật nhiều mục liền
        if (k === 'board' || k === 'quiz') return void document.querySelector(`#stage-tabs [data-stage="${k}"]`)?.click();
        if (k === 'chat') return void openPanelSheet('discuss');
        if (k === 'members' || k === 'rank') return void openPanelSheet(k);
        if (k === 'invite') return void el('share-room-btn')?.click();
        if (k.startsWith('p:')) return void window.dispatchEvent(new CustomEvent('room:tool', { detail: k }));
        if (k === 'find' || k === 'sound' || k === 'minutes' || k === 'follow' || k === 'notes' || k === 'speak' || k === 'zen' || k === 'autonext' || k === 'help' || k === 'monotalk' || k === 'leave') return void window.dispatchEvent(new CustomEvent('room:tool', { detail: k }));
        if (k === 'text') return void el('text-size-btn')?.click();
        if (k === 'theme') return void el('theme-btn')?.click();
        if (k === 'race') return void window.dispatchEvent(new CustomEvent('room:tool', { detail: 'race' }));
    });

    // Dải tiến độ nhóm mặc định gập còn 1 dòng (cả máy tính lẫn điện thoại) -> chạm dòng đó
    // để xổ đường đua ra; nhớ theo máy. (Nút con mắt bên trong vẫn là "ẩn hẳn dải".)
    try { document.body.classList.toggle('race-open', localStorage.getItem('roomRaceOpen') === '1'); } catch (e) {}
    document.addEventListener('click', (e) => {
        if (!(e.target.closest('.rm-race-top') || e.target.closest('[data-race-open]')) || e.target.closest('[data-race-toggle]')) return;
        const open = document.body.classList.toggle('race-open');
        try { localStorage.setItem('roomRaceOpen', open ? '1' : '0'); } catch (err) {}
    });

    el('stage-tabs')?.addEventListener('click', () => setTimeout(paintDock, 0));
    el('m-scrim')?.addEventListener('click', closeSheet);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openSheet) closeSheet(); });
    // Nút X trong bảng bên đóng luôn lớp mờ
    el('close-panel-btn')?.addEventListener('click', closeSheet);

    // --- Vuốt ngang để đổi câu ---
    // Bản 32: có phản hồi ngay khi kéo — viên "Câu N ›" trồi ra ở mép màn theo ngón tay, đủ xa thì
    // đổi màu + rung nhẹ = thả tay là sang câu (trước đây vuốt mù, không biết đã đủ xa chưa).
    let x0 = null, y0 = null, t0 = 0, st0 = 0, skip = false, armed = false, vLock = false, lastSwipe = 0;
    const stage = el('stage-quiz');
    // Bản 52 (iPad "dựt, nhảy lố câu"): ngưỡng 65px + dx ≥ 1,6·dy quá dễ — cuộn trang hơi chéo, hoặc ngón
    // trượt nhẹ lúc chạm cũng thành đổi câu. Nay: phải vuốt NGANG rõ (điện thoại 90px · iPad 150px, dx ≥ 2,2·dy),
    // đủ nhanh, không kèm cuộn dọc, và nghỉ 500ms sau mỗi lần đổi để không nhảy đôi.
    const trip = () => (isPhone() ? 90 : 150);
    const H_RATIO = 2.2;
    const scrolledV = () => Math.abs((stage?.scrollTop || 0) - st0) > 6;
    // Bản 47 (iPad): vuốt đổi câu NHƯỜNG mọi thao tác kéo khác. Trước đây kéo thanh chia 2 cột (#split-live nằm
    // trong vùng làm bài; preventDefault ở pointerdown KHÔNG chặn được touch event) là nhảy câu luôn.
    const NO_SWIPE = 'input, textarea, select, .rm-split, .rm-qtrack, .rm-qrail, li.rm-cmt, .rm-emoji-bar, .rm-quick-bar, '
        + '.rm-qmap, .rm-col-side, .rm-rf, .rm-hostbar, .mermaid-container, .katex-display, .table-responsive, .rm-sheet-grip';
    // Chạm vào một vùng đang cuộn ngang được (bảng dài, hàng chip, công thức…) -> để vùng đó cuộn
    const scrollsX = (n) => {
        for (; n && n !== stage; n = n.parentElement) {
            if (n.scrollWidth > n.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
        }
        return false;
    };
    const selecting = () => !!window.getSelection?.()?.toString().trim();
    const EDGE = 24;                     // mép màn: cử chỉ Back / Forward của Safari iPad
    const hint = () => {
        let h = el('swipe-hint');
        if (!h) {
            h = document.createElement('div');
            h.id = 'swipe-hint';
            h.className = 'rm-swipe';
            h.setAttribute('aria-hidden', 'true');
            document.body.appendChild(h);
        }
        return h;
    };
    const hideHint = () => { armed = false; el('swipe-hint')?.classList.remove('is-on', 'is-armed'); };
    stage?.addEventListener('touchmove', (e) => {
        if (x0 !== null && e.touches.length !== 1) { skip = true; hideHint(); }     // thêm ngón thứ 2 = chụm phóng to
        if (x0 === null || skip) return;
        if (selecting()) { skip = true; hideHint(); return; }
        const dx = e.touches[0].clientX - x0;
        const dy = e.touches[0].clientY - y0;
        if (!vLock && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) vLock = true;   // ý định là cuộn dọc
        if (vLock || scrolledV()) { skip = true; hideHint(); return; }
        if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * H_RATIO) { hideHint(); return; }
        const total = room.session?.questions?.length || 0;
        const to = effectiveIndex() + (dx < 0 ? 1 : -1);
        const ok = to >= 0 && to < total;
        const h = hint();
        const txt = ok ? (dx < 0 ? `Câu ${to + 1} ›` : `‹ Câu ${to + 1}`) : (dx < 0 ? 'Hết đề rồi' : 'Câu đầu rồi');
        if (h.textContent !== txt) h.textContent = txt;
        h.classList.toggle('is-left', dx > 0);
        h.classList.toggle('is-end', !ok);
        h.style.setProperty('--p', Math.min(1, Math.abs(dx) / trip()).toFixed(3));
        h.classList.add('is-on');
        const now = ok && Math.abs(dx) >= trip();
        if (now && !armed) haptic(6);
        armed = now;
        h.classList.toggle('is-armed', now);
    }, { passive: true });
    stage?.addEventListener('touchcancel', () => { x0 = null; hideHint(); }, { passive: true });
    stage?.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) { skip = true; hideHint(); return; }
        if (!hasSession()) return;
        const t = e.target;
        const x = e.touches[0].clientX;
        // Ô sửa tại chỗ (đề, ca, giải thích…) chỉ nhường khi ĐANG gõ trong nó — đề chiếm nửa màn điện thoại, vuốt
        // trên đề mà không đổi câu thì cử chỉ gần như vô dụng (bôi chọn chữ đã có selecting() lo)
        const ed = t.closest?.('[contenteditable="true"]');
        const typing = !!ed && ed.contains(document.activeElement);
        skip = typing || !!t.closest?.(NO_SWIPE) || !!openSheet || x < EDGE || x > window.innerWidth - EDGE || scrollsX(t) || selecting();
        x0 = x;
        y0 = e.touches[0].clientY;
        t0 = Date.now();
        st0 = stage.scrollTop;
        vLock = false;
    }, { passive: true });
    stage?.addEventListener('touchend', (e) => {
        hideHint();
        if (x0 === null || skip) { x0 = null; return; }
        const t = e.changedTouches[0];
        const dx = t.clientX - x0;
        const dy = t.clientY - y0;
        const slow = Date.now() - t0 > 800;
        x0 = null;
        if (Math.abs(dx) < trip() || Math.abs(dx) < Math.abs(dy) * H_RATIO || vLock || scrolledV() || slow || selecting()) return;
        if (Date.now() - lastSwipe < 500) return;
        lastSwipe = Date.now();
        setViewIndex(effectiveIndex() + (dx < 0 ? 1 : -1));
    }, { passive: true });

    initSheetDrag();
    paintDock();
}
