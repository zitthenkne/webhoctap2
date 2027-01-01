// room-thinking.js — thẻ "Hướng tư duy" trong sổ tay của phòng: CÙNG trường `reasoning` của bộ đề như trang làm bài.
// Ở đây chỉ còn vỏ thẻ. Khoanh dữ kiện trong đề, gợi ý mũi tên, dây nối, soi liên kết, mở từng bước (phím G): dùng chung
// ../quiz/page/quiz-reasoning.js, vẽ qua room-deco.js. Thẻ chỉ mở khi đáp án đã lộ. Công tắc nhớ chung với trang làm bài.
import { readReasoning, reasoningBodyHtml, reasoningLines, STEPPER, reasonPrefs, LS, lsGet } from '../quiz/quiz-reasoning-core.js';
import { isBare, escapeHtml as esc } from './room-ui.js';
import { decorate } from './room-deco.js';

export const hasThinking = (q) => !!readReasoning(q);

/** Khối sổ tay (chỉ gọi khi đáp án đã lộ). */
export function thinkingBoxHtml(q, fresh = false) {
    const rs = readReasoning(q);
    if (!rs) return '';
    const step = reasonPrefs.step() && rs.steps.length > 0;
    const count = [rs.cues.length && `${rs.cues.length} dữ kiện`, rs.steps.length && `${rs.steps.length} bước`].filter(Boolean).join(' · ');
    const tg = (key, on, label, tip) => `<button type="button" class="rm-qr-tg${on ? ' on' : ''}" data-qr-pref="${key}" aria-pressed="${on}" title="${tip}">${label}</button>`;
    // Cực hạn: gập sẵn, chạm tên thẻ mới mở (và lúc đó mới khoanh đề) — nhớ chung khóa gập với trang làm bài
    const bare = isBare(), open = !bare || lsGet(LS.fold) === '0';
    return `<div class="rm-xbox is-reason ${fresh ? 'is-fresh' : ''}${open ? ' is-open' : ''}" id="reason-area" data-nb-sec="reason"${step ? ' data-step-mode="1"' : ''}>
        <div class="rm-hub-boxhead">
            ${bare ? `<button type="button" class="rm-xlabel" data-qr-open aria-expanded="${open}">Hướng tư duy<i class="fas fa-chevron-down"></i></button>` : '<span class="rm-xlabel"><span class="rm-xic">🧠</span>Hướng tư duy</span>'}
            ${count ? `<span class="rm-hint">${count}</span>` : ''}
            <span class="flex-1"></span>
            ${tg('marks', reasonPrefs.marks(), 'Khoanh đề', 'Khoanh dữ kiện ngay trong đề, kèm gợi ý mũi tên')}
            ${rs.steps.length ? tg('step', step, 'Từng bước', 'Tự đoán rồi mở từng bước (phím G)') : ''}
            <button type="button" class="rm-xdel" data-exp-del="reason" title="Xoá phần này" aria-label="Xoá phần này"><i class="fas fa-trash-can"></i></button>
        </div>
        <div class="qr">${reasoningBodyHtml(q, true, step ? STEPPER : '')}</div>
    </div>`;
}

/** Bản HTML gọn (đoạn + danh sách) cho chép sổ tay / lưu vào ghi chú của tôi. */
export function thinkingPlainHtml(q) {
    const r = reasoningLines(q);
    if (!r) return '';
    const b = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    return (r.cues.length ? `<p><b>Dữ kiện trong đề:</b></p><ul>${r.cues.map(c => `<li>${b(c)}</li>`).join('')}</ul>` : '')
        + (r.steps.length ? `<p><b>Chuỗi suy luận:</b></p><ul>${r.steps.map(s => `<li>${b(s)}</li>`).join('')}</ul>` : '')
        + (r.goal ? `<p><b>Chốt:</b> ${b(r.goal)}</p>` : '');
}

/** Đề vừa vẽ lại / đáp án vừa lộ: khoanh dữ kiện + vẽ mũi tên cho câu đang xem. */
export const paintThinking = (q, revealed) => decorate(q, revealed);
