const $ = s => document.querySelector(s), phim = $('#phim'), nhac = $('#nhac');
document.querySelectorAll('.nguoi').forEach(n => n.innerHTML = '<i></i>'.repeat(95));

// Câu đố
document.querySelectorAll('.chon').forEach(c => {
  const nut = [...c.children];
  nut.forEach((b, i) => b.onclick = () => {
    nut.forEach(x => x.disabled = true);
    nut[c.dataset.dung].classList.add('dung');
    if (i != c.dataset.dung) b.classList.add('sai');
    c.nextElementSibling.hidden = false;
  });
});

// Nhắc xem nốt: đếm giây phát thật, tua không tính
const daXem = () => { let s = 0; for (let i = 0; i < phim.played.length; i++) s += phim.played.end(i) - phim.played.start(i); return s; };
let nhacRoi = false;
new IntersectionObserver(([e]) => {
  const dai = phim.duration, con = Math.round(dai - daXem()), moi = daXem() < 1;
  if (!e.isIntersecting || nhacRoi || !dai || !phim.paused || con < dai * .1) return;
  nhacRoi = true;
  nhac.querySelector('p').textContent = moi ? `Phim ở đầu trang dài ${Math.round(dai)} giây, Thầy xem thử ạ?` : `Phim còn ${con} giây, Thầy xem nốt ạ?`;
  $('#xem').textContent = moi ? 'Xem phim' : 'Xem nốt';
  nhac.hidden = false;
}, { threshold: .2 }).observe($('#co-che'));
$('#thoi').onclick = () => nhac.hidden = true;
$('#xem').onclick = () => { nhac.hidden = true; phim.scrollIntoView({ block: 'center' }); phim.play(); };

// Bấm số [n] thì mở đúng thẻ nguồn
document.querySelectorAll('a[href^="#n"]').forEach(a => a.addEventListener('click', () => { $(a.hash).open = true; }));
