import { DECOR_KINDS } from '../medical-record/ward-logic.js';

const cssUrl = new URL('./ward-editor-toolbar.css', import.meta.url).href;
if (typeof document !== 'undefined' && !document.querySelector(`link[href="${cssUrl}"]`)) {
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = cssUrl; document.head.appendChild(link);
}

const decorIcons = { aisle: 'fa-shoe-prints', desk: 'fa-table', cabinet: 'fa-box-archive', sink: 'fa-sink', door: 'fa-door-open', window: 'fa-window-maximize', pillar: 'fa-grip-lines-vertical' };
export const EDITOR_ACTIONS = [
    { id: 'tool-select', label: 'Chọn', icon: 'fa-arrow-pointer', group: 'beds', keys: 'V' },
    { id: 'tool-bed', label: 'Thêm giường', icon: 'fa-bed-pulse', group: 'beds', keys: 'B' },
    { id: 'tool-erase', label: 'Tẩy', icon: 'fa-eraser', group: 'decor', keys: 'E' },
    ...DECOR_KINDS.map(({ key, label }) => ({ id: `tool-decor:${key}`, label, icon: decorIcons[key], group: 'decor' })),
    { id: 'undo', label: 'Hoàn tác', icon: 'fa-rotate-left', group: 'history', keys: 'Ctrl+Z' },
    { id: 'redo', label: 'Làm lại', icon: 'fa-rotate-right', group: 'history', keys: 'Ctrl+Y' },
    { id: 'duplicate', label: 'Nhân bản', icon: 'fa-copy', group: 'selection', keys: 'Ctrl+D' },
    { id: 'delete', label: 'Xoá', icon: 'fa-trash', group: 'selection', keys: 'Delete' },
    { id: 'rotate', label: 'Xoay', icon: 'fa-arrows-rotate', group: 'selection', keys: 'R' },
    { id: 'size', label: 'Đổi cỡ', icon: 'fa-expand', group: 'selection' },
    { id: 'align-left', label: 'Căn trái', icon: 'fa-align-left', group: 'selection' },
    { id: 'align-right', label: 'Căn phải', icon: 'fa-align-right', group: 'selection' },
    { id: 'align-top', label: 'Căn trên', icon: 'fa-arrow-up-wide-short', group: 'selection' },
    { id: 'align-bottom', label: 'Căn dưới', icon: 'fa-arrow-down-wide-short', group: 'selection' },
    { id: 'mirror-h', label: 'Lật ngang', icon: 'fa-arrows-left-right', group: 'room' },
    { id: 'mirror-v', label: 'Lật dọc', icon: 'fa-arrows-up-down', group: 'room' },
    { id: 'rotate-room', label: 'Xoay phòng', icon: 'fa-rotate', group: 'room' },
    { id: 'compact', label: 'Thu gọn', icon: 'fa-compress', group: 'room' },
    { id: 'renumber', label: 'Đánh số lại', icon: 'fa-list-ol', group: 'room' },
    { id: 'auto-name', label: 'Đặt tên tự động', icon: 'fa-arrow-down-1-9', group: 'beds' },
    { id: 'templates', label: 'Mẫu bố cục', icon: 'fa-table-cells-large', group: 'beds' },
    { id: 'copy-layout', label: 'Chép bố cục sang phòng…', icon: 'fa-copy', group: 'more' },
    { id: 'zoom-in', label: 'Phóng to', icon: 'fa-magnifying-glass-plus', group: 'zoom', keys: '+' },
    { id: 'zoom-out', label: 'Thu nhỏ', icon: 'fa-magnifying-glass-minus', group: 'zoom', keys: '-' },
    { id: 'fit', label: 'Vừa màn hình', icon: 'fa-maximize', group: 'zoom' },
    { id: 'rulers', label: 'Thước', icon: 'fa-ruler-combined', group: 'room' },
    { id: 'fullscreen', label: 'Toàn màn hình', icon: 'fa-up-right-and-down-left-from-center', group: 'more' },
    { id: 'help', label: 'Trợ giúp phím tắt', icon: 'fa-keyboard', group: 'more', keys: '?' },
    { id: 'tour', label: 'Xem lại hướng dẫn', icon: 'fa-circle-question', group: 'more' },
    { id: 'history', label: 'Lịch sử thao tác', icon: 'fa-clock-rotate-left', group: 'more' },
    { id: 'palette', label: 'Tìm lệnh', icon: 'fa-magnifying-glass', group: 'common', keys: 'Ctrl+K' },
    { id: 'view-table', label: 'Bảng', icon: 'fa-table-list', group: 'view' },
    { id: 'view-map', label: 'Bản đồ', icon: 'fa-map', group: 'view' },
    { id: 'inspector', label: 'Bảng thuộc tính', icon: 'fa-sliders', group: 'more' },
    { id: 'bed-add', label: 'Tăng số giường', icon: 'fa-plus', group: 'beds' },
    { id: 'bed-remove', label: 'Giảm số giường', icon: 'fa-minus', group: 'beds' },
    { id: 'bed-count-apply', label: 'Đổi số giường', icon: 'fa-bed-pulse', group: 'beds' },
].map(action => ({ ...action, icon: `fa-solid ${action.icon}` }));
const actions = new Map(EDITOR_ACTIONS.map(action => [action.id, action]));
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = name => `<i class="${esc(name.startsWith('fa-solid ') ? name : `fa-solid ${name}`)}" aria-hidden="true"></i>`;
function button(id, { active = false, disabled = false, iconOnly = false } = {}) {
    const action = actions.get(id);
    const title = action.label + (action.keys ? ` (${action.keys})` : '');
    return `<button type="button" class="wd-tb-button${active ? ' is-active' : ''}${iconOnly ? ' wd-tb-icon' : ''}" data-ed-action="${esc(id)}" title="${esc(title)}" aria-label="${esc(title)}"${active ? ' aria-pressed="true"' : ''}${disabled ? ' disabled' : ''}>${icon(action.icon)}<span class="wd-tb-label">${esc(action.label)}</span></button>`;
}

