/** Mỗi bài học một thế giới riêng: kiểu đường, cảnh, quái canh từng chặng và trùm cuối.
 *  Hình: assets/ban-do/the-gioi/ (scripts/lam-ban-do.py cắt từ tranh Codex và kho pixel của /lam-video-code).
 *  Bài mới chưa khai báo thì mượn một thế giới có sẵn, không bị lỗi. */

/** Quái: [tên hiện ra, xoay màu]. Mã trùng tên tệp quai-<mã>.webp; có quai-<mã>-nhot.webp thì khi thua đổi sang hình bị nhốt */
export const QUAI = {
    'soi': 'Virus Sởi', 'gan-b': 'Virus Gan B', 'ho-ga': 'Ho Gà', 'sieu-vi': 'Siêu Vi', 'phe-cau': 'Phế Cầu', 'rsv': 'RSV Nhớt', 'lien-cau': 'Liên Cầu',
    'mast': 'Tế Bào Mast', 'dau-phong': 'Đậu Phộng Mắc Kẹt', 'rota': 'Rota Quậy', 'ecoli': 'E. coli', 'ly': 'Hải Tặc Lỵ', 'tao-bon': 'Cục Táo Bón',
    'sua-bo': 'Hộp Sữa Quá Đà', 'keo': 'Trùm Đồ Ngọt', 'doi': 'Bụng Đói', 'hepcidin': 'Hepcidin Giữ Khóa', 'sat-thua': 'Sắt Thừa', 'lo-ro': 'Lỗ Rò',
    'tu-khang-the': 'Kháng Thể Lạc', 'iga': 'IgA Đi Lạc', 'giot-phu': 'Giọt Phù', 'dengue': 'Virus Dengue', 'cuc-mau': 'Cục Máu Lướt Sóng',
    'khuan-que': 'Khuẩn Que', 'ecoli-giap': 'E. coli Mặc Giáp', 'ecoli-leo': 'E. coli Leo Dây', 'ecoli-chay': 'E. coli Chuồn Lẹ',
    'man-hinh': 'Màn Hình Dụ Dỗ', 'can-gian': 'Cân Gian', 'muong': 'Muỗng Kén Ăn', 'gai': 'Gai Nhọn',
};

/** Đường đi là các viên lát (lat-<ma>.webp: hai bản thường, một bản sáng cho đoạn đã đi) rải theo đường cong. quay = xoay viên theo hướng đi
 *  kieu: hàm nối hai trạm (NOI). x: vị trí ngang các trạm, buoc: khoảng cách dọc. khi: thứ bay trong không trung [kiểu, màu...] */
