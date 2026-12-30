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

/** duong: các lớp nét của cả con đường; di: lớp phủ đoạn đã đi. Mỗi lớp [màu, bề rộng, nét đứt, đầu nét]. chay = nét chạy dọc đường
 *  kieu: hàm nối hai trạm (NOI). x: vị trí ngang các trạm, buoc: khoảng cách dọc. khi: thứ bay trong không trung [kiểu, màu...] */
export const THE_GIOI = {
    'tiem-chung': {
        ma: 'phao-dai', ten: 'Pháo đài Miễn Dịch', kieu: 'bac', x: [22, 40, 60, 78, 60, 40], buoc: 138,
        duong: [['#6f5a94', 38], ['#efe6fb', 29], ['#bba6dc', 29, '3 17', 'butt']], di: [['#ffd45e', 29], ['#e0a21c', 29, '3 17', 'butt']],
        quai: ['soi', 'gan-b', 'ho-ga', 'sieu-vi'], trum: ['rong', 'Rồng Virus', 'Tường thành này sắp là của ta. Trừ khi... ngươi nhớ hết lịch tiêm?'], khi: ['roi', '#f7b6d2', '#d9c7f7', '#ffffff'],
    },
    'phat-trien': {
        ma: 'vuon-lon', ten: 'Khu vườn Lớn Khôn', kieu: 'xoan', x: [26, 74], buoc: 158,
        duong: [['#3f7a45', 24], ['#8fd07f', 15], ['#4f9a55', 26, '0 34', 'round'], ['#b6ea9f', 15, '0 34', 'round']], di: [['#ffcf4a', 15], ['#ff8fb4', 24, '0 34', 'round'], ['#fff3b8', 10, '0 34', 'round']],
        quai: ['can-gian', 'man-hinh', 'doi'], trum: ['ti-vi', 'Vua Ti Vi', 'Xem ta thêm một tập nữa thôi... khoan, ngươi học thật à?'], khi: ['roi', '#ffd1e3', '#fff1a8', '#c9f2b8'],
    },
    'tiep-can-ho': {
        ma: 'deo-gio', ten: 'Đèo Gió Hú', kieu: 'gap', x: [23, 77], buoc: 140,
        duong: [['#5b4636', 36], ['#e2b98a', 29], ['#8c6547', 29, '3 11', 'butt'], ['#5b4636', 3]], di: [['#ffcf4a', 29], ['#c98a1d', 29, '3 11', 'butt'], ['#8a5a12', 3]],
        quai: ['ho-ga', 'lien-cau', 'sieu-vi', 'phe-cau', 'rsv'], trum: ['yeti', 'Người Tuyết Đàm', 'Khục khục! Ta kẹt ở đây lâu lắm rồi. Ai khạc nổi ta?'], khi: ['tuyet', '#ffffff', '#e4f3ff'],
    },
    'tiep-can-kho-khe': {
        ma: 'hang-ong', ten: 'Hang Phế Quản', kieu: 'cong', x: [30, 70, 42, 78, 58, 22], buoc: 136,
        duong: [['#8a3f63', 46], ['#c9688f', 38], ['#5a2744', 24]], di: [['#ffc94a', 18], ['#fff0b0', 5, '0 20', 'round']],
        quai: ['sieu-vi', 'rsv', 'dau-phong', 'mast', 'phe-cau'], trum: ['bach-tuoc', 'Bạch Tuộc Co Thắt', 'Ta bóp ống này lại là nghe khò khè liền. Vui tai không?'], khi: ['bay', '#8ff0dc', '#ffe08a'],
    },
    'tiep-can-tieu-chay': {
        ma: 'thac-lu', ten: 'Rừng Thác Lũ', kieu: 'song', chay: true, x: [24, 60, 36, 76], buoc: 140,
        duong: [['#d9b777', 58], ['#3f97c9', 48], ['#78c8ee', 40], ['#d8f3ff', 4, '16 30', 'round']], di: [['#ffd45e', 12], ['#fff6cf', 4, '6 18', 'round']],
        quai: ['rota', 'ecoli', 'ly', 'tao-bon'], trum: ['thuy-quai', 'Thủy Quái Hút Nước', 'Sụt! Ta hút cạn nước của ngươi. Biết bù bao nhiêu mà đòi cứu?'], khi: ['giot', '#8fd4f5', '#d8f3ff'],
    },
    'dinh-duong-tre-em': {
        ma: 'banh-keo', ten: 'Đảo Bánh Kẹo', kieu: 'cung', x: [30, 70], buoc: 138,
        duong: [['#c2587e', 34], ['#ffffff', 26], ['#ff9fbd', 26, '11 11', 'butt']], di: [['#fff3c4', 26], ['#ffb800', 26, '11 11', 'butt']],
        quai: ['sua-bo', 'muong', 'can-gian', 'doi', 'keo'], trum: ['vua-banh', 'Vua Bánh Ngọt', 'Ăn ta đi! Một miếng thôi. Rồi quên luôn bảng dinh dưỡng nhé.'], khi: ['roi', '#ff9fbd', '#ffe08a', '#a6e3f5', '#c9b3f5'],
    },
    'tiep-can-thieu-mau': {
        ma: 'mo-sat', ten: 'Mỏ Sắt Đỏ', kieu: 'ray', x: [24, 44, 76, 56], buoc: 142,
        duong: [['#7a4a2e', 40, '7 11', 'butt'], ['#4d5566', 26], ['#e9a077', 18]], di: [['#ffcf4a', 18]],
        quai: ['lo-ro', 'hepcidin', 'sat-thua'], trum: ['doi', 'Bá Tước Dơi', 'Hồng cầu của ngươi nhạt quá. Để ta hút nốt cho gọn.'], khi: ['bay', '#ffb36b', '#ffe08a'],
    },
    'tiep-can-xuat-huyet': {
        ma: 'nui-lua', ten: 'Núi Lửa Vỡ Đập', kieu: 'vo', chay: true, x: [30, 72, 44, 80, 24, 60], buoc: 138,
        duong: [['#a83a3a', 44], ['#ff8f6b', 36], ['#ffc78a', 6, '14 34', 'round'], ['#4e3a4c', 32, '0 40', 'round'], ['#8d7088', 24, '0 40', 'round']], di: [['#8a5a12', 32, '0 40', 'round'], ['#ffcf4a', 25, '0 40', 'round']],
        quai: ['gai', 'dengue', 'tu-khang-the', 'lo-ro', 'iga'], trum: ['golem', 'Khổng Lồ Nứt', 'Nứt chỗ này ta chảy chỗ khác. Ngươi vá kịp không?'], khi: ['bay', '#ff9a5c', '#ffd27a'],
    },
    'nhiem-trung-tieu': {
        ma: 'ong-nuoc', ten: 'Đường Ống Ngược Dòng', kieu: 'ong', chay: true, x: [22, 22, 76, 76], buoc: 138,
        duong: [['#2f6b57', 42], ['#79c9a4', 33], ['#c8f0d9', 5], ['#2f6b57', 48, '9 90', 'butt'], ['#9ee0bf', 40, '9 90', 'butt']], di: [['#ffcf4a', 16], ['#fff6cf', 5, '4 20', 'round']],
        quai: ['ecoli', 'tao-bon', 'khuan-que', 'ecoli-chay', 'ecoli-giap', 'ecoli-leo', 'lien-cau'], trum: ['vua-ecoli', 'Vua E. coli', 'Ta leo ngược dòng từ dưới lên. Thận ơi, ta tới đây!'], khi: ['bong', '#ffffff', '#c9f0f7'],
    },
    'phu-viem-cau-than': {
        ma: 'dam-lay', ten: 'Đầm Lầy Nước Dâng', kieu: 'song', x: [70, 30, 78, 44, 22, 58], buoc: 138,
        duong: [['#4d8a72', 40, '0 44', 'round'], ['#9ed6a4', 32, '0 44', 'round'], ['#6db184', 4, '0 44', 'round']], di: [['#c98a1d', 40, '0 44', 'round'], ['#ffd45e', 32, '0 44', 'round'], ['#ff9fc0', 13, '0 44', 'round']],
        quai: ['giot-phu', 'iga', 'lien-cau', 'lo-ro', 'cuc-mau'], trum: ['ca-noc', 'Cá Nóc Phù', 'Phùng mang lên là nước dâng tới mí mắt. Ai xả nổi ta?'], khi: ['bong', '#e8fbff', '#ffd9ec'],
    },
};

