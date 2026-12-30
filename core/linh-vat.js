// core/linh-vat.js — kho hình pixel mini (assets/linh-vat/<tên>.webp) và bộ chọn hình dùng chung.
//    Lưới chọn dùng tấm gộp tam/<nhóm>.webp (6 cột, ô 72px, đúng thứ tự khai báo dưới đây): một lượt tải thay vì 24–36. Thêm hình thì dựng lại tấm.
//  - Ảnh đại diện (hồ sơ, phòng học): dữ liệu vẫn là EMOJI con vật, lúc hiện mới đổi sang hình.
//  - Ký hiệu thư mục / phòng: hoặc icon có sẵn (fa-…, emoji), hoặc 'hm-<tên>' = hình mini.
//    `<i class="fas hm-soc">` tự hiện hình nhờ CSS chèn ở dưới, nên chỗ nào vẽ `<i class="fas ${icon}">` không phải sửa gì.
const ROOT = new URL('../assets/linh-vat/', import.meta.url).href;

// 'tên tệp|emoji|tên gọi' — emoji là chữ thay thế ở nơi không vẽ được ảnh (<option>, tiêu đề dạng chữ)
const tach = (s) => s.trim().split(/\s*\n\s*/).map(d => { const [ten, emoji, goi] = d.split('|'); return { ten, emoji, goi }; });

const THU = tach(`
    meo|🐱|Mèo
    cun|🐶|Cún
    tho|🐰|Thỏ
    cao|🦊|Cáo
    gau|🐻|Gấu
    gau-truc|🐼|Gấu trúc
    su-tu|🦁|Sư tử
    ech|🐸|Ếch
    khi|🐵|Khỉ
    cu|🦉|Cú mèo
    soc|🐿️|Sóc
    ho|🐯|Hổ
    koala|🐨|Koala
    canh-cut|🐧|Cánh cụt
    hamster|🐹|Hamster
    bo|🐮|Bò sữa
    heo|🐷|Heo
    ky-lan|🦄|Kỳ lân
    ca-voi|🐳|Cá voi
    buom|🦋|Bướm
    rua|🐢|Rùa
    gau-meo|🦝|Gấu mèo
    cuu|🐑|Cừu
    nai|🦌|Nai`);
const THU_2 = tach(`
    nhim|🦔|Nhím
    soi|🐺|Sói
    luoi|🦥|Con lười
    rai-ca|🦦|Rái cá
    khung-long|🦖|Khủng long
    co-dai|🦕|Khủng long cổ dài
    rong|🐲|Rồng
    ngua|🐴|Ngựa
    heo-rung|🐗|Heo rừng
    voi|🐘|Voi
    huou|🦒|Hươu cao cổ
    ha-ma|🦛|Hà mã
    te-giac|🦏|Tê giác
    lac-da|🐫|Lạc đà
    ngua-van|🦓|Ngựa vằn
    khi-dot|🦍|Khỉ đột
    chuot|🐭|Chuột
    doi|🦇|Dơi
    kangaroo|🦘|Kangaroo
    hai-ly|🦫|Hải ly
    chon-hoi|🦨|Chồn hôi
    alpaca|🦙|Alpaca
    gau-trang|🐻‍❄️|Gấu trắng
    ca-sau|🐊|Cá sấu`);
const THU_3 = tach(`
    ga|🐤|Gà con
    ga-trong|🐓|Gà trống
    vit|🦆|Vịt
    thien-nga|🦢|Thiên nga
    vet|🦜|Vẹt
    cong|🦚|Công
    bo-cau|🕊️|Bồ câu
    hong-hac|🦩|Hồng hạc
    ca-heo|🐬|Cá heo
    ca-map|🦈|Cá mập
    hai-cau|🦭|Hải cẩu
    ca-he|🐠|Cá hề
    ca-noc|🐡|Cá nóc
    bach-tuoc|🐙|Bạch tuộc
    sua|🪼|Sứa
    cua|🦀|Cua
    tom-hum|🦞|Tôm hùm
    tom|🦐|Tôm
    oc-sen|🐌|Ốc sên
    ong|🐝|Ong
    bo-rua|🐞|Bọ rùa
    sau|🐛|Sâu
    tac-ke|🦎|Tắc kè
    ran|🐍|Rắn`);
const HOC = tach(`
    thu-muc|📁|Thư mục
    sach-mo|📖|Sách mở
    chong-sach|📚|Chồng sách
    vo|📓|Vở
    but-chi|✏️|Bút chì
    but-da|🖍️|Bút dạ
    ba-lo|🎒|Ba lô
    mu-tot-nghiep|🎓|Mũ tốt nghiệp
    cup|🏆|Cúp
    huy-chuong|🏅|Huy chương
    bia-ngam|🎯|Bia ngắm
    bong-den|💡|Bóng đèn
    dong-ho|⏰|Đồng hồ
    lich|📅|Lịch
    bang-kep|📋|Bảng việc
    kep-giay|📎|Kẹp giấy
    ghim|📌|Ghim
    danh-dau|🔖|Đánh dấu trang
    ngoi-sao|⭐|Ngôi sao
    trai-tim|💖|Trái tim
    vuong-mien|👑|Vương miện
    cau-vong|🌈|Cầu vồng
    mat-trang|🌙|Mặt trăng
    mat-troi|☀️|Mặt trời
    dam-may|☁️|Đám mây
    ngon-lua|🔥|Ngọn lửa
    hoa|🌸|Hoa anh đào
    mam-cay|🌱|Mầm cây
    co-bon-la|🍀|Cỏ bốn lá
    nam|🍄|Nấm
    tra-sua|🧋|Trà sữa
    ca-phe|☕|Cà phê
    banh-kem|🍰|Bánh kem
    dau-tay|🍓|Dâu tây
    tay-cam|🎮|Tay cầm
    may-tinh|💻|Máy tính`);
