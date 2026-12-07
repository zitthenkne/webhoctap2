export const MAX_DOC_BYTES = 950000;

/** Tạo bộ sinh số giả ngẫu nhiên từ seed. */
export function makeRng(seed) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Tạo seed 32-bit mới. */
export function newSeed() { return (Math.random() * 2 ** 32) >>> 0; }

/** Trả bản sao đã xáo trộn. */
export function shuffle(arr, rng) {
    const result = [...arr];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

/** Phân bổ số câu cho các nguồn. */
export function allocate(sources, total, mode, custom = {}) {
    const result = Object.fromEntries(sources.map(({ id }) => [id, 0]));
    if (mode === 'custom') {
        for (const { id, count } of sources) result[id] = Math.min(count, Math.max(0, Math.floor(custom[id] || 0)));
        return result;
    }
    if (total <= 0 || !sources.length) return result;
    const sum = sources.reduce((s, x) => s + x.count, 0);
    const target = Math.min(total, sum);
    if (!target) return result;
    if (mode === 'proportional') {
        const shares = sources.map((x, i) => {
            const exact = target * x.count / sum;
            result[x.id] = Math.floor(exact);
            return { ...x, i, remainder: exact - result[x.id] };
        });
        let remaining = target - sources.reduce((s, x) => s + result[x.id], 0);
        shares.sort ( (a, b) => b.remainder - a.remainder || a.i - b.i );
        for (const x of shares) if (remaining > 0 && result[x.id] < x.count) { result[x.id]++; remaining--; }
    } else if (mode === 'equal') {
        let remaining = target;
        let active = sources.filter(x => x.count > 0);
        while (remaining && active.length) {
            const share = Math.floor(remaining / active.length);
            if (!share) {
                for (const x of active.slice(0, remaining)) result[x.id]++;
                break;
            }
            for (const x of active) {
                const add = Math.min(share, x.count - result[x.id]);
                result[x.id] += add;
                remaining -= add;
            }
            active = active.filter(x => result[x.id] < x.count);
        }
    }
    return result;
}

/** Gom các câu liền nhau cùng ca thành khối. */
export function blocksOf(questions, keepCases = true) {
    const blocks = [];
    let previous = '';
    for (const q of questions) {
        const id = keepCases && q.caseId != null ? String(q.caseId).trim() : '';
        if (id && id === previous) blocks[blocks.length - 1].push(q);
        else blocks.push([q]);
        previous = id;
    }
    return blocks;
}

/** Bốc câu theo khối và mức ưu tiên. */
function pickBlocks(questions, n, { rng = Math.random, keepCases = true, priority = null } = {}) {
    if (n <= 0) return [];
    const blocks = shuffle(blocksOf(questions, keepCases), rng);
    if (priority) blocks.sort((a, b) => Math.max(...b.map(priority)) - Math.max(...a.map(priority)));
    const picked = [];
    let count = 0;
    for (const block of blocks) {
        if (block.length <= n - count) { picked.push(block); count += block.length; }
        if (count >= n) break;
    }
    return picked;
}

/** Bốc câu theo khối và mức ưu tiên. */
export function pickFromSet(questions, n, options = {}) {
    return pickBlocks(questions, n, options).flat();
}

/** Tạo đề trộn và thống kê số câu thực bốc. */
export function buildMix(sets, alloc, { seed, order = 'shuffle', keepCases = true, priorityOf = null } = {}) {
    const rng = makeRng(seed);
    const allBlocks = [];
    const perSource = [];
    for (const set of sets) {
        const picked = pickBlocks(set.questions, alloc[set.id] || 0, { rng, keepCases, priority: priorityOf ? priorityOf(set.id) : null });
        perSource.push({ id: set.id, title: set.title, n: picked.reduce((sum, block) => sum + block.length, 0) });
        for (const block of picked) {
            allBlocks.push(block.map(q => {
                const copy = Object.fromEntries(Object.entries(q).filter(([key]) => !key.startsWith('__')));
                if (q.caseId != null && String(q.caseId).trim()) copy.caseId = `${set.id}:${q.caseId}`;
                else delete copy.caseId;
                copy.mixFrom = { id: set.id, title: set.title };
                return copy;
            }));
        }
    }
    return { questions: (order === 'shuffle' ? shuffle(allBlocks, rng) : allBlocks).flat(), perSource };
}

/** Tạo tiêu đề tự động cho đề trộn. */
export function autoMixTitle(titles, n, { folderName = '', date = new Date() } = {}) {
    const day = `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`;
    let title;
    folderName = folderName.trim();
    if (folderName) title = `Đề trộn · ${folderName} · ${n} câu · ${day}`;
    else if (titles.length > 0 && titles.length <= 2) title = `Đề trộn · ${titles.map(t => t.length > 24 ? t.slice(0, 24) + '…' : t).join(' + ')} · ${n} câu`;
    else title = `Đề trộn · ${titles.length} bộ · ${n} câu · ${day}`;
    return title.slice(0, 120);
}

/** Ước tính số byte JSON UTF-8. */
export function estimateBytes(value) { return new TextEncoder().encode(JSON.stringify(value)).length; }

/** Tạo hàm ưu tiên câu theo dữ liệu ôn tập. */
export function srsPriority(map, mode) {
    if (mode === 'random') return null;
    return q => {
        const entry = map != null && Object.hasOwn(map, q.question) ? map[q.question] : null;
        if (mode === 'new') return entry ? 0 : 1;
        return entry ? (entry.lapses || 0) * 10 + (entry.n === 0 ? 5 : 0) + 1 : 0;
    };
}

export function mixTip({ picked = 0, total = 0, max = 0, mode = 'proportional', priority = 'random', zeroSources = 0, loading = false } = {}) {
    if (loading) return { icon: 'fa-paw', text: 'Đang gom câu… đợi mình xíu nha 🐾' };
    if (picked === 0) return { icon: 'fa-hand-pointer', text: 'Meo~ Tick vài bộ đề ở bước 1 nha, mình trộn liền cho!' };
    if (picked === 1) return { icon: 'fa-seedling', text: 'Mới 1 bộ thôi á? Thêm bộ nữa cho đề phong phú nè 🌈' };
    if (mode === 'custom' && zeroSources > 0) return { icon: 'fa-broom', text: `Có ${zeroSources} bộ đang 0 câu, bỏ ra cho gọn nha` };
    if (priority === 'weak') return { icon: 'fa-heart-crack', text: 'Câu hay sai sẽ lên trước — gỡ điểm yếu nào 💪' };
    if (priority === 'new') return { icon: 'fa-seedling', text: 'Câu chưa học lên trước — học thêm kiến thức mới nè 🌱' };
    if (total >= 100) return { icon: 'fa-mug-hot', text: `Đề ${total} câu ≈ ${total} phút — nhớ uống nước nha 💧` };
    return { icon: 'fa-wand-magic-sparkles', text: `Ngon lành! ${total} câu từ ${picked} bộ — sẵn sàng thi thử ✨` };
}

export const MIX_PRESETS = [
    { key: 'quick', icon: 'fa-bolt', label: 'Ôn nhanh 20', total: 20, mode: 'proportional', priority: 'random' },
    { key: 'exam', icon: 'fa-file-pen', label: 'Thi thử 40', total: 40, mode: 'proportional', priority: 'random', order: 'shuffle' },
    { key: 'weak', icon: 'fa-heart-crack', label: 'Chữa câu sai', total: 30, mode: 'proportional', priority: 'weak' },
    { key: 'new', icon: 'fa-seedling', label: 'Học câu mới', total: 30, mode: 'proportional', priority: 'new' },
    { key: 'all', icon: 'fa-trophy', label: 'Tổng ôn', total: 'all', mode: 'proportional', priority: 'random' },
];

export function previewText(q, max = 140) {
    let text = String(q?.question ?? '');
    text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
    text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
    text = text.replace(/<[^>]*>/g, '');
    text = text.replace(/\*\*|__|`|[#>]/g, '');
    text = text.replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max)}…` : text;
}
