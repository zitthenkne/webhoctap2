/**
 * features/video-hoc/lo-trinh.js
 * Thứ tự học của Lướt Video: Năm -> Môn · Trại (khoa) -> Bài -> Phần (chương) -> Tập, xếp theo mạch "hiểu bệnh, nhận ra, xét nghiệm, chữa, ca tổng".
 * Muốn đổi thứ tự thì sửa ở đây, Firestore giữ nguyên. Tập chưa xếp chương tự nằm cuối bài của nó.
 */
const so = (ma, ds) => ds.map((n) => (typeof n === 'number' ? `${ma}-tap${String(n).padStart(2, '0')}` : n));
const bai = (id, ten, ma, chuong) => ({ id, ten, chuong: chuong.map(([tenChuong, ds]) => ({ ten: tenChuong, tap: so(ma, ds) })) });

/** Môn của từng năm, hiện ở tab Theo bài kể cả khi chưa có phim. Môn ngoài danh sách tự hiện khi có phim. */
export const KHUNG = { Y1: [], Y2: [], Y3: [], Y4: ['Nội', 'Nhi', 'Sản', 'Lẻ'], Y5: [], Y6: [] };

// Đổi tên năm, khoa, chương thì ai đang theo dõi mục đó phải bấm theo dõi lại (theo dõi lưu bằng tên)
export const LO_TRINH = [
    { nam: 'Y4', khoa: 'Nhi · Cơ bản', bai: [
        bai('tiem-chung', 'Tiêm chủng', 'tiemchung', [
            ['Miễn dịch, trí nhớ, vắc xin', [1, 2, 3]],
            ['Lịch tiêm', [4, 5, 6]],
            ['Trước và sau mũi tiêm', [7, 8, 9]],
            ['Bé đặc biệt', [10]],
        ]),
        bai('phat-trien', 'Phát triển, tăng trưởng', 'phattrien', [
            ['Lớn lên bao nhiêu', [1, 2, 3]],
            ['Biết làm gì, lúc nào', [4, 5]],
            ['Sàng lọc và giải ca', [6]],
        ]),
    ] },
    { nam: 'Y4', khoa: 'Nhi · Hô hấp', bai: [
        bai('tiep-can-ho', 'Ho, viêm hô hấp trên, viêm phổi', 'ho', [
            ['Nghe tiếng ho', [1]],
            ['Mũi, xoang, họng', [2, 3, 4]],
            ['Bé thở rít', [5, 6, 7, 8]],
            ['Viêm phổi', [9, 10, 11, 12]],
            ['Ca khó và ca trực', [13, 14]],
        ]),
        bai('tiep-can-kho-khe', 'Khò khè, viêm tiểu phế quản, hen', 'khokhe', [
            ['Khò khè thật hay giả', [1, 2]],
            ['Viêm tiểu phế quản', [3, 4, 5, 6, 7]],
            ['Đừng quên dị vật', [8]],
            ['Hen', [9, 10, 11, 12, 13]],
            ['Tách bốn bệnh', [14]],
        ]),
    ] },
    { nam: 'Y4', khoa: 'Nhi · Tiêu hóa, dinh dưỡng', bai: [
        bai('tiep-can-tieu-chay', 'Tiêu chảy, lỵ, nôn, đau bụng, táo bón', 'tieuchay', [
            ['Hiểu tiêu chảy', [1, 2, 3, 'hinh93-tap01']],
            ['Đo mất nước rồi bù', [4, 5, 'nhi-cd32-ep01', 6, 7, 8, 9]],
            ['Lỵ, kháng sinh, kéo dài', [10, 11, 12]],
            ['Nôn, đau bụng, táo bón', [13, 14, 15]],
        ]),
        bai('dinh-duong-tre-em', 'Sữa mẹ, ăn dặm, suy dinh dưỡng, béo phì', 'dinhduong', [
            ['Sữa mẹ', [1, 2, 3, 4]],
            ['Ăn dặm, kén ăn', [5, 6]],
            ['Tính và đo', [7, 8, 9]],
            ['Suy dinh dưỡng', [10, 11, 12, 13]],
            ['Thiếu vi chất, béo phì', [14, 15, 16]],
        ]),
    ] },
    { nam: 'Y4', khoa: 'Nhi · Huyết học', bai: [
        bai('tiep-can-thieu-mau', 'Thiếu máu, thiếu sắt, thalassemia', 'thieumau', [
            ['Nhận ra và chia nhóm', [1, 2, 3, 4]],
            ['Thiếu sắt', [6, 7, 8, 9, 10]],
            ['Hồng cầu vỡ, thalassemia', [5, 11, 12, 13, 14, 15]],
        ]),
        bai('tiep-can-xuat-huyet', 'Xuất huyết, ITP, hemophilia, viêm mạch IgA', 'xuathuyet', [
            ['Máu cầm bằng cách nào', [1, 2, 3]],
            ['Khoanh vùng nguyên nhân', [4, 5, 7, 6]],
            ['Giảm tiểu cầu miễn dịch', [8, 9, 10]],
            ['Hemophilia', [11, 12, 13]],
            ['Viêm mạch IgA', [14, 15]],
        ]),
    ] },
    { nam: 'Y4', khoa: 'Nhi · Thận, niệu', bai: [
        bai('nhiem-trung-tieu', 'Nhiễm trùng tiểu', 'ntt', [
            ['Vi khuẩn vào thế nào', [1, 'vannieu-tap01', 2]],
            ['Nghi ngờ, hỏi, khám', [3, 12]],
            ['Lấy và đọc nước tiểu', [11, 5, 6]],
            ['Xếp độ nặng', [4, 8]],
            ['Chọn thuốc, theo dõi', [13, 9, 14, 'ksntt-tap01']],
            ['Chụp phim, chặn sẹo thận', [7, 10, 15]],
            ['Trọn một ca', [16]],
        ]),
        bai('phu-viem-cau-than', 'Phù, viêm cầu thận, thận hư', 'phu', [
            ['Vì sao phù', [1, 2, 3, 4]],
            ['Rẽ hai ngả', [5, 6]],
            ['Viêm cầu thận', [7, 8, 9, 10, 11, 12, 13]],
            ['Thận hư', [14, 15, 16, 17, 18, 'ucmc-tap01']],
            ['Biến chứng, rút nước', [19, 'phu-tap09-loi-tieu-bun', 20]],
        ]),
    ] },
];