export const THE_GIOI = {
    'tiem-chung': {
        ma: 'phao-dai', ten: 'Pháo đài Miễn Dịch', kieu: 'bac', x: [22, 40, 60, 78, 60, 40], buoc: 138,
        quai: ['soi', 'gan-b', 'ho-ga', 'sieu-vi'], trum: ['rong', 'Rồng Virus', 'Tường thành này sắp là của ta. Trừ khi... ngươi nhớ hết lịch tiêm?'], khi: ['roi', '#f7b6d2', '#d9c7f7', '#ffffff'],
    },
    'phat-trien': {
        ma: 'vuon-lon', ten: 'Khu vườn Lớn Khôn', kieu: 'luon', x: [26, 74], buoc: 158,
        quai: ['can-gian', 'man-hinh', 'doi'], trum: ['ti-vi', 'Vua Ti Vi', 'Xem ta thêm một tập nữa thôi... khoan, ngươi học thật à?'], khi: ['roi', '#ffd1e3', '#fff1a8', '#c9f2b8'],
    },
    'tiep-can-ho': {
        ma: 'deo-gio', ten: 'Đèo Gió Hú', kieu: 'gap', quay: true, x: [23, 77], buoc: 140,
        quai: ['ho-ga', 'lien-cau', 'sieu-vi', 'phe-cau', 'rsv'], trum: ['yeti', 'Người Tuyết Đàm', 'Khục khục! Ta kẹt ở đây lâu lắm rồi. Ai khạc nổi ta?'], khi: ['tuyet', '#ffffff', '#e4f3ff'],
    },
    'tiep-can-kho-khe': {
        ma: 'hang-ong', ten: 'Hang Phế Quản', kieu: 'cong', x: [30, 70, 42, 78, 58, 22], buoc: 136,
        quai: ['sieu-vi', 'rsv', 'dau-phong', 'mast', 'phe-cau'], trum: ['bach-tuoc', 'Bạch Tuộc Co Thắt', 'Ta bóp ống này lại là nghe khò khè liền. Vui tai không?'], khi: ['bay', '#8ff0dc', '#ffe08a'],
    },
    'tiep-can-tieu-chay': {
        ma: 'thac-lu', ten: 'Rừng Thác Lũ', kieu: 'song', x: [24, 60, 36, 76], buoc: 140,
        quai: ['rota', 'ecoli', 'ly', 'tao-bon'], trum: ['thuy-quai', 'Thủy Quái Hút Nước', 'Sụt! Ta hút cạn nước của ngươi. Biết bù bao nhiêu mà đòi cứu?'], khi: ['giot', '#8fd4f5', '#d8f3ff'],
    },
    'dinh-duong-tre-em': {
        ma: 'banh-keo', ten: 'Đảo Bánh Kẹo', kieu: 'cong', x: [30, 70], buoc: 138,
        quai: ['sua-bo', 'muong', 'can-gian', 'doi', 'keo'], trum: ['vua-banh', 'Vua Bánh Ngọt', 'Ăn ta đi! Một miếng thôi. Rồi quên luôn bảng dinh dưỡng nhé.'], khi: ['roi', '#ff9fbd', '#ffe08a', '#a6e3f5', '#c9b3f5'],
    },
    'tiep-can-thieu-mau': {
        ma: 'mo-sat', ten: 'Mỏ Sắt Đỏ', kieu: 'ray', quay: true, x: [24, 44, 76, 56], buoc: 142,
        quai: ['lo-ro', 'hepcidin', 'sat-thua'], trum: ['doi', 'Bá Tước Dơi', 'Hồng cầu của ngươi nhạt quá. Để ta hút nốt cho gọn.'], khi: ['bay', '#ffb36b', '#ffe08a'],
    },
    'tiep-can-xuat-huyet': {
        ma: 'nui-lua', ten: 'Núi Lửa Vỡ Đập', kieu: 'luon', x: [30, 72, 44, 80, 24, 60], buoc: 138,
        quai: ['gai', 'dengue', 'tu-khang-the', 'lo-ro', 'iga'], trum: ['golem', 'Khổng Lồ Nứt', 'Nứt chỗ này ta chảy chỗ khác. Ngươi vá kịp không?'], khi: ['bay', '#ff9a5c', '#ffd27a'],
    },
    'nhiem-trung-tieu': {
        ma: 'ong-nuoc', ten: 'Đường Ống Ngược Dòng', kieu: 'ong', x: [22, 22, 76, 76], buoc: 138,
        quai: ['ecoli', 'tao-bon', 'khuan-que', 'ecoli-chay', 'ecoli-giap', 'ecoli-leo', 'lien-cau'], trum: ['vua-ecoli', 'Vua E. coli', 'Ta leo ngược dòng từ dưới lên. Thận ơi, ta tới đây!'], khi: ['bong', '#ffffff', '#c9f0f7'],
    },
    'phu-viem-cau-than': {
        ma: 'dam-lay', ten: 'Đầm Lầy Nước Dâng', kieu: 'song', x: [70, 30, 78, 44, 22, 58], buoc: 138,
        quai: ['giot-phu', 'iga', 'lien-cau', 'lo-ro', 'cuc-mau'], trum: ['ca-noc', 'Cá Nóc Phù', 'Phùng mang lên là nước dâng tới mí mắt. Ai xả nổi ta?'], khi: ['bong', '#e8fbff', '#ffd9ec'],
    },
};

const DS = Object.keys(THE_GIOI);
/** Bài chưa có thế giới riêng thì mượn theo mã, lần nào mở cũng ra cùng một thế giới */
export function theGioiOf(id) {
    return THE_GIOI[id] || THE_GIOI[DS[[...String(id)].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % DS.length]];
}

