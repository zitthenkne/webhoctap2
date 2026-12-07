import { db } from '../../../core/firebase-init.js';
import { sessionUser } from '../../../core/auth-session.js';
import { doc, collection } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { setDocQ, updateDocQ } from '../../../core/offline-write.js';
import { showToast, showConfirm } from '../../../core/utils.js';
import { S } from './library-state.js';
import { folderById, folderPath, subtreeIds, escapeHtml, quizFolderOf, folderHex } from './library-helpers.js';
import { loadAndDisplayLibrary, ensureFullLibraryLoaded } from './library-data.js';
import { fetchQuizFull, questionsWritten } from '../quiz-fresh.js';
import { prefetchSets, getSetQuestions, cachedQuestions, loadingIds, onCacheChange } from './quiz-mix-cache.js';
import { readSrsMap } from '../quiz-srs-store.js';
import { MAX_DOC_BYTES, allocate, buildMix, autoMixTitle, estimateBytes, newSeed, srsPriority, previewText, mixTip, MIX_PRESETS } from '../quiz-mix-core.js';

const colors = ['#F7A8C4', '#B8A6F0', '#9ED8C3', '#FFD39A', '#9CCBF5', '#F5B49A', '#C9E59A', '#E8A6E0'];
const norm = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const count = q => Math.max(0, Number(q.questionCount) || 0);
// Công thức gần đây.
const recipes = () => {
    try {
        const r = JSON.parse(localStorage.getItem('quizMixRecipes') || '[]');
        return Array.isArray(r) ? r.slice(0, 5) : [];
    } catch {
        return [];
    }
};

function priorityFor(mode) {
    return id => srsPriority(readSrsMap(id), mode);
}

export function preloadMix() {
    if (!document.getElementById('quiz-mix-css')) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.id = 'quiz-mix-css';
        link.href = new URL('./quiz-mix.css', import.meta.url).href;
        document.head.appendChild(link);
    }
}

let closeCurrent = null;