const Y = tach(`
    ong-nghe|🩺|Ống nghe
    tim|🫀|Tim
    phoi|🫁|Phổi
    nao|🧠|Não
    gan|🟤|Gan
    than|🫘|Thận
    da-day|🟠|Dạ dày
    ruot|🌀|Ruột
    xuong|🦴|Xương
    cot-song|🦴|Cột sống
    rang|🦷|Răng
    mat|👁️|Mắt
    tai|👂|Tai
    mui|👃|Mũi
    tu-cung|🌷|Tử cung
    em-be|👶|Em bé
    binh-sua|🍼|Bình sữa
    bang-quang|💧|Bàng quang
    ong-tiem|💉|Ống tiêm
    vien-thuoc|💊|Viên thuốc
    lo-thuoc|💊|Lọ thuốc
    giot-mau|🩸|Giọt máu
    ong-nghiem|🧪|Ống nghiệm
    kinh-hien-vi|🔬|Kính hiển vi
    dna|🧬|DNA
    vi-khuan|🦠|Vi khuẩn
    vi-rut|🦠|Vi-rút
    dien-tim|📈|Điện tim
    x-quang|🩻|Phim X-quang
    nhiet-ke|🌡️|Nhiệt kế
    cap-cuu|🚑|Xe cấp cứu
    benh-vien|🏥|Bệnh viện
    giuong-benh|🛏️|Giường bệnh
    bang-ca-nhan|🩹|Băng cá nhân
    keo-mo|✂️|Kéo mổ
    ao-blouse|🥼|Áo blouse`);

const NHOM = [['Học tập', HOC, 'hoc'], ['Y khoa', Y, 'y'], ['Thú', THU, 'thu'], ['Rừng', THU_2, 'rung'], ['Chim, biển', THU_3, 'bien']];
for (const [, ds, tam] of NHOM) ds.forEach((h, i) => { h.o = `${ROOT}tam/${tam}.webp|${(i % 6) * 20}% ${Math.floor(i / 6) / (ds.length / 6 - 1) * 100}%|600% ${ds.length / 6 * 100}%`; });
const TAT_CA = NHOM.flatMap(([, ds]) => ds);
const THEO_TEN = new Map(TAT_CA.map(h => [h.ten, h]));
const chuan = (e) => String(e || '').replace(/\uFE0F/g, '');
const THEO_EMOJI = new Map([...THU, ...THU_2, ...THU_3].map(h => [chuan(h.emoji), h]));
const thoat = (s) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const miniCua = (v) => (String(v || '').startsWith('hm-') ? THEO_TEN.get(v.slice(3)) : null);
const url = (h) => `${ROOT}${h.ten}.webp`;

/** Mọi con vật làm ảnh đại diện được (emoji), 24 con đầu là nhóm quen thuộc. */
export const LINH_VAT = [...THEO_EMOJI.values()].map(h => h.emoji);
export const tenLinhVat = (emoji) => THEO_EMOJI.get(chuan(emoji))?.goi || '';

/** Địa chỉ ảnh của một emoji con vật; '' nếu emoji đó không có ảnh. */
export function linhVatUrl(emoji) {
    const h = THEO_EMOJI.get(chuan(emoji));
    return h ? url(h) : '';
}

/** Ảnh đại diện; `size` theo cỡ chữ (em) hoặc theo khung (%). Emoji lạ thì hiện chữ như cũ (đã thoát ký tự). */
export function linhVatHtml(emoji, size = '1.3em') {
    const h = THEO_EMOJI.get(chuan(emoji));
    if (!h) return thoat(emoji);
    return `<img src="${url(h)}" alt="${h.goi}" loading="lazy" draggable="false" style="display:block;width:${size};height:auto;aspect-ratio:1;max-width:none;object-fit:contain">`;
}

/** Một ô cắt từ tấm gộp — dùng cho lưới chọn. */
const oHinh = (h, size) => { const [tam, vt, co] = h.o.split('|'); return `<span style="display:block;width:${size};aspect-ratio:1;background:url('${tam}') ${vt}/${co} no-repeat"></span>`; };
export function linhVatO(emoji, size = '88%') {
    const h = THEO_EMOJI.get(chuan(emoji));
    return h ? oHinh(h, size) : thoat(emoji);
}