export function renderToolbar({ tool = 'select', canUndo = false, canRedo = false, bedCount = 0, view = 'map', roomPanel = false, zoom = 1 } = {}) {
    const isTool = id => tool === id || tool === id.replace(/^tool-/, '') || (id.startsWith('tool-decor:') && tool === id.slice(11));
    const decor = DECOR_KINDS.find(({ key }) => isTool(`tool-decor:${key}`));
    const top = `<nav class="wd-tb-top" aria-label="Công cụ phòng"><div class="wd-tb-rooms-slot"></div><div class="wd-tb-right"><span class="wd-tb-views" data-tour="views">${button('view-map', { active: view === 'map' })}${button('view-table', { active: view === 'table' })}</span><span class="wd-tb-history">${button('undo', { disabled: !canUndo, iconOnly: true })}${button('redo', { disabled: !canRedo, iconOnly: true })}</span><button type="button" class="wd-tb-button wd-tb-room${roomPanel ? ' is-active' : ''}" data-tour="roompanel" data-ed-action="inspector" aria-label="Phòng" aria-pressed="${roomPanel}" title="Phòng">${icon('fa-sliders')}<span class="wd-tb-label">Phòng</span></button><details class="wd-tb-menu"><summary title="Thêm công cụ" aria-label="Thêm công cụ">${icon('fa-ellipsis')}</summary><div class="wd-tb-menu-content">${['copy-layout', 'palette', 'fullscreen', 'help', 'history', 'tour', 'rulers'].map(id => button(id)).join('')}</div></details></div></nav>`;
    const dock = `<nav class="wd-tb-dock" data-tour="dock" aria-label="Công cụ canvas">${button('tool-select', { active: isTool('tool-select') })}${button('tool-bed', { active: isTool('tool-bed') })}<details class="wd-tb-decor"><summary class="${decor ? 'is-active' : ''}" title="Nội thất" aria-label="Nội thất">${icon(decor ? decorIcons[decor.key] : 'fa-couch')}<span class="wd-tb-label">Nội thất</span>${icon('fa-chevron-down')}</summary><div class="wd-tb-decor-panel">${DECOR_KINDS.map(({ key }) => button(`tool-decor:${key}`, { active: isTool(`tool-decor:${key}`) })).join('')}</div></details>${button('tool-erase', { active: isTool('tool-erase'), iconOnly: true })}<span class="wd-tb-divider"></span><details class="wd-tb-count"><summary aria-label="Số giường" title="Số giường">${icon('fa-bed')}<span class="wd-tb-label">${esc(bedCount)} giường</span>${icon('fa-chevron-down')}</summary><div class="wd-tb-count-panel"><div class="wd-tb-count-stepper"><button type="button" data-count-step="-1" aria-label="Giảm số giường">−</button><span data-ed-count-value>${esc(bedCount)}</span><button type="button" data-count-step="1" aria-label="Tăng số giường">+</button></div><label for="wd-bed-count-range">Số giường: <output data-ed-count-out>${esc(bedCount)}</output></label><input id="wd-bed-count-range" type="range" min="0" max="144" data-ed-count-range value="${esc(bedCount)}"><fieldset><label><input type="radio" name="wd-count-mode" data-ed-count-mode value="fill" checked> Thêm vào chỗ trống</label><label><input type="radio" name="wd-count-mode" data-ed-count-mode value="reflow"> Xếp lại theo mẫu</label></fieldset>${button('bed-count-apply')}</div></details>${button('templates')}${button('auto-name', { iconOnly: true })}</nav>`;
    return { top: top.replace('<div class="wd-tb-rooms-slot"></div>', '').replace('</nav>', '<span class="wd-tb-end"><span class="wd-ed-save" aria-live="polite"></span><button type="button" class="wd-tb-done" data-action="view-beds" aria-label="Xong" title="Xong"><i class="fa-solid fa-check" aria-hidden="true"></i><span class="wd-tb-label">Xong</span></button></span></nav>'), dock: dock.replace('</nav>', `<span class="wd-tb-divider"></span><div data-zoom>${renderZoomCluster(zoom)}</div></nav>`) };
}

export function renderZoomCluster(zoom) {
    const percent = Number.isFinite(Number(zoom)) ? Math.round(Number(zoom) * 100) : 100;
    return `<div class="wd-tb-zoom" aria-label="Thu phóng">${button('zoom-out', { iconOnly: true })}<span>${esc(percent)}%</span>${button('zoom-in', { iconOnly: true })}<button type="button" class="wd-tb-button wd-tb-fit" data-ed-action="fit" title="Vừa khung" aria-label="Vừa khung">Vừa</button></div>`;
}