/** Nối trạm p tới trạm q, tính bằng px. Kiểu nào cũng rời trạm và tới trạm theo chiều dọc để khỏi chạy ngang qua tên tập */
const NOI = {
    cong: (p, q) => { const m = (p.y + q.y) / 2; return `C${p.x} ${m} ${q.x} ${m} ${q.x} ${q.y}`; },
    // Cầu treo: chéo thẳng từ vách này sang vách kia
    gap: (p, q) => `L${q.x} ${q.y}`,
    // Bậc thang hai nấc, góc bo
    bac: (p, q) => {
        const d = Math.sign(q.x - p.x), c = d * Math.min(14, Math.abs(q.x - p.x) / 5), m = (p.x + q.x) / 2, h = q.y - p.y;
        if (!d) return `L${q.x} ${q.y}`;
        const y1 = p.y + h * 0.42, y2 = p.y + h * 0.62;
        return `V${y1 - 14}Q${p.x} ${y1} ${p.x + c} ${y1}H${m - c}Q${m} ${y1} ${m} ${(y1 + y2) / 2}Q${m} ${y2} ${m + c} ${y2}H${q.x - c}Q${q.x} ${y2} ${q.x} ${y2 + 14}V${q.y}`;
    },
    // Lượn: đi quá đà một chút rồi mới vòng về
    luon: (p, q) => { const d = (q.x - p.x) * 0.22, h = q.y - p.y; return `C${p.x - d} ${p.y + h * 0.5} ${q.x + d} ${p.y + h * 0.5} ${q.x} ${q.y}`; },
    song: (p, q) => { const h = q.y - p.y; return `C${p.x} ${p.y + h * 0.75} ${q.x} ${p.y + h * 0.25} ${q.x} ${q.y}`; },
    ray: (p, q) => { const h = q.y - p.y; return `C${p.x} ${p.y + h * 0.4} ${q.x} ${p.y + h * 0.6} ${q.x} ${q.y}`; },
    // Ống nước: hai khúc co vuông góc
    ong: (p, q) => {
        const m = (p.y + q.y) / 2, d = Math.sign(q.x - p.x);
        return d ? `V${m - 22}Q${p.x} ${m} ${p.x + d * 22} ${m}H${q.x - d * 22}Q${q.x} ${m} ${q.x} ${m + 22}V${q.y}` : `V${q.y}`;
    },
};

export function duongDi(kieu, pts) {
    return pts.map((p, i) => (i ? NOI[kieu](pts[i - 1], p) : `M${p.x} ${p.y}`)).join('');
}

/** [bề rộng một khung, cao, số khung]: scripts/lam-ban-do.py quai in ra */
export const KHO_QUAI = {"soi":[158,144,12],"gan-b":[140,144,12],"ho-ga":[80,144,8],"sieu-vi":[135,144,8],"phe-cau":[154,144,8],"rsv":[109,144,8],"lien-cau":[74,144,8],"mast":[138,144,8],"dau-phong":[112,144,8],"rota":[131,144,8],"ecoli":[106,144,8],"ly":[91,144,8],"tao-bon":[123,144,8],"sua-bo":[130,144,8],"keo":[119,144,8],"doi":[122,144,8],"hepcidin":[102,144,8],"sat-thua":[133,144,8],"lo-ro":[140,144,8],"tu-khang-the":[134,144,8],"iga":[138,144,8],"giot-phu":[112,144,8],"soi-nhot":[145,144,12],"gan-b-nhot":[143,144,12],"ho-ga-nhot":[110,144,8],"sieu-vi-nhot":[132,144,8],"phe-cau-nhot":[117,144,8],"rsv-nhot":[115,144,8],"lien-cau-nhot":[98,144,8],"mast-nhot":[131,144,8],"dau-phong-nhot":[129,144,8],"rota-nhot":[139,144,8],"ecoli-nhot":[110,144,8],"ly-nhot":[104,144,8],"tao-bon-nhot":[121,144,8],"sua-bo-nhot":[120,144,8],"keo-nhot":[119,144,8],"doi-nhot":[140,144,8],"hepcidin-nhot":[108,144,8],"sat-thua-nhot":[127,144,8],"lo-ro-nhot":[139,144,8],"tu-khang-the-nhot":[129,144,8],"iga-nhot":[128,144,8],"giot-phu-nhot":[118,144,8],"dengue":[121,144,8],"cuc-mau":[147,144,12],"khuan-que":[106,144,8],"ecoli-giap":[115,144,8],"ecoli-leo":[89,144,8],"ecoli-chay":[122,144,8],"man-hinh":[132,144,12],"can-gian":[162,144,12],"muong":[95,144,12],"gai":[149,144,12],"trum-rong":[258,230,12],"trum-ti-vi":[238,230,12],"trum-yeti":[267,230,12],"trum-bach-tuoc":[253,230,12],"trum-thuy-quai":[214,230,12],"trum-vua-banh":[223,230,12],"trum-doi":[275,230,12],"trum-golem":[296,230,12],"trum-vua-ecoli":[253,230,12],"trum-ca-noc":[277,230,12]};
