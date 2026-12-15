// Lưu khổ màn hình, tránh đọc đồng bộ trong lúc cập nhật giao diện.
let w = window.innerWidth;
const mqP = window.matchMedia('(orientation: portrait)');
const mqF = window.matchMedia('(pointer: fine)');
let portrait = mqP.matches, fine = mqF.matches;

window.addEventListener('resize', () => {
    w = window.innerWidth;
    portrait = mqP.matches;
}, { passive: true });
mqP.addEventListener('change', e => { portrait = e.matches; });
mqF.addEventListener('change', e => { fine = e.matches; });

export const vw = () => w;
export const isPortrait = () => portrait;
export const isFinePointer = () => fine;