/** Bài cũ đã gộp vào bài khác: link chia sẻ trước đây vẫn mở được */
export const BAI_GOP = { 'nhi-cd32-tieu-chay-cap': 'tiep-can-tieu-chay' };

/**
 * Phim dựng lại theo kịch bản mới (một phim một ca, một câu hỏi, tối đa ba ý). Xóa dòng nào thì tập đó về phim cũ.
 * `at`: id câu hỏi -> giây có đáp án trong phim mới. Câu phim mới không dạy thì không liệt kê, và không hỏi nữa.
 */
export const PHIM_MOI = {
    'ho-tap01': { file: 'ho2-tap01-acc09f27.mp4', durationSec: 48.4, at: { 'ho1-2': 5, 'ho1-3': 15, 'ho1-6': 25, 'ho1-1': 33 } },
    'ho-tap02': { file: 'ho2-tap02-566795bc.mp4', durationSec: 46.5, at: { 'ho2-3': 15, 'ho2-4': 22, hoq2: 25, 'ho2-2': 29, 'ho2-7': 31 } },
};
export const PHIM_MOI_DIR = 'https://github.com/zitthenkne/webhoctap2/releases/download/study-videos-seek-v1/';
function remake(v) {
    const m = PHIM_MOI[v.id];
    if (!m) return v;
    const bank = (v.questionBank || []).filter((q) => q.id in m.at).map((q) => ({ ...q, at: m.at[q.id] })).sort((a, b) => a.at - b.at);
    return { ...v, videoUrl: PHIM_MOI_DIR + m.file, durationSec: m.durationSec, questionBank: bank.length ? bank : v.questionBank };
}

/** "Y4 · Nhi · Hô hấp" hay "Nhi khoa Y4" -> { nam, mon, trai }. Không ghi năm thì coi là Y4 */
export function tachMon(subject) {
    const nam = /\bY[1-6]\b/.exec(subject)?.[0] || 'Y4';
    const [ten = '', ...con] = String(subject || '').replace(/\bY[1-6]\b/, '').split('·').map((x) => x.trim().replaceAll('/', '-')).filter(Boolean);
    const mon = KHUNG[nam].find((m) => m === ten || ten === `${m} khoa`) || ten || 'Khác';
    return { nam, mon, trai: con.join(', ') || 'Chung' };
}
const gan = (v) => ({ ...v, path: [v.nam, v.mon, v.trai, v.lessonId, v.chapter].filter(Boolean).join('/') });

const CHO = new Map(); // id tập -> chỗ của nó trong lộ trình
const BAI = new Map(); // id bài -> { subject, ... }
let stt = 0;
LO_TRINH.forEach((k, ki) => k.bai.forEach((b) => {
    const total = b.chuong.reduce((n, c) => n + c.tap.length, 0);
    const lesson = { ...tachMon(`${k.nam} · ${k.khoa}`), subject: k.khoa, subjectOrder: ki + 1, lessonId: b.id, lessonTitle: b.ten, lessonOrder: ++stt };
    BAI.set(b.id, { ...lesson, total });
    let ep = 0;
    b.chuong.forEach((c, ci) => c.tap.forEach((id, i) => CHO.set(id, {
        ...lesson, episodeOrder: ++ep, chapter: c.ten, chapterNo: ci + 1, chapterPos: i + 1, chapterSize: c.tap.length,
    })));
}));

/** Gắn thứ tự lộ trình vào danh sách tải từ Firestore. `origin` giữ số cũ để bạn sưu tầm của mỗi tập không đổi. */
export function applyRoute(videos) {
    const list = (videos || []).map(remake).map((v) => {
        const origin = { lessonId: v.lessonId, episodeOrder: v.episodeOrder };
        const at = CHO.get(v.id);
        if (at) return { ...v, ...at, origin };
        const { total, ...lesson } = BAI.get(BAI_GOP[v.lessonId] || v.lessonId) || {};
        return total ? { ...v, ...lesson, episodeOrder: total + (v.episodeOrder || 1), chapter: 'Tập mới', chapterNo: 99, origin } : { ...v, ...tachMon(v.subject), subjectOrder: 100 + (v.subjectOrder || 0), origin };
    });
    const count = {};
    for (const v of list) count[v.lessonId] = (count[v.lessonId] || 0) + 1;
    return list.map((v) => gan({ ...v, episodeTotal: count[v.lessonId] }));
}