export async function openMixBuilder(opts = {}) {
    opts = opts || {};
    if (document.querySelector('.qm-overlay')) closeCurrent?.();
    let { quizIds = [], folderId = null, fromMix = null, fromSelection = false } = opts;
    quizIds = quizIds || [];
    preloadMix();
    if (!quizIds.length && !folderId && !fromMix && !fromSelection) folderId = S.currentFolderId || null;
    const state = { selected: new Set(fromSelection ? S.selectedQuizIds : quizIds), expanded: new Set(), search: '', total: 60, mode: 'proportional', custom: {}, order: 'shuffle', keepCases: true, priority: 'random', seed: newSeed(), title: '', titleEdited: false, folderId: folderId || S.currentFolderId || null, busy: false, ready: false, recipes: recipes() };
    const overlay = document.createElement('div');
    overlay.className = 'qm-overlay';
    const step = (n, title, hint) => `<div class="qm-step"><span class="qm-step-num">${n}</span><div><h3>${title}</h3><p class="qm-step-hint">${hint}</p></div></div>`;
    overlay.innerHTML = `
        <div class="qm-dialog" role="dialog" aria-modal="true" aria-labelledby="qm-title">
            <header class="qm-header"><span class="qm-icon"><i class="fas fa-shuffle"></i></span><div><h2 id="qm-title">Tạo đề trộn</h2><p>Gộp nhiều bộ đề thành một bài thi thử</p></div><button type="button" class="qm-close" aria-label="Đóng"><i class="fas fa-xmark"></i></button></header>
            <div class="qm-body"><nav class="qm-stepnav">${['Nguồn', 'Số câu', 'Tùy chọn', 'Lưu'].map((label, i) => `<button type="button" data-goto="${i + 1}"><span class="qm-step-num">${i + 1}</span> ${label}</button>`).join('')}</nav><div class="qm-tip" aria-live="polite"></div><div class="qm-recipes"></div><div class="qm-columns">
                <section class="qm-card qm-step-1 qm-source">
                    ${step(1, 'Chọn nguồn', 'Tick bộ đề hoặc cả thư mục')}
                    <div class="qm-search-wrap"><i class="fas fa-magnifying-glass"></i><input class="qm-search" type="search" placeholder="Tìm bộ đề / thư mục" aria-label="Tìm bộ đề / thư mục"></div>
                    <div class="qm-source-actions"><button type="button" class="qm-link-chip" data-action="all"><i class="fas fa-check-double"></i> Chọn tất cả</button><button type="button" class="qm-link-chip" data-action="none"><i class="fas fa-eraser"></i> Bỏ chọn</button><span class="qm-picked"></span></div>
                    <div class="qm-tree">Đang tải thư viện…</div>
                </section><div class="qm-right">
                    <section class="qm-card qm-step-2 qm-allocation"></section>
                    <section class="qm-card qm-step-3">${step(3, 'Tùy chọn', 'Thêm chút gia vị cho bài thi')}
                        <p class="qm-label">Thứ tự</p><div class="qm-tiles"><button type="button" class="qm-tile qm-tile-sm" data-order="shuffle"><i class="fas fa-shuffle"></i> Trộn lẫn</button><button type="button" class="qm-tile qm-tile-sm" data-order="grouped"><i class="fas fa-layer-group"></i> Theo từng bộ</button></div>
                        <label class="qm-switch-row"><span class="qm-switch-text"><b>Giữ nguyên ca lâm sàng</b><small>Các câu cùng một ca luôn đi liền nhau</small></span><input type="checkbox" role="switch" class="qm-switch qm-cases" checked></label>
                        <p class="qm-label">Ưu tiên</p><div class="qm-prio-row"><button type="button" class="qm-chip qm-prio" data-priority="random"><i class="fas fa-dice"></i> Ngẫu nhiên</button><button type="button" class="qm-chip qm-prio" data-priority="weak"><i class="fas fa-heart-crack"></i> Câu hay sai</button><button type="button" class="qm-chip qm-prio" data-priority="new"><i class="fas fa-seedling"></i> Câu chưa học</button></div><p class="qm-hint">Dựa trên lịch ôn ngắt quãng trên máy này</p>
                    </section>
                    <section class="qm-card qm-step-4">${step(4, 'Lưu', 'Đặt tên và chỗ cất')}
                        <label class="qm-label" for="qm-name">Tên</label><div class="qm-field"><i class="fas fa-pen"></i><input id="qm-name" class="qm-name" maxlength="120"><button type="button" class="qm-dice" title="Đặt lại tên tự động"><i class="fas fa-dice"></i></button></div>
                        <label class="qm-label" for="qm-folder">Lưu vào</label><div class="qm-field"><i class="fas fa-folder"></i><select id="qm-folder" class="qm-folder"></select></div>
                    </section>
                </div></div></div><footer class="qm-footer"></footer>
        </div>`;
    document.body.appendChild(overlay);
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const el = selector => overlay.querySelector(selector);
    let previewTimer;
    const unsubscribe = onCacheChange(() => { renderTree(); schedulePreview(); });
    const stepObserver = new IntersectionObserver(entries => { entries.forEach(entry => { if (entry.isIntersecting) overlay.querySelectorAll('[data-goto]').forEach(button => button.classList.toggle('is-active', entry.target.classList.contains(`qm-step-${button.dataset.goto}`))); }); }, { root: el('.qm-body') });
    overlay.querySelectorAll('section.qm-card').forEach(section => stepObserver.observe(section));
    const close = () => { stepObserver.disconnect(); unsubscribe(); clearTimeout(previewTimer); document.removeEventListener('keydown', onKey); overlay.remove(); document.body.style.overflow = oldOverflow; if (closeCurrent === close) closeCurrent = null; };
    closeCurrent = close;
    const onKey = e => { if (e.key === 'Escape' && !state.busy) close(); };
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', e => { if (!state.busy && (e.target === overlay || e.target.closest('.qm-close'))) close(); });
    const available = () => S.userQuizSets.filter(q => q.deleted !== true && count(q) > 0);
    const selected = () => [...state.selected].map(id => available().find(q => q.id === id)).filter(Boolean);
    const allocation = () => allocate(selected().map(q => ({ id: q.id, count: count(q) })), state.total, state.mode, state.custom);
    const loadedAllocation = (sets, settings) => allocate(sets.map(s => ({ id: s.id, count: s.questions.length })), Math.max(1, Math.min(sets.reduce((sum, s) => sum + s.questions.length, 0), settings.total)), settings.mode, settings.custom);
    function schedulePreview() {
        clearTimeout(previewTimer);
        previewTimer = setTimeout(() => {
            const preview = el('.qm-preview'), sources = selected();
            if (!preview) return;
            preview.hidden = !sources.length;
            if (!sources.length) return;
            const sets = sources.map(q => ({ id: q.id, title: q.title, questions: cachedQuestions(q.id) }));
            const ready = sets.filter(s => s.questions).length;
            const content = ready < sets.length
                ? `<p class="qm-preview-wait"><i class="fas fa-spinner fa-spin"></i> Đang tải câu (${ready}/${sets.length})…</p>`
                : `<ol class="qm-preview-list">${buildMix(sets, loadedAllocation(sets, state), { seed: state.seed, order: state.order, keepCases: state.keepCases, priorityOf: priorityFor(state.priority) }).questions.slice(0, 3).map(q => `<li style="--sc:${colors[sources.findIndex(s => s.id === q.mixFrom.id) % colors.length]}"><span class="qm-preview-src">${escapeHtml(q.mixFrom.title || '')}</span><p>${escapeHtml(previewText(q))}</p></li>`).join('')}</ol>`;
            preview.innerHTML = `<div class="qm-preview-head"><b><i class="fas fa-eye"></i> Xem trước</b><button type="button" class="qm-reroll"><i class="fas fa-dice"></i> Bốc lại</button></div>${content}`;
        }, 120);
    }
    function prefetchSelected() { prefetchSets(selected().map(q => q.id)); }
    const openSelected = () => { for (const q of selected()) for (const f of folderPath(quizFolderOf(q))) state.expanded.add(f.id); };
    // Dựng cây nguồn.
    function renderTree() {
        if (!state.ready) return;
        const all = available(), term = norm(state.search);
        const matching = q => !term || norm(q.title).includes(term) || folderPath(quizFolderOf(q)).some(f => norm(f.name).includes(term));
        const tree = el('.qm-tree'), scroll = tree.scrollTop, active = document.activeElement;
        const focusAttr = tree.contains(active) && ['quiz', 'folder', 'expand'].find(key => active.dataset[key]);
        const focusValue = focusAttr && active.dataset[focusAttr];
        const sourceColor = q => { const i = selected().findIndex(s => s.id === q.id); return colors[i < 0 ? 0 : i % colors.length]; };
        const loading = loadingIds();
        const row = (q, depth) => `<label class="qm-tree-row qm-set-row${state.selected.has(q.id) ? ' is-on' : ''}" style="--depth:${depth};--sc:${sourceColor(q)}"><span class="qm-expand-spacer" aria-hidden="true"></span><input type="checkbox" data-quiz="${escapeHtml(q.id)}" ${state.selected.has(q.id) ? 'checked' : ''}><span class="qm-ellipsis">${escapeHtml(q.title || '')}</span><span class="qm-count">${count(q)} câu</span>${state.selected.has(q.id) ? (cachedQuestions(q.id) ? '<i class="qm-ready fas fa-circle-check" title="Đã tải xong"></i>' : loading.has(q.id) ? '<i class="qm-loading fas fa-spinner fa-spin"></i>' : '') : ''}</label>`;
        const folder = (f, depth, seen = new Set()) => {
            if (seen.has(f.id)) return '';
            const ids = subtreeIds(f.id), allInside = all.filter(q => ids.has(quizFolderOf(q))), visible = allInside.filter(matching);
            if (term && !visible.length) return '';
            const expanded = term || state.expanded.has(f.id), n = allInside.filter(q => state.selected.has(q.id)).length;
            const children = S.userFolders.filter(c => c.id !== f.id && c.parentId === f.id);
            const nextSeen = new Set(seen); nextSeen.add(f.id);
            return `<div class="qm-tree-row qm-folder-row" style="--depth:${depth};--fc:${escapeHtml(folderHex(f))}"><button class="qm-expand${expanded ? ' is-open' : ''}" type="button" data-expand="${escapeHtml(f.id)}" aria-label="${expanded ? 'Thu gọn' : 'Mở rộng'}"><i class="fas fa-chevron-right"></i></button><input type="checkbox" data-folder="${escapeHtml(f.id)}" ${n && n === allInside.length ? 'checked' : ''} data-partial="${n > 0 && n < allInside.length}"><span class="qm-ellipsis"><i class="fas fa-folder"></i> ${escapeHtml(f.name || '')}</span><span class="qm-count">${allInside.length} bộ · ${allInside.reduce((s, q) => s + count(q), 0)} câu</span></div>${expanded ? children.map(c => folder(c, depth + 1, nextSeen)).join('') + all.filter(q => quizFolderOf(q) === f.id && matching(q)).map(q => row(q, depth + 1)).join('') : ''}`;
        };
        const root = S.userFolders.filter(f => !f.parentId || f.parentId === f.id || !folderById(f.parentId));
        const loose = all.filter(q => (!quizFolderOf(q) || !folderById(quizFolderOf(q))) && matching(q));
        tree.innerHTML = root.map(f => folder(f, 0)).join('') + (loose.length ? `<div class="qm-tree-label">Chưa xếp thư mục</div>${loose.map(q => row(q, 0)).join('')}` : '');
        if (term && !all.some(matching)) tree.innerHTML = '<div class="qm-empty-mini"><i class="fas fa-face-meh-blank"></i> Không thấy bộ đề nào khớp</div>';
        tree.scrollTop = scroll;
        if (focusAttr) [...tree.querySelectorAll(`[data-${focusAttr}]`)].find(node => node.dataset[focusAttr] === focusValue)?.focus({ preventScroll: true });
        el('.qm-picked').textContent = `Đã chọn ${selected().length} bộ · ${selected().reduce((s, q) => s + count(q), 0)} câu`;
        overlay.querySelectorAll('[data-partial="true"]').forEach(input => { input.indeterminate = true; });
    }
    function renderRecipes() {
        el('.qm-recipes').hidden = !state.recipes.length;
        el('.qm-recipes').innerHTML = state.recipes.length ? `<i class="fas fa-clock-rotate-left"></i> Công thức gần đây ${state.recipes.map((r, i) => `<button type="button" class="qm-chip qm-recipe" data-recipe="${i}"><i class="fas fa-bookmark"></i> ${escapeHtml(r.label || '')}</button>`).join('')}` : '';
    }
    // Phân bổ số câu.
    function renderAllocation(input = null) {
        const sources = selected(), max = sources.reduce((s, q) => s + count(q), 0);
        if (max) state.total = Math.max(1, Math.min(max, Math.floor(Number(state.total) || 60)));
        const alloc = allocation(), total = Object.values(alloc).reduce((a, b) => a + b, 0);
        if (state.mode === 'custom' && max) state.total = total;
        const tip = mixTip({ picked: sources.length, total, max, mode: state.mode, priority: state.priority, zeroSources: state.mode === 'custom' ? sources.filter(q => !alloc[q.id]).length : 0, loading: state.busy });
        el('.qm-tip').innerHTML = `<span class="qm-cat"><i class="fas fa-cat"></i></span><p class="qm-bubble"><i class="fas ${escapeHtml(tip.icon)}"></i> ${escapeHtml(tip.text)}</p>`;
        const presetActive = preset => state.total === (preset.total === 'all' ? max : preset.total) && state.mode === preset.mode && state.priority === preset.priority && (!preset.order || state.order === preset.order);
        if (!state.titleEdited) state.title = autoMixTitle(sources.map(q => q.title || ''), total, { folderName: folderId ? (folderById(folderId)?.name || '') : '' });
        el('.qm-name').value = state.title;
        el('.qm-name').placeholder = state.title;
        if (input) {
            const other = el(input.matches('#qm-total') ? '.qm-range' : '#qm-total');
            other.value = total;
            input.value = total;
            el('.qm-bar').querySelectorAll('span').forEach((span, i) => { const pct = total ? (alloc[sources[i].id] || 0) / total * 100 : 0; span.style.width = `${pct}%`; span.textContent = pct >= 12 ? `${Math.round(pct)}%` : ''; });
            overlay.querySelectorAll('.qm-allocation-row').forEach((row, i) => {
                const n = alloc[sources[i].id] || 0, pct = total ? Math.round(n / total * 100) : 0;
                row.dataset.n = n; row.querySelector('.qm-alloc-n').textContent = `${n} câu`; row.querySelector('.qm-pct').textContent = `${pct}%`; row.querySelector('.qm-mini i').style.width = `${n / count(sources[i]) * 100}%`;
            });
            overlay.querySelectorAll('.qm-quick').forEach(b => b.classList.toggle('is-on', Number(b.dataset.total) === total));
            overlay.querySelectorAll('[data-preset]').forEach(b => b.setAttribute('aria-pressed', String(presetActive(MIX_PRESETS.find(p => p.key === b.dataset.preset)))));
            const sums = overlay.querySelectorAll('.qm-sum'); sums[0].lastChild.textContent = ` ${total} câu`; sums[1].lastChild.textContent = ` ${sources.length} bộ`; sums[2].lastChild.textContent = ` ~${total} phút`;
            overlay.querySelectorAll('[data-save]').forEach(button => { button.disabled = !total || state.busy; });
            schedulePreview();
            return;
        }
        el('.qm-allocation').innerHTML = `${step(2, 'Số câu &amp; tỉ lệ', 'Bao nhiêu câu, mỗi bộ góp bao nhiêu')}
            <div class="qm-presets">${MIX_PRESETS.map(p => `<button type="button" class="qm-chip qm-preset" data-preset="${escapeHtml(p.key)}" aria-pressed="${presetActive(p)}"><i class="fas ${escapeHtml(p.icon)}"></i> ${escapeHtml(p.label)}</button>`).join('')}</div>
            ${!max ? '<div class="qm-empty"><i class="fas fa-wand-magic-sparkles"></i><p>Tick vài bộ đề ở bước 1 là có ngay bài thi thử ✨</p></div>' : `
            <div class="qm-counter"><button type="button" class="qm-round" data-step="-1" aria-label="Giảm" ${state.mode === 'custom' ? 'disabled' : ''}><i class="fas fa-minus"></i></button><input id="qm-total" class="qm-big" type="number" min="1" max="${max}" value="${total}" ${state.mode === 'custom' ? 'readonly' : ''}><button type="button" class="qm-round" data-step="1" aria-label="Tăng" ${state.mode === 'custom' ? 'disabled' : ''}><i class="fas fa-plus"></i></button><span class="qm-of">/ ${max} câu có sẵn</span></div>
            <input class="qm-range" type="range" min="1" max="${max}" value="${total}" ${state.mode === 'custom' ? 'disabled' : ''}>
            <div class="qm-quick-row">${[20, 40, 50, 100].filter(n => n <= max).map(n => `<button type="button" class="qm-chip qm-quick${n === total ? ' is-on' : ''}" data-total="${n}">${n}</button>`).join('')}<button type="button" class="qm-chip qm-quick${max === total ? ' is-on' : ''}" data-total="${max}">Tất cả</button></div>
            <div class="qm-tiles">${[['proportional', 'scale-balanced', 'Theo tỉ lệ', 'Bộ nhiều câu góp nhiều hơn'], ['equal', 'equals', 'Chia đều', 'Mỗi bộ góp ngang nhau'], ['custom', 'sliders', 'Tự chỉnh', 'Tự đặt số câu từng bộ']].map(([v, icon, label, hint]) => `<button type="button" class="qm-tile" data-mode="${v}" aria-pressed="${state.mode === v}"><i class="fas fa-${icon}"></i><b>${label}</b><small>${hint}</small></button>`).join('')}</div>
            <div class="qm-bar">${sources.map((q, i) => { const pct = total ? (alloc[q.id] || 0) / total * 100 : 0; return `<span style="width:${pct}%;background:${colors[i % colors.length]}">${pct >= 12 ? `${Math.round(pct)}%` : ''}</span>`; }).join('')}</div>
            <div class="qm-alloc-list">${sources.map((q, i) => { const n = alloc[q.id] || 0, pct = total ? Math.round(n / total * 100) : 0; return `
                <div class="qm-allocation-row${state.mode === 'custom' ? ' is-custom' : ''}" data-n="${n}" style="--sc:${colors[i % colors.length]}"><span class="qm-dot"></span><div class="qm-alloc-main"><span class="qm-ellipsis">${escapeHtml(q.title || '')}</span><span class="qm-mini"><i style="width:${n / count(q) * 100}%"></i></span></div><b class="qm-alloc-n">${n} câu</b><span class="qm-pct">${pct}%</span>
                    ${state.mode === 'custom' ? `<div class="qm-stepper"><button type="button" class="qm-round" data-step="-1" data-id="${escapeHtml(q.id)}" aria-label="Giảm"><i class="fas fa-minus"></i></button><input type="number" min="0" max="${count(q)}" value="${n}" data-custom="${escapeHtml(q.id)}"><button type="button" class="qm-round" data-step="1" data-id="${escapeHtml(q.id)}" aria-label="Tăng"><i class="fas fa-plus"></i></button></div>` : ''}
                    <button type="button" class="qm-remove" data-remove="${escapeHtml(q.id)}" aria-label="Bỏ ${escapeHtml(q.title || '')}"><i class="fas fa-xmark"></i></button></div>`; }).join('')}</div>`}<div class="qm-preview" hidden></div>`;
        el('.qm-footer').innerHTML = `<div class="qm-progress" style="width:0%"></div><div class="qm-sums"><span class="qm-sum"><i class="fas fa-bullseye"></i> ${total} câu</span><span class="qm-sum"><i class="fas fa-book"></i> ${sources.length} bộ</span><span class="qm-sum"><i class="fas fa-clock"></i> ~${total} phút</span></div>
            <button type="button" class="qm-secondary" data-save="only" ${!total || state.busy ? 'disabled' : ''}><i class="fas fa-bookmark"></i> Chỉ lưu</button><button type="button" class="qm-primary" data-save="start" ${!total || state.busy ? 'disabled' : ''}><i class="fas fa-play"></i> <span class="qm-primary-long">Lưu &amp; làm ngay</span><span class="qm-primary-short">Làm ngay</span></button>`;
        schedulePreview();
    }
    function renderOptions() { overlay.querySelectorAll('[data-order], [data-priority]').forEach(b => { const key = b.dataset.order ? 'order' : 'priority', active = state[key] === b.dataset[key]; b.setAttribute('aria-pressed', String(active)); b.classList.toggle('is-on', active); }); }
    function refresh(tree = false) { if (tree) { prefetchSelected(); renderTree(); } renderAllocation(); }
    el('.qm-search').addEventListener('input', e => { state.search = e.target.value; renderTree(); });
    el('.qm-name').addEventListener('input', e => { state.title = e.target.value; state.titleEdited = true; });
    el('.qm-folder').addEventListener('change', e => { state.folderId = e.target.value || null; });
    el('.qm-cases').addEventListener('change', e => { state.keepCases = e.target.checked; schedulePreview(); });
    overlay.addEventListener('change', e => {
        const t = e.target;
        if (t.dataset.quiz) { t.checked ? state.selected.add(t.dataset.quiz) : state.selected.delete(t.dataset.quiz); refresh(true); }
        else if (t.dataset.folder) { const ids = subtreeIds(t.dataset.folder); available().filter(q => ids.has(quizFolderOf(q))).forEach(q => t.checked ? state.selected.add(q.id) : state.selected.delete(q.id)); refresh(true); }
        else if (t.matches('#qm-total, .qm-range')) { state.total = Math.max(1, Number(t.value) || 1); refresh(); }
        else if (t.dataset.custom) { state.custom[t.dataset.custom] = Math.max(0, Math.min(Number(t.max), Math.floor(Number(t.value) || 0))); refresh(); }
    });
    overlay.addEventListener('input', e => { if (e.target.matches('#qm-total, .qm-range')) { state.total = Math.max(1, Number(e.target.value) || 1); renderAllocation(e.target); } });
    overlay.addEventListener('click', async e => {
        const b = e.target.closest('button'); if (!b || state.busy) return;
        if (b.dataset.goto) { el(`section.qm-step-${b.dataset.goto}`).scrollIntoView({ behavior: 'smooth', block: 'start' }); }
        else if (b.dataset.preset) { const preset = MIX_PRESETS.find(p => p.key === b.dataset.preset); state.total = preset.total === 'all' ? selected().reduce((sum, q) => sum + count(q), 0) : preset.total; state.mode = preset.mode; state.priority = preset.priority; if (preset.order) state.order = preset.order; renderOptions(); prefetchSelected(); refresh(); }
        else if (b.dataset.expand) { state.expanded.has(b.dataset.expand) ? state.expanded.delete(b.dataset.expand) : state.expanded.add(b.dataset.expand); renderTree(); }
        else if (b.dataset.action) { state.selected = new Set(b.dataset.action === 'all' ? available().map(q => q.id) : []); refresh(true); }
        else if (b.dataset.remove) { state.selected.delete(b.dataset.remove); refresh(true); }
        else if (b.dataset.total !== undefined) { state.total = Number(b.dataset.total); if (state.mode === 'custom') { state.custom = allocate(selected().map(q => ({ id: q.id, count: count(q) })), state.total, 'proportional'); } refresh(); }
        else if (b.dataset.mode) { if (b.dataset.mode === 'custom' && state.mode !== 'custom') state.custom = allocation(); state.mode = b.dataset.mode; refresh(); }
        else if (b.dataset.step) { if (!b.dataset.id) { state.total = Math.max(1, Math.min(selected().reduce((s, q) => s + count(q), 0), state.total + Number(b.dataset.step))); refresh(); } else { const q = selected().find(q => q.id === b.dataset.id); if (!q) return; state.custom[q.id] = Math.max(0, Math.min(count(q), (allocation()[q.id] || 0) + Number(b.dataset.step))); refresh(); } }
        else if (b.dataset.order || b.dataset.priority) { const key = b.dataset.order ? 'order' : 'priority'; state[key] = b.dataset[key]; renderOptions(); renderAllocation(); }
        else if (b.classList.contains('qm-reroll')) { state.seed = newSeed(); schedulePreview(); }
        else if (b.classList.contains('qm-dice')) { state.titleEdited = false; renderAllocation(); }
        else if (b.dataset.recipe !== undefined) { const r = state.recipes[Number(b.dataset.recipe)]; state.selected = new Set((r.quizIds || []).filter(id => available().some(q => q.id === id))); state.total = r.total; state.mode = r.mode; state.custom = { ...r.custom }; state.order = r.order; state.keepCases = r.keepCases; state.priority = r.priority; el('.qm-cases').checked = state.keepCases; openSelected(); renderOptions(); refresh(true); }
        // Lưu đề trộn.
        else if (b.dataset.save) {
            const sources = selected().map(q => ({ id: q.id, title: q.title, questionCount: count(q) }));
            const max = sources.reduce((sum, q) => sum + q.questionCount, 0);
            state.total = max ? Math.max(1, Math.min(max, Math.floor(Number(state.total) || 1))) : 0;
            const snapshot = { sources, total: state.total, mode: state.mode, custom: { ...state.custom }, order: state.order, keepCases: state.keepCases, priority: state.priority, seed: state.seed, title: state.title, titleEdited: state.titleEdited, folderId: state.folderId, recipes: [...state.recipes], action: b.dataset.save };
            state.busy = true;
            refresh();
            const controls = [...overlay.querySelectorAll('.qm-dialog input, .qm-dialog select, .qm-dialog button:not(.qm-close)')].map(control => [control, control.disabled]);
            controls.forEach(([control]) => { control.disabled = true; });
            try {
                const user = sessionUser();
                if (!user) { showToast('Vui lòng đăng nhập để tạo đề trộn.', 'info'); return; }
                const sources = snapshot.sources;
                const progress = (i, k) => { el('[data-save="start"]').innerHTML = `<i class="fas fa-spinner fa-spin"></i> Đang gom câu ${i}/${k}…`; el('.qm-progress').style.width = `${k ? i / k * 100 : 0}%`; };
                let done = 0;
                progress(0, sources.length);
                const sets = await Promise.all(sources.map(async source => { const questions = await getSetQuestions(source.id); progress(++done, sources.length); return { id: source.id, title: source.title, questions }; }));
                const alloc = loadedAllocation(sets, snapshot);
                const seed = snapshot.seed, result = buildMix(sets, alloc, { seed, order: snapshot.order, keepCases: snapshot.keepCases, priorityOf: priorityFor(snapshot.priority) });
                if (!result.questions.length) { showToast('Không có câu hỏi để tạo đề trộn.', 'error'); return; }
                const bytes = estimateBytes(result.questions);
                if (bytes > MAX_DOC_BYTES) { showToast(`Đề trộn quá lớn (~${Math.ceil(bytes / 1024)} KB). Hãy giảm số câu.`, 'error'); return; }
                const title = (snapshot.titleEdited && snapshot.title.trim()) || autoMixTitle(sources.map(q => q.title || ''), result.questions.length, { folderName: snapshot.folderId ? (folderById(snapshot.folderId)?.name || '') : '' });
                const ref = doc(collection(db, 'quiz_sets'));
                await setDocQ(ref, { userId: user.uid, title, questionCount: result.questions.length, questions: result.questions, createdAt: new Date(), updatedAt: new Date(), isPublic: false, folderId: snapshot.folderId, mix: { v: 1, sources: result.perSource.filter(source => source.n > 0), total: result.questions.length, mode: snapshot.mode, order: snapshot.order, keepCases: snapshot.keepCases, priority: snapshot.priority, seed } });
                try { localStorage.setItem('quizMixRecipes', JSON.stringify([{ label: title.slice(0, 40), quizIds: sources.map(q => q.id), total: snapshot.total, mode: snapshot.mode, custom: snapshot.custom, order: snapshot.order, keepCases: snapshot.keepCases, priority: snapshot.priority, at: Date.now() }, ...snapshot.recipes].slice(0, 5))); } catch {}
                if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    const button = el(`[data-save="${snapshot.action}"]`), confetti = document.createElement('div');
                    confetti.className = 'qm-confetti';
                    confetti.innerHTML = Array.from({ length: 18 }, (_, i) => `<span style="--dx:${Math.round(Math.random() * 240 - 120)}px;--dy:${Math.round(Math.random() * 240 - 120)}px;background:${colors[i % colors.length]}"></span>`).join('');
                    button.appendChild(confetti);
                    await new Promise(resolve => setTimeout(resolve, 450));
                }
                if (snapshot.action === 'start') window.location.href = `features/quiz/quiz.html?id=${ref.id}`;
                else { showToast(`Đã tạo "${title}"`, 'success'); close(); S.isLibraryFullyLoaded = false; await loadAndDisplayLibrary(); }
            } catch (err) { showToast(`Lỗi khi lưu đề trộn: ${err.message}`, 'error'); }
            finally { state.busy = false; controls.forEach(([control, disabled]) => { control.disabled = disabled; }); if (overlay.isConnected) refresh(); }
        }
    });
    try {
        await ensureFullLibraryLoaded();
        if (state.folderId && !folderById(state.folderId)) state.folderId = null;
        if (folderId) { const ids = subtreeIds(folderId); available().filter(q => ids.has(quizFolderOf(q))).forEach(q => state.selected.add(q.id)); }
        if (fromMix) { state.selected = new Set((fromMix.sources || []).map(s => s.id)); state.mode = 'custom'; state.custom = Object.fromEntries((fromMix.sources || []).map(s => [s.id, s.n])); state.total = fromMix.total; state.order = fromMix.order ?? 'shuffle'; state.keepCases = fromMix.keepCases ?? true; state.priority = fromMix.priority ?? 'random'; }
        state.selected = new Set([...state.selected].filter(id => available().some(q => q.id === id)));
        openSelected(); state.ready = true;
        el('.qm-folder').innerHTML = `<option value="">Thư viện gốc</option>${S.userFolders.map(f => `<option value="${escapeHtml(f.id)}">${escapeHtml(folderPath(f.id).map(x => x.name).join(' / '))}</option>`).join('')}`;
        el('.qm-folder').value = state.folderId || ''; el('.qm-cases').checked = state.keepCases;
        renderRecipes(); renderOptions(); refresh(true); el('.qm-search').focus();
    } catch (err) { el('.qm-tree').textContent = 'Không thể tải thư viện.'; showToast(`Lỗi tải thư viện: ${err.message}`, 'error'); }
}

