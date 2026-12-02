import { auth } from '../../core/firebase-init.js';
import { requireLogin } from '../../core/require-login.js';
import { onSessionUser } from '../../core/auth-session.js';
import { apiUrl } from '../../core/api-url.js';
import { qrInto, qrPng } from '../../core/qr.js';
import { ensureRoomShareBoard, pushBoardNow, updateBoardShare, fetchBoardById, getBoard, saveBoard } from '../medical-record/ward-store.js';

if (typeof document !== 'undefined' && !document.querySelector('link[data-ward-share]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = new URL('./ward-share.css', import.meta.url).href;
    link.dataset.wardShare = ''; document.head.append(link);
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const privateUrl = token => apiUrl(`api/link?t=${encodeURIComponent(token)}`);
async function api(action, data) {
    const user = auth.currentUser;
    if (!user) throw new Error('Vui lòng đăng nhập.');
    const res = await fetch(apiUrl('api/link'), { method:'POST', headers:{'Content-Type':'application/json', Authorization:`Bearer ${await user.getIdToken()}`}, body:JSON.stringify({ action, ...data }) });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Không thực hiện được yêu cầu.');
    return result;
}
async function copy(text, input) {
    try { if (!navigator.clipboard?.writeText) throw new Error(); await navigator.clipboard.writeText(text); return true; }
    catch {
        const field = input || document.createElement('textarea');
        if (!input) { field.value = text; document.querySelector('.ward-share-body')?.append(field); }
        field.focus(); field.select();
        try { if (document.execCommand('copy')) { if (!input) field.remove(); return true; } } catch { /* sélection manuelle */ }
        return false;
    }
}

export function openWardShareModal({ board, roomId = null, onBoardUpdated } = {}) {
    if (!board?.id) throw new Error('Thiếu khoa cần chia sẻ');
    const previousFocus = document.activeElement;
    const overlay = document.createElement('div'); overlay.className = 'ward-share-backdrop';
    overlay.innerHTML = '<section class="ward-share" role="dialog" aria-modal="true" aria-labelledby="ward-share-title"><header class="ward-share-header"><span class="ward-share-icon"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i></span><div><h2 id="ward-share-title" tabindex="-1">Chia sẻ</h2><p class="ward-share-name" data-title></p></div><button type="button" data-close aria-label="Đóng">×</button></header><div class="ward-share-body"><div data-scope class="wd-pills"></div><div data-preview></div><div class="wd-share-tabs" role="tablist" aria-label="Cách chia sẻ"><button type="button" role="tab" data-tab="public">Công khai</button><button type="button" role="tab" data-tab="links">Link riêng</button><button type="button" role="tab" data-tab="email">Theo email</button></div><div data-message role="status" aria-live="polite"></div><div data-content></div></div></section>';
    document.body.append(overlay);
    const content = overlay.querySelector('[data-content]'), message = overlay.querySelector('[data-message]'), scope = overlay.querySelector('[data-scope]');
    let selectedRoom = roomId != null, targetId, target, tab = 'public', generation = 0, busy = false, initialized = false;
    let autoTimer, autoPatch = null, autoQueue = Promise.resolve(), hours = 24, present = false, stopAuth = () => {};
    const close = () => { flushAuto(); generation++; stopAuth(); overlay.remove(); document.removeEventListener('keydown', keydown); previousFocus?.focus(); };
    const keydown = e => {
        if (e.key === 'Escape') { e.preventDefault(); close(); return; }
        if (e.key !== 'Tab') return;
        const items = [...overlay.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]')].filter(el => el.getClientRects().length);
        if (!items.length) { e.preventDefault(); return; }
        if (e.shiftKey && (document.activeElement === items[0] || !overlay.contains(document.activeElement))) { e.preventDefault(); items[items.length - 1].focus(); }
        else if (!e.shiftKey && (document.activeElement === items[items.length - 1] || !overlay.contains(document.activeElement))) { e.preventDefault(); items[0].focus(); }
    };
    document.addEventListener('keydown', keydown); overlay.querySelector('[data-close]').onclick = close;
    overlay.onclick = e => { if (e.target === overlay) close(); };
    const notice = (s, error = false) => { message.textContent = s; message.className = error ? 'ward-share-error' : 'ward-share-message'; };
    const task = async fn => {
        if (busy) return;
        const n = generation;
        busy = true;
        const controls = [...overlay.querySelectorAll('button:not([data-close]), input, select, textarea')];
        const states = controls.map(el => el.disabled);
        controls.forEach(el => { el.disabled = true; });
        notice('Đang xử lý…');
        try { await fn(); if (n === generation) notice('Đã cập nhật.'); }
        catch (e) {
            if (n === generation) {
                notice(e?.code === 'permission-denied' ? 'Tài khoản chưa có quyền lưu sơ đồ lên máy chủ.' : (e.message || 'Có lỗi xảy ra.'), true);
                const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Thử lại';
                retry.onclick = () => task(fn); message.append(' ', retry);
            }
        } finally {
            busy = false;
            controls.forEach((el, i) => { if (el.isConnected) el.disabled = states[i]; });
        }
    };
    const ensureTarget = async () => {
        if (initialized) return;
        const latest = getBoard(board.id); if (!latest) throw new Error('Không tìm thấy khoa');
        if (selectedRoom) await ensureRoomShareBoard(latest, roomId); else await pushBoardNow(latest);
        initialized = true;
    };
    const save = async patch => { await ensureTarget(); const latest = getBoard(targetId); if (typeof patch === 'function') patch = patch(latest || target); const updated = await updateBoardShare(targetId, patch); target = { ...target, ...updated }; onBoardUpdated?.(updated); };
    function flushAuto() {
        clearTimeout(autoTimer); autoTimer = null;
        if (!autoPatch) return autoQueue;
        const patch = autoPatch; autoPatch = null;
        autoQueue = autoQueue.catch(() => {}).then(async () => {
            await save(patch);
            if (overlay.isConnected) notice('Đã lưu quyền công khai.');
        }).catch(e => {
            if (!overlay.isConnected) return;
            notice(e.message || 'Không thể lưu quyền công khai.', true);
            const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Thử lại';
            retry.onclick = () => scheduleAuto({ ...patch, ...autoPatch }); message.append(' ', retry);
        });
        return autoQueue;
    }
    function scheduleAuto(patch) {
        autoPatch = { ...autoPatch, ...patch };
        clearTimeout(autoTimer); notice('Đang chờ lưu…');
        autoTimer = setTimeout(flushAuto, 400);
    }
    async function chooseScope(isRoom) {
        await flushAuto();
        const n = ++generation; selectedRoom = isRoom; targetId = null; target = {}; initialized = false;
        const room = board.rooms?.find(r => String(r.id) === String(roomId));
        const name = isRoom ? (room?.name || 'phòng') : (board.departmentName || board.title || 'khoa');
        const rooms = isRoom ? (room ? [room] : []) : (board.rooms || []).filter(r => r.kind !== 'sim_room');
        const beds = rooms.flatMap(r => r.beds || []);
        overlay.querySelector('[data-title]').textContent = name;
        overlay.querySelector('[data-title]').title = name;
        overlay.querySelector('[data-preview]').innerHTML = `<div class="ward-share-preview"><div><small>Người nhận sẽ thấy</small><br><strong>${esc(name)}</strong><p>${beds.length} giường / ${beds.filter(b => b.occupied).length} đang nằm</p></div><div class="ward-share-dots" aria-label="Chấm màu: nam xanh, nữ hồng, giường trống viền">${beds.slice(0, 24).map(b => `<span class="${!b.occupied ? 'empty' : b.gender === 'male' ? 'male' : b.gender === 'female' ? 'female' : 'other'}"></span>`).join('')}${beds.length > 24 ? `<small>+${beds.length - 24}</small>` : ''}</div><button type="button" class="ward-share-preview-open" data-preview-open disabled title="Bật công khai trước"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>Mở xem thử</button></div>`;
        scope.innerHTML = roomId == null ? '' : `<button class="wd-pill ${isRoom?'on':''}" data-room>Chỉ ${esc(board.rooms?.find(r => String(r.id) === String(roomId))?.name || 'phòng')}</button><button class="wd-pill ${!isRoom?'on':''}" data-board>Cả ${esc(board.departmentName || board.title || 'khoa')}</button>`;
        scope.querySelector('[data-room]')?.addEventListener('click', () => chooseScope(true)); scope.querySelector('[data-board]')?.addEventListener('click', () => chooseScope(false));
        content.innerHTML = '<div class="ward-share-loading" role="status">Đang tải trạng thái…</div>'; notice('');
        try {
            const id = isRoom ? `${board.id}__room__${roomId}` : board.id;
            const marked = Array.isArray(board.sharedRooms) ? board.sharedRooms.map(String).includes(String(roomId)) : !!board.sharedRooms?.[String(roomId)];
            const loaded = isRoom && marked && auth.currentUser ? await fetchBoardById(id) : null; if (n !== generation) return;
            targetId = id; target = isRoom ? (loaded || {}) : board; initialized = !!loaded; notice(''); render();
        } catch(e) { if (n === generation) { content.innerHTML = `<div class="ward-share-error">${esc(e?.code === 'permission-denied' ? 'Tài khoản chưa có quyền lưu sơ đồ lên máy chủ.' : (e.message || 'Không thể tải trạng thái.'))}${!auth.currentUser ? ' Vui lòng đăng nhập để chia sẻ.' : ''}</div><button type="button" data-retry>Thử lại</button>`; content.querySelector('[data-retry]').onclick = () => chooseScope(isRoom); } }
    }
    overlay.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; if (targetId) render(); });
    function render() {
        const preview = overlay.querySelector('[data-preview-open]');
        const tabs = overlay.querySelector('.wd-share-tabs');
        tabs.hidden = !auth.currentUser;
        if (!auth.currentUser) {
            preview.disabled = true;
            content.innerHTML = '<div class="ward-share-login"><i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i><p>Chia sẻ cần đăng nhập để lưu sơ đồ lên mạng</p><button type="button" class="ward-share-primary" data-login>Đăng nhập</button></div>';
            content.querySelector('[data-login]').onclick = () => requireLogin('Chia sẻ sơ đồ bệnh phòng');
            return;
        }
        preview.disabled = !target.isPublic; preview.title = target.isPublic ? '' : 'Bật công khai trước';
        preview.onclick = () => window.open(new URL('ward-view.html?id=' + encodeURIComponent(targetId), new URL('./', import.meta.url)).href, '_blank', 'noopener,noreferrer');
        overlay.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-selected', String(b.dataset.tab === tab)); });
        if (tab === 'public') renderPublic(); else if (tab === 'email') renderEmail(); else renderLinks();
    }
    function renderPublic() {
        const url = new URL('ward-view.html?id=' + encodeURIComponent(targetId), new URL('./', import.meta.url)).href;
        const presentUrl = `${url}&present=1`;
        const until = target.publicUntil?.toDate ? target.publicUntil.toDate() : target.publicUntil ? new Date(target.publicUntil) : null;
        if (until && !Number.isNaN(until.getTime())) {
            const remaining = Math.max(0, Math.ceil((until.getTime() - Date.now()) / 3600000));
            hours = [1, 12, 24, 168].find(value => value >= remaining) || 168;
        }
        content.innerHTML = `<div class="wd-stack"><div class="ward-share-toggle"><div><strong>Công khai: ${target.isPublic ? 'Đang bật' : 'Đang tắt'}</strong><p>${target.isPublic ? (target.publicUntil ? 'Hết hạn: ' + esc(new Date(target.publicUntil?.toDate ? target.publicUntil.toDate() : target.publicUntil).toLocaleString('vi-VN')) : 'Không hết hạn') : 'Ai có link có thể xem khi bật.'}</p></div><label class="ward-share-switch"><input type="checkbox" data-public ${target.isPublic?'checked':''} aria-label="Bật truy cập công khai"><span></span></label></div><div class="ward-share-settings"><strong>Hạn dùng</strong><div class="ward-share-expiry" role="group" aria-label="Hạn dùng">${[[1,'1 giờ'],[12,'12 giờ'],[24,'24 giờ'],[168,'7 ngày']].map(([value,label]) => `<button type="button" data-hours="${value}" aria-pressed="${hours === value}">${label}</button>`).join('')}</div><p data-expiry>Hết hạn sau ${hours === 168 ? '7 ngày' : hours + ' giờ'} khi bật hoặc đổi hạn.</p></div><label class="ward-share-link-label" for="ward-share-url">Link chia sẻ</label><div class="ward-share-link"><input id="ward-share-url" readonly value="${esc(url)}"><button type="button" class="ward-share-primary" data-copy><i class="fa-solid fa-copy" aria-hidden="true"></i><span>Sao chép</span></button></div><label class="ward-share-link-label" for="ward-share-present-url">Link trình chiếu (giao ban)</label><div class="ward-share-link ward-share-present-link"><input id="ward-share-present-url" readonly value="${esc(presentUrl)}"><button type="button" data-copy-present><i class="fa-solid fa-copy" aria-hidden="true"></i><span>Sao chép</span></button></div><p class="ward-share-present-note">Mở trên TV/máy chiếu, tự cập nhật</p><div class="ward-share-actions"><a href="${esc(url)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>Mở trang xem</a><button type="button" data-share><i class="fa-solid fa-share-nodes" aria-hidden="true"></i>Chia sẻ…</button><button type="button" data-png><i class="fa-solid fa-download" aria-hidden="true"></i>Tải mã QR</button></div><div class="ward-share-qr"><div class="wd-qr-box" data-qr></div><span>Quét mã để mở sơ đồ</span></div></div>`;
        const oldLink = content.querySelector('.ward-share-link');
        content.querySelector('label[for="ward-share-url"]').remove();
        content.querySelector('label[for="ward-share-present-url"]').remove();
        content.querySelector('.ward-share-present-link').remove();
        content.querySelector('.ward-share-present-note').remove();
        content.querySelector('[data-share]').remove();
        const linkSection = document.createElement('div');
        linkSection.className = 'ward-share-link-section';
        linkSection.innerHTML = `<div class="ward-share-link-mode" role="group" aria-label="Loại link"><button type="button" data-mode="view" aria-pressed="${!present}">Xem thường</button><button type="button" data-mode="present" aria-pressed="${present}">Trình chiếu</button></div><div class="ward-share-link"><input id="ward-share-url" aria-label="Link chia sẻ" readonly value="${esc(present ? presentUrl : url)}"><button type="button" class="ward-share-primary" data-copy><span>Sao chép</span></button><button type="button" class="ward-share-share-icon" data-share aria-label="Chia sẻ"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i></button></div>`;
        oldLink.replaceWith(linkSection);
        const preview = overlay.querySelector('[data-preview-open]');
        preview.disabled = !target.isPublic; preview.title = target.isPublic ? '' : 'Bật công khai trước';
        const privacy = document.createElement('div');
        if (target.isPublic && board.userId === auth.currentUser?.uid) {
            const permissions = document.createElement('div');
            permissions.className = 'ward-share-permissions';
            permissions.innerHTML = `<strong>Quyền với người có link</strong><div class="ward-share-segment" role="group" aria-label="Quyền với người có link"><button type="button" data-permission="view" aria-pressed="${!target.publicEdit}"><i class="fa-solid fa-eye"></i> Chỉ xem</button><button type="button" data-permission="edit" aria-pressed="${!!target.publicEdit}"><i class="fa-solid fa-pen"></i> Được chỉnh sửa</button></div><p>${target.publicEdit ? 'Người có link (đã đăng nhập) có thể chỉnh sửa' : 'Người có link có thể xem'}</p>`;
            content.querySelector('.ward-share-toggle').after(permissions);
            permissions.querySelectorAll('[data-permission]').forEach(button => button.onclick = () => {
                const edit = button.dataset.permission === 'edit';
                if (edit && !target.publicEdit && !window.confirm('Ai có link và đã đăng nhập đều sửa được bệnh nhân và giường. Bạn vẫn giữ quyền chia sẻ và xóa.')) return;
                task(async () => { await save({ publicEdit: edit }); renderPublic(); });
            });
        }
        privacy.className = 'ward-share-toggle';
        privacy.innerHTML = '<div><strong>Ẩn họ tên</strong><p>Viết tắt họ và tên đệm trên link công khai.</p></div><label class="ward-share-switch"><input type="checkbox" data-hide-names checked aria-label="Ẩn họ tên"><span></span></label>';
        const shareRoom = selectedRoom ? board.rooms?.find(r => String(r.id) === String(roomId)) : null;
        if (shareRoom) {
            content.querySelector('.ward-share-toggle').after(privacy);
            const hide = privacy.querySelector('[data-hide-names]');
            hide.checked = shareRoom.shareHideNames !== false;
            hide.onchange = () => { const checked = hide.checked; task(async () => { const latest = getBoard(board.id); if (!latest) throw new Error('Không tìm thấy khoa'); if (!latest.rooms?.some(r => String(r.id) === String(roomId))) throw new Error('Không tìm thấy phòng'); const next = saveBoard({ ...latest, rooms: latest.rooms.map(r => String(r.id) === String(roomId) ? { ...r, shareHideNames: checked } : r) }); if (initialized) await ensureRoomShareBoard(next, roomId); onBoardUpdated?.(next); }); };
        }
        qrInto(content.querySelector('[data-qr]'), url);
        const copyLink = async (value, field, button) => {
            const copied = await copy(value, field);
            if (copied) { const label = button.querySelector('span'); if (label) { label.textContent = '✓ Đã chép'; clearTimeout(button.copyTimer); button.copyTimer = setTimeout(() => { label.textContent = 'Sao chép'; }, 1500); } notice('Đã sao chép.'); }
            else notice('Không thể sao chép. Hãy chọn và sao chép link.', true);
        };
        content.querySelectorAll('[data-mode]').forEach(button => button.onclick = () => { present = button.dataset.mode === 'present'; content.querySelector('#ward-share-url').value = present ? presentUrl : url; content.querySelectorAll('[data-mode]').forEach(item => item.setAttribute('aria-pressed', String(item === button))); });
        content.querySelector('[data-copy]').onclick = e => copyLink(present ? presentUrl : url, content.querySelector('#ward-share-url'), e.currentTarget);
        content.querySelector('[data-share]').onclick = async e => {
            if (navigator.share) {
                try { await navigator.share({ title: overlay.querySelector('[data-title]').textContent, url: present ? presentUrl : url }); return; }
                catch (error) { if (error.name === 'AbortError') return; }
            }
            await copyLink(present ? presentUrl : url, content.querySelector('#ward-share-url'), content.querySelector('[data-copy]'));
        };
        content.querySelector('[data-png]').onclick = () => task(async () => { await ensureTarget(); const a = document.createElement('a'); a.href = await qrPng(url); a.download = 'so-do-benh-phong-qr.png'; a.click(); });
        const publicToggle = content.querySelector('[data-public]');
        if (target.isPublic && until && !Number.isNaN(until.getTime())) content.querySelector('[data-expiry]').textContent = `Hết hạn sau khoảng ${Math.max(0, Math.ceil((until.getTime() - Date.now()) / 3600000))} giờ.`;
        else if (target.isPublic && !until) content.querySelector('[data-expiry]').textContent = 'Link hiện không hết hạn. Chọn hạn để thay đổi.';
        const publicPatch = () => ({ isPublic:publicToggle.checked, publicUntil:publicToggle.checked ? new Date(Date.now()+hours*3600000) : null, ...(!publicToggle.checked ? { publicEdit:false } : {}), sharedBy:auth.currentUser?.displayName || auth.currentUser?.email || '' });
        publicToggle.onchange = () => { const patch = publicPatch(); scheduleAuto(patch); target = { ...target, ...patch }; renderPublic(); };
        content.querySelectorAll('[data-hours]').forEach(button => button.onclick = () => {
            hours = Number(button.dataset.hours);
            content.querySelectorAll('[data-hours]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
            content.querySelector('[data-expiry]').textContent = 'Hết hạn sau ' + (hours === 168 ? '7 ngày' : hours + ' giờ') + ' khi bật hoặc đổi hạn.';
            if (publicToggle.checked) scheduleAuto(publicPatch());
        });
    }
    function renderEmail() {
        const emails = Array.isArray(target.sharedWith) ? target.sharedWith : [], editors = Array.isArray(target.editors) ? target.editors : [];
        const avatar = email => { const value = String(email); const hash = [...value.toLowerCase()].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0); const initials = value.split('@')[0].split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map(part => [...part][0]).join('').toUpperCase(); return `<span class="ward-share-avatar" data-color="${hash % 5}" aria-hidden="true">${esc(initials || '?')}</span>`; };
        content.innerHTML = `<div class="wd-stack"><form data-add class="wd-row"><input type="email" required placeholder="Email" aria-label="Email"><select name="new-role" aria-label="Quyền"><option value="view">Xem</option><option value="edit">Sửa</option></select><button>Mời</button></form><div>${emails.length ? emails.map(e => `<div class="ward-share-member">${avatar(e)}<span class="ward-share-email" title="${esc(e)}">${esc(e)}</span><select data-role="${esc(e)}" aria-label="Vai trò của ${esc(e)}"><option value="view">Xem</option><option value="edit" ${editors.includes(e)?'selected':''}>Sửa</option></select><button type="button" data-remove="${esc(e)}" aria-label="Xóa ${esc(e)}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>`).join('') : '<p class="wd-muted">Chưa chia sẻ với email nào.</p>'}</div></div>`;
        content.querySelector('[data-add]').onsubmit = e => { e.preventDefault(); const email = e.currentTarget.querySelector('input').value.trim().toLowerCase(); const role = e.currentTarget.querySelector('[name="new-role"]').value; task(async () => { await save(current => { const list = current.sharedWith || [], edits = current.editors || []; if (list.some(x => String(x).toLowerCase() === email)) throw new Error('Đã có quyền'); return {sharedWith:[...list,email], editors:role === 'edit' ? [...new Set([...edits,email])] : edits, sharedBy:auth.currentUser?.displayName || auth.currentUser?.email || ''}; }); renderEmail(); }); };
        content.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => task(async () => {
            const email = b.dataset.remove, wasEditor = (target.editors || []).includes(email), removedFrom = targetId;
            await save(current => ({sharedWith:(current.sharedWith || []).filter(x=>x!==email),editors:(current.editors || []).filter(x=>x!==email)})); renderEmail();
            const undo = document.createElement('div'); undo.className = 'wd-item wd-row'; undo.append(document.createTextNode(`Đã xóa ${email}. `));
            const restore = document.createElement('button'); restore.type = 'button'; restore.textContent = 'Hoàn tác'; undo.append(restore); content.prepend(undo);
            const timer = setTimeout(() => undo.remove(), 5000);
            restore.onclick = () => task(async () => { if (targetId !== removedFrom) return; await save(current => ({ sharedWith:[...new Set([...(current.sharedWith || []), email])], editors:wasEditor ? [...new Set([...(current.editors || []), email])] : (current.editors || []) })); clearTimeout(timer); renderEmail(); });
        }));
        content.querySelectorAll('[data-role]').forEach(s => s.onchange = () => task(async () => { await save(current => ({editors:s.value==='edit' ? [...new Set([...(current.editors || []),s.dataset.role])] : (current.editors || []).filter(x=>x!==s.dataset.role)})); renderEmail(); }));
    }
    async function renderLinks() {
        const id = targetId, n = generation; content.innerHTML = '<p>Đang tải link…</p>';
        try {
            const result = await api('list',{kind:'ward',id}); if (n !== generation || tab !== 'links') return;
            content.innerHTML = `<div class="wd-stack"><form data-create class="wd-stack"><label>Tên người nhận / nhóm<input name="name" maxlength="80" required></label><label>Số suất<input name="uses" type="number" min="1" max="200" value="1" required></label><label>Hạn<select name="hours"><option value="24">24 giờ</option><option value="168">7 ngày</option><option value="720">30 ngày</option><option value="0">Vĩnh viễn</option></select></label><label class="wd-check"><input type="checkbox" name="group"> Link nhóm</label><label>Danh sách thành viên (mỗi dòng một người)<textarea name="members" rows="3"></textarea></label><button>Tạo link riêng</button></form><h3>Yêu cầu chờ</h3><div>${(result.requests||[]).map(r=>`<div class="wd-item"><b>${esc(r.name||r.email||'Người dùng')}</b> ${esc(r.email)}<p>${esc(r.message)}</p><div class="wd-row"><button data-approve="${esc(r.id)}">Duyệt</button><button data-deny="${esc(r.id)}">Từ chối</button></div></div>`).join('')||'<p>Không có yêu cầu chờ.</p>'}</div><h3>Link riêng</h3><div>${(result.links||[]).map(l=>`<div class="wd-item"><b>${esc(l.name||'Link riêng')}</b> · ${l.claims.length}/${l.maxUses} suất${l.group?' · Nhóm':''}<div class="wd-row"><button data-copy-link="${esc(l.token)}">Copy</button><button data-show-qr="${esc(l.token)}">QR</button><button data-revoke="${esc(l.token)}">Thu hồi</button></div><div data-qr-for="${esc(l.token)}"></div>${l.claims.map(c=>`<div class="wd-row"><span style="flex:1">${esc(c.who||c.name||c.email||c.label||'Thiết bị')}</span><button data-kick-token="${esc(l.token)}" data-uid="${esc(c.uid)}">Gỡ máy</button></div>`).join('')}</div>`).join('')||'<p>Chưa có link riêng.</p>'}</div></div>`;
            content.querySelector('[data-create]').onsubmit = e => { e.preventDefault(); const f = new FormData(e.currentTarget); task(async () => { await ensureTarget(); await api('create',{kind:'ward',id,name:f.get('name'),maxUses:Number(f.get('uses')),hours:Number(f.get('hours')),group:f.has('group'),members:String(f.get('members')).split(/[\n,;]+/).map(s=>s.trim()).filter(Boolean)}); await renderLinks(); }); };
            content.querySelectorAll('[data-approve],[data-deny]').forEach(b=>b.onclick=()=>task(async()=>{ await api(b.dataset.approve?'approve':'deny',{id:b.dataset.approve||b.dataset.deny}); await renderLinks(); }));
            content.querySelectorAll('[data-revoke]').forEach(b=>b.onclick=()=>{ if(confirm('Thu hồi link này?')) task(async()=>{ await api('revoke',{token:b.dataset.revoke}); await renderLinks(); }); });
            content.querySelectorAll('[data-kick-token]').forEach(b=>b.onclick=()=>{ if(confirm('Gỡ thiết bị này?')) task(async()=>{ await api('kick',{token:b.dataset.kickToken,uid:b.dataset.uid}); await renderLinks(); }); });
            content.querySelectorAll('[data-copy-link]').forEach(b=>b.onclick=async()=>{ const copied = await copy(privateUrl(b.dataset.copyLink)); if (copied) { b.textContent = 'Đã sao chép'; notice('Đã sao chép.'); } else notice('Hãy chọn và sao chép link.', true); });
            content.querySelectorAll('[data-show-qr]').forEach(b=>b.onclick=()=>{ const box = b.parentElement.nextElementSibling; box.className='wd-qr-box'; qrInto(box,privateUrl(b.dataset.showQr)); });
        } catch(e) { if (n === generation && tab === 'links') { content.innerHTML = `<p class="wd-error">${esc(e.message)}</p><button data-retry>Thử lại</button>`; content.querySelector('[data-retry]')?.addEventListener('click',renderLinks); } }
    }
    stopAuth = onSessionUser(() => { if (auth.currentUser && overlay.isConnected && targetId) chooseScope(selectedRoom); });
    chooseScope(selectedRoom); overlay.querySelector('#ward-share-title').focus();
}
