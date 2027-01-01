// room-state.js — kho trạng thái dùng chung cho phòng học (members / session / room doc).
// Mọi module con đọc `room` và đăng ký `subscribe()` thay vì tự nghe Firestore lần nữa.
//
// ⚠️ CỐ Ý (chủ dự án dặn, 2026-10-13): phòng học cho KHÁCH CHƯA ĐĂNG NHẬP vào làm chung bằng link — đọc, sửa, làm bài, chat, vẽ.
// KHÔNG thêm cổng đăng nhập cho trang phòng, KHÔNG siết luật study_rooms/** bằng request.auth (xem khối STUDY ROOMS trong
// firestore.rules). Chỉ tạo phòng / xóa phòng / liệt kê "phòng của tôi" mới cần đăng nhập.
import { db } from '../../core/firebase-init.js';
import { doc, collection, query, where, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

// ---------- Đồng hồ chung (bản 76) ----------
// Mốc dùng chung (giờ mở câu, hạn nộp, đếm ngược 3-2-1, hẹn giờ, lastSeen, bong bóng cảm xúc…) đều là Date.now() của máy GHI, còn máy đọc
// so với Date.now() của CHÍNH NÓ: máy lệch giờ vài giây là đồng hồ đếm lệch, 3-2-1 không hiện, bạn bị coi là offline. Sửa một chỗ: đo độ
// lệch với giờ máy chủ Firestore (serverTimestamp trong doc hiện diện của mình; giữ mẫu có vòng đi-về ngắn nhất) rồi cho Date.now() của
// TRANG PHÒNG trả giờ máy chủ. Hiệu hai lần gọi (khoảng thời gian) không đổi; lệch dưới 150ms thì thôi, khỏi nhảy.
const realNow = Date.now.bind(Date);
let clockOff = 0, clockRtt = Infinity, clockSent = 0, clockTag = '';
Date.now = () => realNow() + clockOff;
/** Trộn vào lệnh ghi hiện diện của mình: `{ ...clockFields() }`. Mã `sk` để chỉ nhận đúng bản ghi của lần đo này
 *  (tab khác cùng tài khoản ghi chung doc p_<uid>, hoặc snapshot còn mang `st` cũ). */
export function clockFields() {
    clockSent = realNow();
    clockTag = Math.random().toString(36).slice(2, 8);
    return { st: serverTimestamp(), sk: clockTag };
}
/** Doc hiện diện của mình về từ máy chủ, `st` đã có giá trị thật. Trả true nếu đồng hồ vừa được chỉnh. */
export function noteServerClock(stMs, tag) {
    if (!clockSent || tag !== clockTag || !(stMs > 0)) return false;
    const sent = clockSent, got = realNow();
    clockSent = 0;
    const rtt = got - sent;
    if (rtt < 0 || rtt > 5000) return false;
    const off = Math.round(stMs - (sent + got) / 2);
    // Mẫu đi-về ngắn hơn thì tin hơn; người dùng chỉnh giờ máy giữa buổi (lệch > 2s) thì nhận luôn mẫu đủ nhanh
    if (rtt >= clockRtt && !(rtt < 2000 && Math.abs(off - clockOff) > 2000)) return false;
    clockRtt = rtt;
    if (Math.abs(off - clockOff) < 150) return false;
    const delta = off - clockOff;
    clockOff = off;
    window.dispatchEvent(new CustomEvent('room:clock', { detail: delta }));      // mốc "từ lúc mở trang" đã lưu thì dời theo
    return true;
}
export const clockOffset = () => clockOff;
import { formatOf } from '../quiz/quiz-essay-core.js';

export const room = {
    roomId: null,
    user: null,
    isOwner: false,      // chủ phòng (owner trong doc study_rooms)
    roomDoc: null,
    members: [],         // [{uid, displayName, online, answers, hand, reaction, ...}] — ĐÃ gộp hiện diện (overlayPresence)
    membersRaw: [],      // doc members nguyên bản (chưa gộp hiện diện)
    presence: {},        // uid -> { online, lastSeen, cursor, ... } từ quizSession/p_<uid> (bản 70c)
    session: null,       // study_rooms/{id}/quizSession/current
    ready: false,        // đã nhận snapshot phiên đầu tiên chưa (chưa thì giữ màn chờ)
    carets: {},          // uid -> { q, k, s, e, at } | null — con trỏ đang sửa chung (bản 70b; KHÔNG qua setState, xem listenAll)
    texts: {},           // docId ('t_0'…'t_c') -> doc chữ của phiên (bản 74b, room-texts-core.js) — đã gộp vào room.session bằng mergeTexts
    mshards: {},         // docId ('m_<uid>_b0'…) -> doc đáp án/bình luận theo khối câu của một thành viên (bản 74c) — đã gộp vào room.members
    membersBase: [],     // doc members NGUYÊN BẢN (chưa gộp doc khối) — để biết chữ cũ còn nằm ở doc nào khi ghi
    curRaw: null,        // doc quizSession/current NGUYÊN BẢN (chưa gộp doc chữ / câu hỏi) — để biết chữ cũ còn nằm ở đâu khi ghi
};

const subs = new Set();
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
export function setState(patch) {
    Object.assign(room, patch);
    subs.forEach(fn => { try { fn(room); } catch (e) { console.error(e); } });
}

export const refs = {
    room: () => doc(db, 'study_rooms', room.roomId),
    members: () => collection(db, 'study_rooms', room.roomId, 'members'),
    member: (uid) => doc(db, 'study_rooms', room.roomId, 'members', uid || room.user.uid),
    messages: () => collection(db, 'study_rooms', room.roomId, 'messages'),
    session: () => doc(db, 'study_rooms', room.roomId, 'quizSession', 'current'),
    // Bản 70 (tối ưu Firebase): bộ câu hỏi tách khỏi doc phiên — { qid, list } ghi MỘT lần lúc mở phiên (và khi nối thêm câu).
    questions: () => doc(db, 'study_rooms', room.roomId, 'quizSession', 'questions'),
    // Bản 70b: con trỏ sửa chung từng nằm trong members/{uid}.caret — ghi tới ~1,4 lần/giây mà mỗi lần ship CẢ doc thành viên
    // (đáp án, lập luận, đánh dấu… hàng chục KB) tới mọi máy và bắt cả phòng dựng lại. Nay mỗi người một doc nhỏ quizSession/c_<uid>
    // ({ kind:'caret', uid, caret, at }) — dùng lại đường quizSession đã có luật mở nên KHÔNG phải sửa firestore.rules.
    presence: (u) => doc(db, 'study_rooms', room.roomId, 'quizSession', 'p_' + (u || room.user.uid)),
    caret: () => doc(db, 'study_rooms', room.roomId, 'quizSession', 'c_' + room.user.uid),
    // Bản 74b: chữ chung (ghi chú, bản sửa đề, mở rộng…) tách khỏi doc phiên — id 't_0'…'t_5' theo khối 10 câu, 't_c' cho ca lâm sàng
    // Bản 74c: đáp án · bình luận · đánh dấu… (khóa theo câu) của MỘT thành viên, theo khối 10 câu: 'm_<uid>_b<k>'
    mshard: (uid, id) => doc(db, 'study_rooms', room.roomId, 'quizSession', 'm_' + uid + '_' + id),
    text: (id) => doc(db, 'study_rooms', room.roomId, 'quizSession', id === 'tc' ? 't_c' : 't_' + id.slice(1)),
    // MỘT truy vấn ĐẲNG THỨC cho cả hiện diện + con trỏ (cả hai loại doc đều có live:true). Đã đo trên SDK thật: hai truy vấn riêng cùng nằm trên
    // collection quizSession làm MỖI lần ghi tốn thêm ~1,4 KB; còn `kind in [...]` thì SDK tách thành 2 mục tiêu nghe và doc đến 2 lần (~2 KB/lần ghi).
    // Một truy vấn `live == true` chỉ ~1 KB/lần ghi.
    live: () => query(collection(db, 'study_rooms', room.roomId, 'quizSession'), where('live', '==', true)),
};
// Doc phiên 'current' từng chứa cả bộ câu hỏi (vài trăm KB) nên MỌI lần ghi nhỏ (gõ ghi chú, chốt, nhịp "đang gõ") đều gửi lại
// cả cục đó tới từng máy. Tách ra thì mỗi lần ghi chỉ còn vài KB. Phía ĐỌC luôn hiểu cả hai dạng (phiên cũ còn nhúng sẵn
// questions vẫn chạy); công tắc này chỉ điều khiển phía GHI — đặt false để quay về cách cũ, không cần dọn dữ liệu.
export const SPLIT_QUESTIONS = true;

// Bản 74b: CHỮ chung (notes · optNotes · edits · issues · extra · parts · caseEdits…) tách khỏi doc phiên sang doc quizSession/t_*. Chỉ GHI vào doc
// chữ khi mọi người đang online đều đã báo `cap` ≥ 1 trong hiện diện (máy bản cũ không biết đọc doc chữ); phía ĐỌC luôn gộp cả hai nơi.
// Đặt false = quay về ghi thẳng vào doc phiên như cũ — không cần dọn dữ liệu.
export const SPLIT_TEXTS = true;

// Bản 74c: doc THÀNH VIÊN chứa đáp án + bình luận + đánh dấu… của cả đề (9–21 KB) mà mỗi lần chọn đáp án đều gửi NGUYÊN doc tới mọi máy.
// Các bản đồ khóa theo câu giờ nằm ở quizSession/m_<uid>_b<khối>; room.members vẫn đủ trường nhờ mergeMember(). Điều kiện ghi/lùi máy cũ
// giống SPLIT_TEXTS (cap ≥ 2). false = ghi thẳng vào doc thành viên như cũ.
export const SPLIT_MEMBERS = true;

// Bản 70c: HIỆN DIỆN (online / lastSeen / cursor) tách khỏi doc thành viên. Doc thành viên chứa đáp án + lý do + nhận xét (đo trên SDK thật:
// 1,5 – 21 KB JSON, ~5 – 34 KB trên đường truyền) mà nhịp tim và mỗi lần đổi câu đều ship NGUYÊN doc tới mọi máy — phòng 14 người chỉ riêng
// nhịp tim đã 57 – 361 MB/giờ tải xuống. Nay mỗi người một doc ~100 byte quizSession/p_<uid> ({ kind:'presence', uid, online, lastSeen, cursor,
// displayName, emoji, photoURL }); room.members vẫn đủ trường như cũ nhờ overlayPresence() nên module khác không đổi. Phía ĐỌC lùi về trường
// trong doc thành viên khi thiếu doc hiện diện (máy bản cũ). SPLIT_PRESENCE chỉ điều khiển phía GHI: false = ghi vào doc thành viên như cũ.
export const SPLIT_PRESENCE = true;
export function writePresence(patch, forUid) {
    const u = forUid || room.user?.uid;
    if (!u || !room.roomId) return Promise.resolve();
    const p = SPLIT_PRESENCE
        ? setDoc(doc(db, 'study_rooms', room.roomId, 'quizSession', 'p_' + u), { kind: 'presence', live: true, uid: u, ...patch }, { merge: true })
        : updateDoc(doc(db, 'study_rooms', room.roomId, 'members', u), patch);
    return p.catch(() => {});
}
/** Gộp online / lastSeen / cursor từ doc hiện diện vào bản sao doc thành viên (doc thiếu thì giữ trường cũ trong doc thành viên). */
export function overlayPresence(members, pres = room.presence) {
    return members.map((m) => {
        const p = pres?.[m.uid];
        if (!p) return m;
        const o = { ...m };
        if (p.online !== undefined) o.online = p.online;
        if (p.lastSeen !== undefined) o.lastSeen = p.lastSeen;
        if (p.cursor !== undefined) o.cursor = p.cursor;
        if (p.cap !== undefined) o.cap = p.cap;
        return o;
    });
}

// --- Vai trò ---
export const uid = () => room.user?.uid || null;
// Chủ trì hiện tại: trong phiên = session.hostId; ở sảnh (chưa có phiên) = roomDoc.hostId — chủ phòng trao
// quyền trước khi mở đề được, và người được trao vẫn là chủ trì ở sảnh sau khi phiên kết thúc.
export const hostIdNow = () => (room.session?.questions?.length ? room.session.hostId : room.roomDoc?.hostId) || null;
export const isHost = () => !!uid() && hostIdNow() === uid();
export const isCohost = () => !!(room.session?.cohosts || []).includes(uid());
// "Chủ trì": người điều khiển phiên. Chủ phòng luôn có quyền để không bị kẹt khi host thoát.
export const canControl = () => isHost() || isCohost() || room.isOwner;

// --- Phiên đánh đề ---
export const hasSession = () => !!(room.session?.questions?.length);
export const myMember = () => room.members.find(m => m.uid === uid()) || null;
export const memberOf = (id) => room.members.find(m => m.uid === id) || null;

// Bộ đề trong dự án có 2 quy ước field (footgun toàn dự án):
// answers/correctAnswerIndex (0-based) hoặc options/answer (1-based, file Excel).
export const optsOf = (q) => Array.isArray(q?.answers) ? q.answers : (Array.isArray(q?.options) ? q.options : []);
export const refIdxOf = (q) => {
    if (typeof q?.correctAnswerIndex === 'number') return q.correctAnswerIndex;
    if (typeof q?.answer === 'number') return q.answer - 1;
    return null;
};
// ĐÁP ÁN TRONG FILE CHỈ LÀ THAM KHẢO: không bao giờ tự hiện.
// Một câu chỉ được "công bố" khi chủ trì CHỐT (session.chosen.q<i>) — lúc đó mới
// chấm điểm, mới hiện giải thích và mới đối chiếu với đáp án tham khảo.
export const qKey = (i) => 'q' + i;
export const chosenOf = (i) => {
    const c = room.session?.chosen?.[qKey(i)];
    return typeof c === 'number' ? c : null;
};
export const isAnnounced = (i) => chosenOf(i) !== null;
// Tự luận NHIỀU Ô (answerFormat list / fields / table — cùng quy ước trang làm đề): bài làm chung lưu theo
// ô session.parts.q<i>.p<k>. noteOf trả bản GỘP (HTML) nên sổ tay, biên bản, Lưu đề, barem đọc như cũ.
export const isMultiSlot = (q) => formatOf(q).parts > 1;
export const partsOf = (i) => room.session?.parts?.[qKey(i)] || null;
const escLabel = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const filled = (s) => !!String(s || '').replace(/<[^>]*>|&nbsp;/g, '').trim() || /<img/i.test(String(s || ''));
export function partsHtml(q, parts) {
    const f = formatOf(q);
    const v = (k) => String(parts?.['p' + k] || '').trim();
    const u = (k) => (f.slots?.[k]?.unit ? ' ' + escLabel(f.slots[k].unit) : '');
    if (f.kind === 'list') return Array.from({ length: f.count }, (_, k) => (filled(v(k))
        ? `<div><b>${k + 1}.${f.labels[k] ? ' ' + escLabel(f.labels[k]) + ':' : ''}</b> ${v(k)}${u(k)}</div>` : '')).join('');
    if (f.kind === 'fields') return f.labels.map((l, k) => (filled(v(k)) ? `<div>${l ? `<b>${escLabel(l)}:</b> ` : ''}${v(k)}${u(k)}</div>` : '')).join('');
    if (f.kind === 'table') {
        const cols = f.columns.length;
        const rows = Array.from({ length: f.rows }, (_, r) => {
            const cells = f.columns.map((_, c) => v(r * cols + c));
            if (!cells.some(filled)) return '';
            return `<tr>${f.rowLabels.length ? `<td><b>${escLabel(f.rowLabels[r] || '')}</b></td>` : ''}${cells.map(x => `<td>${x || '—'}</td>`).join('')}</tr>`;
        }).join('');
        return rows ? `<table><thead><tr>${f.rowLabels.length ? '<th></th>' : ''}${f.columns.map(c => `<th>${escLabel(c)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>` : '';
    }
    return v(0);
}
export const noteOf = (i) => {
    const p = partsOf(i);
    return p ? partsHtml(questionAt(i), p) : (room.session?.notes?.[qKey(i)] || '');
};
// Giải thích riêng cho từng phương án (như trang quiz.html): notes riêng theo câu + phương án
export const optNoteOf = (i, k) => room.session?.optNotes?.[qKey(i)]?.['o' + k] || '';
export const correctIdxOf = (q, i) => {
    const c = chosenOf(i);
    if (c !== null) return c;
    if (typeof q?.selected === 'number') return q.selected;   // phiên cũ trước bản nâng cấp
    return null;                                              // KHÔNG lấy đáp án file
};

// --- Chế độ phòng ---
// 'coop' (mặc định): mỗi người tự làm theo tốc độ của mình, chủ trì chỉ đặt câu đang bàn
//                    và chốt đáp án cuối — hợp với kiểu ngồi cạnh nhau, mỗi người một máy.
// 'lead'           : chủ trì cầm trịch (khóa nộp, hẹn giờ, cả phòng bám theo câu của chủ trì).
export const modeOf = () => room.session?.mode || 'coop';
export const isCoop = () => modeOf() === 'coop';
// Ai cũng tự di chuyển được, trừ chế độ cầm trịch mà chủ trì không cho xem tự do
export const canRoam = () => isCoop() || !!room.session?.freeRoam || canControl();

export const currentIndex = () => room.session?.currentQuestionIndex || 0;
export const answerOf = (member, i) => member?.answers?.[qKey(i)] || null;
export const flagOf = (member, i) => !!member?.flags?.[qKey(i)];
export const markOf = (member, i) => member?.marks?.[qKey(i)] || null;
export const readyOf = (member, i) => !!member?.ready?.[qKey(i)];
// Lý do chọn (mỗi người tự ghi) và "bảo lưu ý kiến" khi không đồng tình với đáp án nhóm chốt
export const whyOf = (member, i) => answerOf(member, i)?.why || '';
export const dissentOf = (member, i) => !!member?.dissent?.[qKey(i)];
export const unclearOf = (member, i) => !!member?.unclear?.[qKey(i)];

// --- Hai nấc công bố ---
// 1) "Hiện đáp án": chủ trì cho cả phòng xem đáp án THAM KHẢO trong file (chưa tính điểm).
// 2) "Chốt đáp án": cả phòng thống nhất -> mới chấm điểm.
export const isShown = (i) => !!room.session?.shown?.[qKey(i)] || isAnnounced(i);

// --- Nội dung câu hỏi có thể được CẢ NHÓM sửa ngay trong phòng ---
// Bản sửa nằm ở session.edits.q<i> = { question, options:[…] }, không đụng mảng questions gốc.
export const editOf = (i) => room.session?.edits?.[qKey(i)] || null;
// "Mở rộng" / "Ghi nhớ" nhóm tự viết hoặc sửa từ bản file: session.extra.q<i> = { expanded, note }
// (chuỗi rỗng = nhóm đã xoá). Để riêng với edits -> không bật chip "nhóm đã sửa đề", và "Trả câu về
// bản gốc" chỉ trả CÂU HỎI + phương án, không xoá ghi chú nhóm đã viết.
export const extraOf = (i) => room.session?.extra?.[qKey(i)] || null;
export const extraByOf = (i, f) => room.session?.extraBy?.[qKey(i)]?.[f] || null;
// Ca lâm sàng dùng CHUNG cho mọi câu trong chùm -> bản sửa lưu theo CA, không theo câu:
// session.caseEdits.<khóa ca> = { text, title }, caseBy.<khóa ca> = { name, at }.
// Khóa tính từ câu GỐC (caseId, thiếu thì chữ ca gốc) rồi băm cho an toàn làm field path
// Firestore (caseId có thể chứa dấu chấm / ký tự lạ).
const caseKeyMemo = new WeakMap();   // dải câu gọi 3 lần/viên mỗi lần vẽ — đừng băm lại chữ ca dài
export function caseKeyOf(q) {
    if (!q || typeof q !== 'object') return '';
    if (caseKeyMemo.has(q)) return caseKeyMemo.get(q);
    const raw = String(q.caseId || q.caseText || q.case || '').trim();
    let key = '';
    if (raw) {
        let h = 2166136261;
        for (let k = 0; k < raw.length; k++) h = Math.imul(h ^ raw.charCodeAt(k), 16777619);
        key = 'c' + (h >>> 0).toString(36);
    }
    caseKeyMemo.set(q, key);
    return key;
}
export const caseKeyAt = (i) => caseKeyOf(room.session?.questions?.[i]);
export const caseEditAt = (i) => { const k = caseKeyAt(i); return (k && room.session?.caseEdits?.[k]) || null; };
export const caseByAt = (i) => { const k = caseKeyAt(i); return (k && room.session?.caseBy?.[k]) || null; };
// Câu trong FILE. Chủ trì bấm "Xoá lời giải máy" (session.fileExpOff) -> coi như file không có lời giải; tự luận giữ đáp án mẫu.
const bareMemo = new WeakMap();
export function fileQuestionAt(i) {
    const q = room.session?.questions?.[i] || null;
    if (!q || !room.session.fileExpOff) return q;
    if (!bareMemo.has(q)) {
        const { explanation, explain, optionExplanations, expanded, note, reasoning, ...rest } = q;
        if (isEssay(q) && !q.modelAnswer && explanation) rest.explanation = explanation;     // giải thích đang đóng vai đáp án mẫu
        bareMemo.set(q, rest);
    }
    return bareMemo.get(q);
}
export function questionAt(i) {
    const base = fileQuestionAt(i);
    if (!base) return null;
    const e = editOf(i);
    const x = extraOf(i);
    const c = caseEditAt(i);
    if (!e && !x && !c) return base;
    const merged = { ...base };
    if (c) {
        if (typeof c.text === 'string' && c.text.trim()) merged.caseText = c.text;
        if (typeof c.title === 'string') merged.caseTitle = c.title;
    }
    if (x) {
        ['expanded', 'note'].forEach(f => { if (typeof x[f] === 'string') merged[f] = x[f]; });
        // Đáp án đã lộ thì nhóm sửa THẲNG lời giải của máy: exp = cả câu, oexp<k> = từng phương án ('' = đã xoá), reason false = bỏ hướng tư duy
        if (typeof x.exp === 'string') { merged.explanation = x.exp; merged.explain = ''; }
        const own = Object.keys(x).filter(f => /^oexp\d+$/.test(f) && typeof x[f] === 'string');
        if (own.length) {
            merged.optionExplanations = optsOf(base).map((_, k) => base.optionExplanations?.[k] || '');
            own.forEach(f => { merged.optionExplanations[+f.slice(4)] = x[f]; });
        }
        if (x.reason === false) merged.reasoning = null;
    }
    if (!e) return merged;
    if (typeof e.question === 'string' && e.question.trim()) merged.question = e.question;
    if ('answerFormat' in e) merged.answerFormat = e.answerFormat;      // nhóm đặt lại các ô trả lời (room-answer)
    if (Array.isArray(e.keyPoints)) merged.keyPoints = e.keyPoints;     // barem dời `field` theo ô mới (remapFields)
    if (Array.isArray(e.options) && e.options.length) {
        if (Array.isArray(base.answers)) merged.answers = e.options; else merged.options = e.options;
    }
    return merged;
}
export const issueOf = (i) => room.session?.issues?.[qKey(i)] || '';
// Ai cũng được sửa giải thích / nội dung câu — chủ trì gõ không kịp thì người khác đỡ.
export const canEditContent = () => hasSession();
// Ai đang gõ giải thích câu này (nhịp 4s, quá 9s coi như thôi)
export const editorOf = (i) => {
    const e = room.session?.editing?.[qKey(i)];
    return (e && e.uid !== uid() && Date.now() - (e.at || 0) < 9000) ? e : null;
};
export const noteAuthorOf = (i) => room.session?.notesBy?.[qKey(i)] || null;
// Đồng hồ "bàn luận" của cả nhóm (khác đồng hồ làm bài) + kết quả vòng bầu trước
export const talkUntil = () => room.session?.talkUntil || 0;
export const prevVoteOf = (i) => room.session?.prevVote?.[qKey(i)] || null;
// --- Bộ tiện ích "chơi mà học" (room-game.js) ---
// Đội: chỉ bật khi chủ trì chia đội; mỗi thành viên giữ chữ 'A' | 'B' ở members/{uid}.team
export const teamOn = () => !!room.session?.teamOn;
export const teamOf = (member) => (teamOn() ? (member?.team || null) : null);
// Chuông giành lượt: ai bấm trước được ghi vào session.buzz.q<i>
export const buzzOn = () => !!room.session?.buzzOn;
export const buzzOf = (i) => room.session?.buzz?.[qKey(i)] || null;
// Cược tự tin: x1 (an toàn) / x2 / x3 — nhân điểm khi trúng, trừ khi trật
export const betOf = (member, i) => Math.min(3, Math.max(1, Number(answerOf(member, i)?.bet) || 1));
// Phiếu kín: giấu lựa chọn của cả phòng cho tới khi chủ trì "lật bài"
export const isBlind = (i) => !!room.session?.blind?.[qKey(i)] && !isAnnounced(i);
// Ý kiến gắn phương án của người khác (nhận xét, lý do loại trừ) chỉ hiện khi phiếu đã mở — kẻo lộ ai chọn gì
export const talkOpen = (i) => isAnnounced(i) || isShown(i) || (!!room.session?.liveStats && !isBlind(i));
// Bánh xe chọn người giảng
export const spotlightOf = (i) => room.session?.spotlight?.[qKey(i)] || null;
// Cảm ơn người giảng: session.thanks.q<i>.<uid người cảm ơn> = true
export const thanksOf = (i) => Object.keys(room.session?.thanks?.[qKey(i)] || {});
export const explainerOf = (i) => room.session?.explainer?.[qKey(i)] || null;

// --- Câu tự luận: câu KHÔNG có phương án ---
// Cả nhóm viết MỘT bài làm chung ngay ô "giải thích chung" (notes.q<i>) — thường một người gõ,
// mọi người xem cùng lúc và nhận xét bên dưới. Bài giải gợi ý của file: q.modelAnswer.
export const isEssay = (q) => !!q && optsOf(q).length === 0;
const hasText = (v) => !!String(v || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() || /<img/i.test(String(v || ''));
// "Đã làm câu này": trắc nghiệm = đã chọn; tự luận = nhóm đã có bài làm chung.
// Cũng lọc giá trị null do "Bầu lại" để lại (trước đây Object.keys đếm cả chúng).
export const doneOf = (member, i) => {
    if (isEssay(room.session?.questions?.[i])) return hasText(noteOf(i));
    return typeof answerOf(member, i)?.i === 'number';
};
// Nhớ theo (đối tượng answers, phiên): đường đua / bảng thành viên / điểm gọi hàm này nhiều lần cho cùng một người trong MỘT lần vẽ
// (đường đua còn gọi trong cả hàm so sánh của sort -> n log n lần). Hết hiệu lực khi snapshot mới trả về đối tượng answers mới.
const doneMemo = new WeakMap();
export const doneCount = (member) => {
    const key = member?.answers || member;
    if (!key) return 0;
    const hit = doneMemo.get(key);
    if (hit && hit.sess === room.session) return hit.n;
    // Đếm theo DANH SÁCH CÂU (không theo khoá answers): câu tự luận nhóm đã viết bài chung cũng là đã làm, kể cả với người chưa chọn câu nào
    const total = room.session?.questions?.length || 0;
    let n = 0;
    for (let k = 0; k < total; k++) if (doneOf(member, k)) n++;
    doneMemo.set(key, { sess: room.session, n });
    return n;
};

// --- Kết luận của nhóm: KHÔNG ép về một đáp án ---
// chosen.q<i> = đáp án chính; alsoOk.q<i> = [k…] những đáp án nhóm CŨNG chấp nhận (đều chấm đúng).
export const alsoOkOf = (i) => {
    const a = room.session?.alsoOk?.[qKey(i)];
    return Array.isArray(a) ? a.filter(n => typeof n === 'number') : [];
};
export const acceptedOf = (i) => {
    const c = chosenOf(i);
    return c === null ? [] : [c, ...alsoOkOf(i).filter(k => k !== c)];
};
export const isAccepted = (i, k) => typeof k === 'number' && acceptedOf(i).includes(k);
// "Chưa thống nhất — ghi nhận các quan điểm": không chấm điểm, mọi phe được lưu vào biên bản.
export const isSplit = (i) => !!room.session?.split?.[qKey(i)] && !isAnnounced(i);
export const acceptedText = (i) => acceptedOf(i).map(k => String.fromCharCode(65 + k)).join(' + ');

// --- Bàn tròn: lập luận có lập trường ---
// members/{uid}.args.q<i>.<aid> = { t, o: số phương án | null, s: 'pro'|'con'|'ask'|'src', at }
// Đồng tình: members/{uid}.agree.<aid> = true. Lưu ở doc của TỪNG NGƯỜI -> không tranh ghi,
// ai cũng sửa/xoá được lập luận của mình, và members đã được nghe sẵn (không thêm listener).
export function argsOf(i) {
    const out = [];
    room.members.forEach(m => Object.entries(m.args?.[qKey(i)] || {}).forEach(([id, a]) => {
        if (a && (String(a.t || '').trim() || a.im?.length)) out.push({ id, ...a, uid: m.uid, member: m });   // im = ảnh đính kèm
    }));
    return out;
}
export const agreeCount = (aid) => room.members.filter(m => m.agree?.[aid]).length;

// Khóa dữ liệu học tập cá nhân: dùng chung với trang làm bài nếu đề lấy từ thư viện
export const studyQuizId = () => room.session?.sourceQuizId || `room_${room.roomId}`;