/** Ký hiệu thư mục / phòng ở nơi lưu emoji: 'hm-…' ra hình mini, còn lại là chữ (đã thoát ký tự). */
export function hinhHtml(v) {
    const h = miniCua(v);
    return h ? `<i class="hm-${h.ten}" role="img" aria-label="${h.goi}"></i>` : thoat(v);
}
/** Như trên nhưng ra chữ thuần (cho <option>, biên bản…): hình mini đổi về emoji gần nhất. */
export const hinhChu = (v) => (String(v || '').startsWith('hm-') ? miniCua(v)?.emoji || '📁' : String(v || ''));

const CSS = `
i[class*="hm-"]{display:inline-block;width:1.45em;height:1.45em;vertical-align:-.36em;flex-shrink:0;background:center/contain no-repeat}
${TAT_CA.map(h => `i.hm-${h.ten}{background-image:url("${url(h)}")}`).join('')}
.hmc-hang{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}
.hmc-hang button{font:inherit;font-size:.78rem;font-weight:700;line-height:1.2;padding:.5rem .7rem;border-radius:999px;border:1.5px solid #f9d3e3;background:#fff;color:#8a5a70;cursor:pointer;transition:background .15s,color .15s}
.hmc-hang button:hover{background:#fff1f7}
.hmc-hang button[aria-pressed="true"]{background:#ffe0ed;border-color:#f59ac0;color:#b02a68}
.hmc-luoi{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;margin-bottom:8px}
.hmc-luoi button{aspect-ratio:1.12;display:grid;place-items:center;padding:0;border-radius:12px;border:2px solid transparent;background:#fbf6fb;cursor:pointer;transition:transform .15s,background .15s}
.hmc-luoi button:hover{background:#ffeaf3;transform:scale(1.08)}
.hmc-luoi button[aria-pressed="true"]{border-color:#ec4899;background:#fff}
.hmc button:focus-visible{outline:2px solid #ec4899;outline-offset:2px}
.hmc [hidden]{display:none!important}
@media (prefers-reduced-motion:reduce){.hmc button{transition:none!important}}`;
if (typeof document !== 'undefined' && document.head && !document.getElementById('hm-css')) {
    const st = document.createElement('style');
    st.id = 'hm-css'; st.textContent = CSS;
    document.head.appendChild(st);
}

/**
 * Thêm lựa chọn "Hình mini" cạnh bộ icon có sẵn: hai nút "Icon có sẵn | Hình mini" đặt trước phần tử `cu`.
 * @param {HTMLElement|HTMLElement[]} cu  khối chọn icon đang có (ẩn khi xem hình mini)
 * @param {(v:string)=>void} onChon      nhận 'hm-<tên>'
 * @returns {(v:string, mo?:boolean)=>void} báo giá trị đang chọn; mo = nhảy sang đúng kiểu + đúng nhóm
 */
export function ganChonHinh(cu, onChon) {
    const ds = [cu].flat();
    const hop = document.createElement('div');
    hop.className = 'hmc';
    hop.innerHTML = `<div class="hmc-hang" data-kieu><button type="button">Icon có sẵn</button><button type="button">Hình mini</button></div>
        <div data-mini hidden><div class="hmc-hang" data-nhom>${NHOM.map(([t]) => `<button type="button">${t}</button>`).join('')}</div><div class="hmc-luoi"></div></div>`;
    ds[0].before(hop);
    const [kieu, nhom, mini, luoi] = ['[data-kieu]', '[data-nhom]', '[data-mini]', '.hmc-luoi'].map(s => hop.querySelector(s));
    const bat = (khoi, i) => [...khoi.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    let dang = '', iNhom = 0;

    const veLuoi = () => {
        bat(nhom, iNhom);
        luoi.innerHTML = NHOM[iNhom][1].map(h => `<button type="button" data-hm="${h.ten}" title="${h.goi}" aria-label="${h.goi}" aria-pressed="${dang === 'hm-' + h.ten}">${oHinh(h, '76%')}</button>`).join('');
    };
    const xem = (laMini) => {
        bat(kieu, laMini ? 1 : 0);
        mini.hidden = !laMini;
        ds.forEach(e => { e.style.display = laMini ? 'none' : ''; });
        if (laMini) veLuoi();      // hình chỉ tải khi thật sự mở
    };
    const bao = (v, mo = false) => {
        dang = String(v || '');
        if (mo) {
            const i = NHOM.findIndex(([, a]) => a.some(h => 'hm-' + h.ten === dang));
            iNhom = Math.max(0, i);
            xem(i >= 0);
        } else luoi.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String('hm-' + b.dataset.hm === dang)));
    };
    kieu.addEventListener('click', (e) => { const i = [...kieu.children].indexOf(e.target.closest('button')); if (i >= 0) xem(i === 1); });
    nhom.addEventListener('click', (e) => { const i = [...nhom.children].indexOf(e.target.closest('button')); if (i >= 0) { iNhom = i; veLuoi(); } });
    luoi.addEventListener('click', (e) => { const b = e.target.closest('[data-hm]'); if (b) { bao('hm-' + b.dataset.hm); onChon(dang); } });
    xem(false);
    return bao;
}