const DS = Object.keys(THE_GIOI);
/** Bài chưa có thế giới riêng thì mượn theo mã, lần nào mở cũng ra cùng một thế giới */
export function theGioiOf(id) {
    return THE_GIOI[id] || THE_GIOI[DS[[...String(id)].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % DS.length]];
}

/** Nối trạm p tới trạm q. x tính theo % bề ngang, y theo px */
const NOI = {
    cong: (p, q) => `C${p.x} ${(p.y + q.y) / 2} ${q.x} ${(p.y + q.y) / 2} ${q.x} ${q.y}`,
    gap: (p, q) => `L${q.x} ${q.y}`,
    // Bậc thang: ba bậc đều nhau
    bac: (p, q) => [1, 2, 3].map((k) => `V${p.y + (q.y - p.y) * (k - 0.5) / 3}H${p.x + (q.x - p.x) * k / 3}`).join('') + `V${q.y}`,
    // Dây leo: vượt quá trạm kế rồi vòng ngược lại, thành một vòng thắt ở giữa
    xoan: (p, q) => { const d = Math.sign(q.x - p.x) || 1; return `C${q.x + d * 40} ${p.y + 40} ${p.x - d * 40} ${q.y - 40} ${q.x} ${q.y}`; },
    // Sông: phình ra ngoài trước khi đổi bờ
    song: (p, q) => { const d = (q.x - p.x) * 0.3; return `C${p.x - d} ${p.y + 52} ${q.x + d} ${q.y - 52} ${q.x} ${q.y}`; },
    // Cầu vồng: nửa vòng tròn, mỗi lần một phía
    cung: (p, q, i) => { const d = i % 2 ? -26 : 26; return `C${p.x + d} ${p.y + 6} ${q.x + d} ${q.y - 6} ${q.x} ${q.y}`; },
    // Đường ray: đoạn thẳng đứng rồi chéo
    ray: (p, q) => `V${p.y + 34}L${q.x} ${q.y - 34}V${q.y}`,
    // Khe nứt: gãy khúc không đều
    vo: (p, q, i) => [0.3, 0.55, 0.78].map((t, k) => `L${p.x + (q.x - p.x) * t + [9, -10, 7][(i + k) % 3]} ${p.y + (q.y - p.y) * t}`).join('') + `L${q.x} ${q.y}`,
    // Ống nước: hai khúc co vuông góc, bo tròn
    ong: (p, q) => {
        const m = (p.y + q.y) / 2;
        const d = Math.sign(q.x - p.x);
        return d ? `V${m - 16}Q${p.x} ${m} ${p.x + d * 4} ${m}H${q.x - d * 4}Q${q.x} ${m} ${q.x} ${m + 16}V${q.y}` : `V${q.y}`;
    },
};