// Trộn lại đề theo công thức đã lưu.
export async function rerollMix(quizId) {
    if (!await showConfirm('Toàn bộ câu của đề này sẽ được thay bằng lượt bốc mới (cùng công thức). Tiếp tục?', { title: 'Trộn lại câu mới', confirmText: 'Trộn lại' })) return;
    try {
        const mix = (await fetchQuizFull(quizId))?.data?.mix;
        if (!mix) { showToast('Không tìm thấy công thức đề trộn.', 'error'); return; }
        await ensureFullLibraryLoaded();
        const sources = (mix.sources || []).filter(s => S.userQuizSets.some(q => q.id === s.id && q.deleted !== true));
        const sets = await Promise.all(sources.map(async source => ({ id: source.id, title: source.title, questions: await getSetQuestions(source.id) })));
        const missing = (mix.sources || []).length - sources.length + sets.filter(s => !s.questions.length).length;
        if (missing) showToast(`Bỏ qua ${missing} bộ không còn tồn tại`, 'warning');
        if (!sources.length) { showToast('Không còn nguồn nào để trộn lại.', 'error'); return; }
        const alloc = Object.fromEntries(sets.map((s, i) => [s.id, Math.min(sources[i].n, s.questions.length)]));
        const seed = newSeed(), result = buildMix(sets, alloc, { seed, order: mix.order, keepCases: mix.keepCases, priorityOf: priorityFor(mix.priority) });
        if (!result.questions.length) { showToast('Không có câu hỏi để trộn lại.', 'error'); return; }
        const bytes = estimateBytes(result.questions);
        if (bytes > MAX_DOC_BYTES) { showToast(`Đề trộn quá lớn (~${Math.ceil(bytes / 1024)} KB). Hãy giảm số câu.`, 'error'); return; }
        await updateDocQ(doc(db, 'quiz_sets', quizId), { questions: result.questions, questionCount: result.questions.length, mix: { ...mix, sources: result.perSource, seed }, updatedAt: new Date(), ...questionsWritten() });
        showToast(`Đã trộn lại ${result.questions.length} câu`, 'success'); S.isLibraryFullyLoaded = false; await loadAndDisplayLibrary();
    } catch (err) { showToast(`Lỗi khi trộn lại: ${err.message}`, 'error'); }
}