export function duongDi(kieu, pts) {
    return pts.map((p, i) => (i ? NOI[kieu](pts[i - 1], p, i) : `M${p.x} ${p.y}`)).join('');
}

/** [bề rộng một khung, cao, số khung]: scripts/lam-ban-do.py quai in ra */
export const KHO_QUAI = {"soi":[158,144,12],"gan-b":[140,144,12],"ho-ga":[80,144,8],"sieu-vi":[135,144,8],"phe-cau":[154,144,8],"rsv":[109,144,8],"lien-cau":[74,144,8],"mast":[138,144,8],"dau-phong":[112,144,8],"rota":[131,144,8],"ecoli":[106,144,8],"ly":[91,144,8],"tao-bon":[123,144,8],"sua-bo":[130,144,8],"keo":[119,144,8],"doi":[122,144,8],"hepcidin":[102,144,8],"sat-thua":[133,144,8],"lo-ro":[140,144,8],"tu-khang-the":[134,144,8],"iga":[138,144,8],"giot-phu":[112,144,8],"soi-nhot":[145,144,12],"gan-b-nhot":[143,144,12],"ho-ga-nhot":[110,144,8],"sieu-vi-nhot":[132,144,8],"phe-cau-nhot":[117,144,8],"rsv-nhot":[115,144,8],"lien-cau-nhot":[98,144,8],"mast-nhot":[131,144,8],"dau-phong-nhot":[129,144,8],"rota-nhot":[139,144,8],"ecoli-nhot":[110,144,8],"ly-nhot":[104,144,8],"tao-bon-nhot":[121,144,8],"sua-bo-nhot":[120,144,8],"keo-nhot":[119,144,8],"doi-nhot":[140,144,8],"hepcidin-nhot":[108,144,8],"sat-thua-nhot":[127,144,8],"lo-ro-nhot":[139,144,8],"tu-khang-the-nhot":[129,144,8],"iga-nhot":[128,144,8],"giot-phu-nhot":[118,144,8],"dengue":[121,144,8],"cuc-mau":[147,144,12],"khuan-que":[106,144,8],"ecoli-giap":[115,144,8],"ecoli-leo":[89,144,8],"ecoli-chay":[122,144,8],"man-hinh":[132,144,12],"can-gian":[162,144,12],"muong":[95,144,12],"gai":[149,144,12],"trum-rong":[258,230,12],"trum-ti-vi":[238,230,12],"trum-yeti":[267,230,12],"trum-bach-tuoc":[253,230,12],"trum-thuy-quai":[214,230,12],"trum-vua-banh":[223,230,12],"trum-doi":[275,230,12],"trum-golem":[296,230,12],"trum-vua-ecoli":[253,230,12],"trum-ca-noc":[277,230,12]};
