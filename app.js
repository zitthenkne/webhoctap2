// File: app.js
// Shell App - Entry point chính của trang Dashboard
// Điều phối SPA tab navigation, quản lý Auth state và kết nối các module chức năng

import { auth, db } from './core/firebase-init.js';
import { onSessionUser, sendVerifyMail, sendResetMail, authErrorVi } from './core/auth-session.js';
import { markFreshLogin, clearFreshLogin, isExemptUser, approveAccount } from './core/device-limit.js';
import { openGoogle, resumeGoogle, isCancelled } from './core/google-signin.js';
import { onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, getAdditionalUserInfo } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import { doc, setDoc } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { emailForName, claimName } from './core/usernames.js';
import { showToast } from './core/utils.js';
import { requireFeature } from './core/features.js';

// Import các Module chức năng
import { parseFile, downloadTemplate } from './core/file-parser.js';
import { autofixQuestions } from './core/quiz-autofix.js';
import { renderAutofixReport } from './core/quiz-autofix-report.js';
import { loadAndDisplayStats, loadMarkedNotedQuizzes, initGpaCalculator, calculateGPA } from './features/profile/stats-service.js';
import { initDashboardUI } from './core/dashboard-ui.js';
import { openRoomsHub, closeRoomsHub } from './features/study-room/rooms-hub.js';
import {
    loadAndDisplayLibrary,
    saveAndStartQuiz,
    saveOnly,
    handleLibrarySearch,
    deleteQuizSet,
    editQuizSetTitle,
    openFolderModal,
    closeFolderModal,
    saveFolder,
    selectFolderIcon,
    setCustomFolderIcon,
    selectFolderColor,
    setCustomFolderColor,
    closeMoveQuizModal,
    exitSelectionMode,
    selectAllInView,
    deselectAllInView,
    closeShareQuizModal,
    setQuestions,
    setCurrentQuizTitle,
    getIsSelectionMode,
    setIsSelectionMode,
    setSelectedQuizIds,
    setLibraryLayoutMode,
    getLibraryLayoutMode,
    getLibraryGridCols,
    setLibraryGridCols,
    getFolderGridCols,
    setFolderGridCols,
    getFolderSortMode,
    setFolderSortMode,
    setFolderSearchTerm,
    getLibrarySortMode,
    setLibrarySortMode,
    getLibraryFilterMode,
    setLibraryFilterMode,
    updateLayoutButtons,
    renderLibrary,
    getUserQuizSets,
    getCurrentLibraryPage,
    initLibraryAutoSync,
    forceReloadLibrary,
    initDragAndDropBreadcrumb,
    initFolderTree,
    toggleFolderLayout,
    handleBulkMove,
    handleBulkDelete,
    handleBulkShare,
    updateBulkActionsToolbar,
    downloadWholeLibraryOffline
} from './features/quiz/quiz-library-controller.js';

// --- Khai báo DOM Elements ---
const menuToggleBtn = document.getElementById('menu-toggle-btn');
const sidebar = document.getElementById('sidebar');
const pageTitle = document.getElementById('pageTitle');
const userMenuButton = document.getElementById('user-menu-button');
const userName = document.getElementById('user-name');
const userAvatar = document.getElementById('user-avatar');
const userNameSidebar = document.getElementById('user-name-sidebar');
const userAvatarSidebar = document.getElementById('user-avatar-sidebar');
const userAvatarMobile = document.getElementById('user-avatar-mobile');
const authModal = document.getElementById('authModal');
const closeModalBtn = document.getElementById('closeModalBtn');
const loginBtn = document.getElementById('loginBtn');
const signupBtn = document.getElementById('signupBtn');
const uploadArea = document.getElementById('upload-area');
const fileInput = document.getElementById('fileInput');
const fileInfo = document.getElementById('fileInfo');
const fileNameElem = document.getElementById('fileName');
const processBtn = document.getElementById('processBtn');
const contentPanels = document.querySelectorAll('.content-panel');
const navLinks = document.querySelectorAll('.nav-link');
const saveBtnPreQuiz = document.getElementById('saveBtn-preQuiz');
const questionCountInfo = document.getElementById('question-count-info');
const selectCreateQuizBtn = document.getElementById('selectCreateQuiz');
const selectGpaCalculatorBtn = document.getElementById('selectGpaCalculator');
const selectStudyRoomBtn = document.getElementById('selectStudyRoom');
const calculateGpaBtn = document.getElementById('calculate-gpa-btn');
const downloadTemplateBtn = document.getElementById('download-template-btn');

// --- HÀM ĐIỀU PHỐI TAB (SPA) ---
// fromHistory: gọi từ nút Back/Forward → không đẩy thêm mục lịch sử
// Chuyển tab kiểu iOS: tab nằm bên phải thì trượt vào từ phải, bên trái thì từ trái; vệt đánh dấu và biểu tượng chạy theo.
const TAB_SPRING = CSS.supports('transition-timing-function', 'linear(0, 1)') ? 'linear(0, 0.078, 0.249, 0.444, 0.624, 0.77, 0.879, 0.952, 0.997, 1.021, 1.03, 1.031, 1.027, 1.021, 1.015, 1.01, 1.006, 1.003, 1.001, 1, 0.999, 0.999, 0.999, 0.999, 0.999, 1, 1)' : 'cubic-bezier(0.2, 0.9, 0.3, 1)';
function slideTab(fromId, targetPanel) {
    if (!fromId || fromId === targetPanel.id || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const bar = [...document.querySelectorAll('#tabbar .nav-link')];
    const at = (id) => { const i = bar.findIndex((l) => l.dataset.target === id); return i < 0 ? bar.length : i; }; // tab không có trên thanh: coi như ở ngoài cùng bên phải
    const dir = at(targetPanel.id) >= at(fromId) ? 1 : -1;
    targetPanel.animate([{ opacity: 0, transform: `translateX(${dir * 56}px) scale(0.98)` }, { opacity: 1, offset: 0.35 }, { opacity: 1, transform: 'none' }], { duration: 520, easing: TAB_SPRING });
    const from = bar[at(fromId)], to = bar[at(targetPanel.id)];
    if (!to?.offsetWidth) return; // màn rộng: thanh tab dưới đang ẩn
    if (from) to.animate([{ transform: `translateX(${from.offsetLeft - to.offsetLeft}px)` }, { transform: 'none' }], { duration: 480, easing: TAB_SPRING, pseudoElement: '::before' });
    to.querySelector('i')?.animate([{ scale: '0.7' }, { scale: '1' }], { duration: 560, easing: TAB_SPRING });
}

function showContent(targetId, title = 'Dashboard', { fromHistory = false } = {}) {
    const fromId = [...contentPanels].find((panel) => !panel.classList.contains('hidden'))?.id;
    contentPanels.forEach(panel => panel.classList.add('hidden'));
    // Tô mọi lối tắt trỏ tới tab này (thanh bên + thanh tab dưới), bỏ tô phần còn lại
    navLinks.forEach(link => {
        const on = link.getAttribute('data-target') === targetId;
        link.classList.toggle('is-active', on);
        if (on) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    });

    const targetPanel = document.getElementById(targetId);
    if (targetPanel) {
        targetPanel.classList.remove('hidden');
        slideTab(fromId, targetPanel);
    }

    // Ghi tab vào URL (#libraryContent…): F5 mở lại đúng tab, Back trên điện thoại về tab trước
    // thay vì thoát app. Trang chủ = URL gọn không hash.
    if (!fromHistory) {
        const hash = targetId === 'dashboardContent' ? '' : '#' + targetId;
        if (location.hash !== hash) history.pushState(null, '', hash || location.pathname + location.search);
    }
    if (pageTitle) {
        pageTitle.textContent = title;
    }
    if (window.innerWidth < 768 && sidebar) {
        // Đóng sidebar bằng cách trượt ra (KHÔNG dùng 'hidden'/display:none,
        // vì khi đó nút hamburger gỡ '-translate-x-full' sẽ không hiện lại được sidebar)
        sidebar.classList.add('-translate-x-full');
        const sidebarOverlay = document.getElementById('sidebar-overlay');
        if (sidebarOverlay) sidebarOverlay.classList.add('hidden', 'opacity-0');
    }
    
    // Điều phối hành động tương ứng cho từng tab
    if (targetId === 'libraryContent') {
        loadAndDisplayLibrary();
    }
    if (targetId === 'statsContent') {
        loadAndDisplayStats();
    }
    if (targetId === 'gpaCalculatorContent') initGpaCalculator();
    // Khu phòng học nghe Firestore theo thời gian thực → rời tab thì đóng listener cho nhẹ
    if (targetId === 'myStudyRoomsContent') openRoomsHub();
    else closeRoomsHub();
}

// Nhãn tab: data-title nếu có, không thì chữ của lối tắt
function navTitle(link) {
    return link.dataset.title || (link.querySelector('.sb-text') || link.querySelector('span')).textContent.trim();
}

// Back / Forward giữa các tab. Bỏ qua mục lịch sử của hoạt ảnh mở bộ đề (quiz-launch-transition.js).
window.addEventListener('popstate', (e) => {
    if (e.state && e.state.quizLaunch) return;
    const id = location.hash.slice(1) || 'dashboardContent';
    const panel = document.getElementById(id);
    if (!panel || !panel.classList.contains('content-panel') || !panel.classList.contains('hidden')) return;
    const link = document.querySelector(`.nav-link[data-target="${id}"]`);
    showContent(id, link ? navTitle(link) : 'Trang chủ', { fromHistory: true });
});

// --- QUẢN LÝ THÀNH VIÊN & AUTH STATE ---
onSessionUser(user => {
    // Có tên + là phiên Firebase thật (không phải danh tính lưu máy lúc offline) → bảo đảm gõ tên này ở ô đăng nhập là vào được (1 lần ghi/máy/tên)
    if (user && user.displayName && typeof user.getIdToken === 'function' && navigator.onLine) claimName(user, user.displayName);
    if (user) {
        const displayName = user.displayName || user.email.split('@')[0];
        const avatarUrl = `https://ui-avatars.com/api/?name=${encodeURIComponent(displayName)}&background=FF69B4&color=fff`;
        if (userName) userName.textContent = displayName;
        if (userAvatar) userAvatar.src = avatarUrl;
        if (userNameSidebar) userNameSidebar.textContent = displayName;
        if (userAvatarSidebar) userAvatarSidebar.src = avatarUrl;
        if (userAvatarMobile) userAvatarMobile.src = avatarUrl;
    } else {
        if (userName) userName.textContent = 'Khách';
        if (userAvatar) userAvatar.src = `https://ui-avatars.com/api/?name=?&background=D8BFD8&color=fff`;
        if (userNameSidebar) userNameSidebar.textContent = 'Khách';
        if (userAvatarSidebar) userAvatarSidebar.src = `https://ui-avatars.com/api/?name=?&background=D8BFD8&color=fff`;
        if (userAvatarMobile) userAvatarMobile.src = `https://ui-avatars.com/api/?name=?&background=D8BFD8&color=fff`;
    }
    // Bấm cụm người dùng (khung tên+avatar ở đầu trang, khối trong thanh bên, avatar thanh trên điện thoại):
    // đã đăng nhập → trang hồ sơ (sửa thông tin, đăng xuất ở đó); khách → hộp đăng nhập.
    // Tra theo id mỗi lần vì index-user-avatar.js có thể đã thay <img> bằng <div>.
    const onChip = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (user) window.location.href = 'features/profile/profile.html';
        else window.openAuthModal();
    };
    ['user-menu-button', 'sb-user', 'user-avatar-mobile'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.style.cursor = 'pointer';
        el.title = user ? 'Hồ sơ cá nhân' : 'Đăng nhập';
        el.onclick = onChip;
    });
    const sbSub = document.querySelector('#sb-user .sb-user-sub');
    if (sbSub) sbSub.textContent = user ? 'Hồ sơ cá nhân' : 'Bấm để đăng nhập';
});


window.toggleAuthModal = toggleAuthModal;
function toggleAuthModal() { 
    if (authModal) authModal.classList.toggle('hidden'); 
}

// core/require-login.js gọi vào đây khi khách bấm một tính năng bị khoá.
window.openAuthModal = function (feature) {
    const sub = document.getElementById('auth-subtitle');
    if (sub && feature) sub.textContent = feature + ' cần tài khoản — đăng nhập để mở khoá 🔒';
    if (authModal) authModal.classList.remove('hidden');
    document.getElementById('googleLoginBtn')?.focus();      // chỉ đăng nhập bằng Google (ô email nằm trong mục "tài khoản cũ")
};

// Sau khi đăng nhập xong thì quay lại đúng trang đã bị chặn (?next=...).
function goNextAfterLogin() {
    const next = new URLSearchParams(location.search).get('next');
    if (!next) return false;
    // Chỉ nhận đường dẫn cùng nguồn, tránh bị lợi dụng để chuyển hướng ra ngoài
    try {
        const url = new URL(next, location.href);
        if (url.origin !== location.origin) return false;
        location.href = url.href;
        return true;
    } catch (e) { return false; }
}


async function handleLogin() {
    const identifier = document.getElementById('emailInput').value.trim();
    const password = document.getElementById('passwordInput').value;
    if (!identifier || !password) return showToast('Vui lòng nhập đủ thông tin.', 'warning');
    let email = identifier;
    // Nhập tên người dùng thay vì email: tra bảng usernames lấy email tương ứng (core/usernames.js)
    if (!identifier.includes('@')) {
        try {
            email = await emailForName(identifier);
            if (!email) {
                return showToast('Chưa có tài khoản nào dùng tên "' + identifier + '". Hãy đăng nhập bằng email — lần sau gõ tên là vào được.', 'error');
            }
        } catch (error) {
            return showToast('Không tra cứu được tên người dùng: ' + error.message, 'error');
        }
    }
    try {
        // Tài khoản CŨ (email + mật khẩu): đăng nhập xong core/google-gate.js phủ màn hình bắt gắn Google — web chỉ nhận phiên Google
        markFreshLogin();
        const cred = await signInWithEmailAndPassword(auth, email, password);
        toggleAuthModal();
        if (await isExemptUser(cred.user)) {
            if (goNextAfterLogin()) return;
            showToast('Đăng nhập thành công!', 'success');
        } else {
            showToast('Đăng nhập thành công — bước cuối: gắn Gmail của bạn (chỉ một lần).', 'success', 5000);
        }
    } catch (error) {
        clearFreshLogin();
        // Tài khoản tạo bằng Google không có mật khẩu → Firebase chỉ báo "sai thông tin"; nhắc lối đúng (hoặc đặt mật khẩu qua "Quên mật khẩu?")
        const hint = error?.code === 'auth/invalid-credential' ? ' Nếu bạn từng vào bằng Google, bấm "Tiếp tục với Google".' : '';
        showToast('Đăng nhập thất bại: ' + authErrorVi(error) + hint, 'error', hint ? 6000 : undefined);
    }
}

// Quên mật khẩu: lấy email (hoặc tên → email) đang gõ ở ô đăng nhập, gửi mail đặt lại của Firebase.
async function handleForgotPassword() {
    const identifier = document.getElementById('emailInput').value.trim();
    if (!identifier) {
        document.getElementById('emailInput')?.focus();
        return showToast('Nhập email (hoặc tên người dùng) vào ô trên rồi bấm lại "Quên mật khẩu".', 'info');
    }
    try {
        const email = identifier.includes('@') ? identifier : await emailForName(identifier);
        if (!email) return showToast('Chưa có tài khoản nào dùng tên "' + identifier + '". Hãy nhập email.', 'error');
        await sendResetMail(email);
        showToast('Đã gửi mail đặt lại mật khẩu (nếu email có tài khoản). Kiểm tra cả hộp thư rác nhé.', 'success', 6000);
    } catch (error) {
        showToast('Không gửi được mail: ' + authErrorVi(error), 'error');
    }
}

// SHA-256 → hex. Dùng để so mã với hash lưu trên Firestore (không để plaintext trong code).
async function sha256Hex(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// ---------- TẠO TÀI KHOẢN: MẬT KHẨU WEB (kiểm thật ở MÁY CHỦ — api/signup.js) ----------
// Mã băm dưới đây chỉ để báo ngay "đúng/sai" khi đang gõ (đỡ phải mở popup Google mới biết sai). Quyết định thật nằm ở máy chủ:
// đúng mật khẩu web thì máy chủ gắn claim `approved`; firestore.rules (approved()) chỉ cho tài khoản đã duyệt tạo bộ đề / thư mục…
// → sửa biến trong DevTools cũng vô ích. Phím tắt bí mật của chủ web gửi lên máy chủ kiểm tương tự.
const SIGNUP_CODE_HASH = '5e0d128731e26b9befa3ea41f7b40422e916c87b6cac4c542af1adf331875be2';
const SIGNUP_KEYS_HASH = '955bcbc1a840e0548bf80d0b679629c84619310a8147235bbda1e3eb2fe2bc10';
let unlockKeys = '';            // chuỗi phím tắt bí mật đã bấm đúng (gửi máy chủ thay cho mật khẩu web)
let secretKeys = [];
let codeLooksRight = false;     // ô mật khẩu web khớp mã băm (chỉ để bật nút — máy chủ kiểm lại)
document.addEventListener('keydown', async (e) => {
    if (!e.key) return;
    secretKeys = [...secretKeys, e.key.toLowerCase()].slice(-3);
    if (secretKeys.length < 3 || await sha256Hex(secretKeys.join()) !== SIGNUP_KEYS_HASH) return;
    const t = e.target;
    // gõ phím trong ô nhập thì bỏ 2 ký tự vừa lọt vào
    if ((t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && t.value.toLowerCase().endsWith('zt')) t.value = t.value.slice(0, -2);
    unlockKeys = secretKeys.join();
    setSignupStatus('ok', 'Đã mở khóa bằng phím tắt — chọn Gmail để tạo tài khoản.');
    syncSignupGate();
});

const isSignupMode = () => authModal?.dataset.mode === 'signup';
function setSignupStatus(kind, text) {
    const st = document.getElementById('signupCodeStatus');
    const field = document.getElementById('signupCodeInput')?.closest('.am-field');
    if (st) { st.textContent = text; st.className = 'am-status' + (kind ? ' is-' + kind : ''); }
    if (field) { field.classList.toggle('is-ok', kind === 'ok'); field.classList.toggle('is-bad', kind === 'bad'); }
}
/** Tab "Tạo tài khoản": nút Google chỉ bật khi mật khẩu web có vẻ đúng (hoặc đã mở khóa bằng phím tắt). */
function syncSignupGate() {
    const btn = document.getElementById('googleLoginBtn');
    if (btn) btn.disabled = isSignupMode() && !codeLooksRight && !unlockKeys;
}
window.syncSignupGate = syncSignupGate;

let codeCheckTimer = 0;
function onSignupCodeInput() {
    clearTimeout(codeCheckTimer);
    const v = (document.getElementById('signupCodeInput')?.value || '').trim();
    codeLooksRight = false;
    syncSignupGate();
    if (!v) return setSignupStatus('', unlockKeys ? 'Đã mở khóa bằng phím tắt.' : 'Chưa có mật khẩu web thì không tạo được tài khoản mới.');
    codeCheckTimer = setTimeout(async () => {
        codeLooksRight = (await sha256Hex(v)) === SIGNUP_CODE_HASH;
        setSignupStatus(codeLooksRight ? 'ok' : 'bad', codeLooksRight ? 'Mật khẩu web đúng — bấm nút Google bên dưới.' : 'Mật khẩu web chưa đúng.');
        syncSignupGate();
    }, 250);
}

/** Bí mật gửi máy chủ để duyệt tài khoản mới: mật khẩu web, hoặc phím tắt. null = chưa có gì. */
function signupSecret() {
    const code = (document.getElementById('signupCodeInput')?.value || '').trim();
    if (code && codeLooksRight) return { code };
    if (unlockKeys) return { keys: unlockKeys };          // đã mở khóa bằng phím tắt: dùng nó dù ô mật khẩu còn gõ dở
    if (code) return { code };
    return null;
}

// ĐĂNG NHẬP / TẠO TÀI KHOẢN BẰNG GOOGLE (tài khoản Google đang đăng nhập trên trình duyệt hiện ngay trong cửa sổ chọn).
// Popup hay chuyển trang: core/google-signin.js (chế độ app thì chuyển trang → quay về, DOMContentLoaded gọi resumeGoogle('login') làm nốt).
// Gmail CHƯA có tài khoản: phải có mật khẩu web → máy chủ duyệt (api/signup.js); không có / sai / máy chủ lỗi → xóa ngay tài khoản vừa tạo.
// (Email đã có tài khoản mật khẩu thì Firebase gộp vào tài khoản đó — vẫn là cùng uid, dữ liệu cũ giữ nguyên.)
let googleBusy = false;
async function handleGoogleLogin() {
    if (googleBusy) return;
    const btn = document.getElementById('googleLoginBtn');
    // Đọc bí mật TRƯỚC khi mở popup: hỏi sau khi popup đóng thì đã lỡ tạo tài khoản.
    const secret = signupSecret();
    if (isSignupMode() && !secret) {
        setSignupStatus('bad', 'Nhập mật khẩu web trước đã.');
        document.getElementById('signupCodeInput')?.focus();
        return;
    }
    googleBusy = true;
    btn?.classList.add('is-busy');
    try {
        markFreshLogin();
        // Chế độ app: bí mật đi kèm qua lần chuyển trang (sessionStorage của tab, resumeGoogle xóa ngay khi quay về)
        await afterGoogleLogin(await openGoogle({ tag: 'login', data: { secret } }), secret);
    } catch (error) {
        googleLoginFailed(error);
    } finally {
        googleBusy = false;
        btn?.classList.remove('is-busy');
    }
}

async function afterGoogleLogin(result, secret) {
    const user = result.user;
    if (getAdditionalUserInfo(result)?.isNewUser) {
        const undo = async (msg) => {
            await user.delete().catch(() => auth.signOut());
            window.openAuthModal?.();               // quay về từ chế độ app thì hộp đăng nhập đang đóng
            window.setAuthMode?.('signup');
            setSignupStatus('bad', msg);
            document.getElementById('signupCodeInput')?.focus();
        };
        if (!secret) return await undo(`Gmail ${user.email} chưa có tài khoản. Nhập mật khẩu web để tạo tài khoản mới.`);
        try {
            await approveAccount(secret);        // máy chủ kiểm mật khẩu web + gắn claim approved
        } catch (err) {
            const why = err.status === 403 ? (err.message || 'Mật khẩu web không đúng.')
                : err.status === 429 ? err.message
                : 'Máy chủ chưa xác nhận được mật khẩu web — thử lại sau ít phút.';
            return await undo(why);
        }
        await setDoc(doc(db, "users", user.uid), { email: user.email, displayName: user.displayName || '', createdAt: new Date(), quizSetsCreated: 0 });
        authModal?.classList.add('hidden');
        showToast(`Đã tạo tài khoản cho ${user.email}! 🎉`, 'success', 5000);
        goNextAfterLogin();
        return;
    }
    authModal?.classList.add('hidden');
    showToast('Đăng nhập Google thành công!', 'success');
    goNextAfterLogin();
}

function googleLoginFailed(error) {
    clearFreshLogin();
    if (isCancelled(error)) return;
    if (error?.code === 'auth/popup-blocked') return showToast('Trình duyệt chặn cửa sổ đăng nhập — cho phép popup rồi bấm lại.', 'warning', 6000);
    if (error?.code === 'auth/operation-not-allowed') return showToast('Đăng nhập Google chưa được bật trên máy chủ.', 'error');
    showToast('Đăng nhập Google thất bại: ' + authErrorVi(error), 'error');
}
// Tạo tài khoản bằng email + mật khẩu đã TẮT (chỉ Google — tab "Tạo tài khoản"). Giữ hàm cho nút ẩn #signupBtn.
function handleSignup() {
    window.setAuthMode?.('signup');
    showToast('Tạo tài khoản mới: nhập mật khẩu web rồi chọn Gmail.', 'info');
}

// --- QUẢN LÝ CHỌN FILE VÀ GỌI PARSER ---
async function handleFileSelect(e) {
    const file = e.target.files[0]; 
    if (!file) return;
    
    if (fileNameElem) fileNameElem.textContent = file.name; 
    const fileInfoIcon = document.getElementById('fileInfoIcon');
    if (fileInfoIcon) {
        fileInfoIcon.className = 'fas fa-file-excel text-[#FF69B4] mr-2 text-2xl';
    }
    if (questionCountInfo) questionCountInfo.textContent = 'Đang phân tích...'; 
    if (fileInfo) fileInfo.classList.remove('hidden'); 
    if (processBtn) processBtn.classList.add('hidden'); 
    if (saveBtnPreQuiz) saveBtnPreQuiz.classList.add('hidden'); 
    
    const autofixBox = document.getElementById('autofix-report');
    if (autofixBox) autofixBox.innerHTML = '';

    try {
        const { questions: parsedQuestions, report } = await parseFile(file);
        if (parsedQuestions.length === 0) {
            if (questionCountInfo) questionCountInfo.textContent = 'Lỗi: Không tìm thấy câu hỏi.';
            renderAutofixReport(autofixBox, report);
            return;
        }
        // Báo cho người dùng biết web đã tự sửa/dọn những gì trong file vừa tải lên
        renderAutofixReport(autofixBox, report);

        const topics = parsedQuestions.map(q => q.topic); 
        const uniqueTopics = new Set(topics); 
        
        // Cập nhật trạng thái câu hỏi cho Thư viện bộ đề
        setQuestions(parsedQuestions);
        setCurrentQuizTitle(file.name.replace(/\.(xlsx|xls|csv)$/, '')); 
        
        if (questionCountInfo) {
            questionCountInfo.textContent = `✓ Tìm thấy ${parsedQuestions.length} câu hỏi / ${uniqueTopics.size} chủ đề.`; 
        }
        if (processBtn) processBtn.classList.remove('hidden'); 
        if (saveBtnPreQuiz) {
            saveBtnPreQuiz.classList.remove('hidden'); 
            saveBtnPreQuiz.disabled = false; 
            saveBtnPreQuiz.innerHTML = '<i class="fas fa-save mr-2"></i> Lưu vào thư viện'; 
        }
    } catch (error) { 
        if (questionCountInfo) questionCountInfo.textContent = 'Lỗi! Không thể đọc file.'; 
        console.error("Lỗi phân tích file:", error); 
    } 
}

// Ca lâm sàng / ca mở dần trong JSON (trước đây bị rơi mất khi nhập)
function caseFieldsOf(item) {
    const out = {};
    ['caseId', 'caseText', 'caseTitle', 'caseReveal'].forEach(k => {
        if (item[k] != null && String(item[k]).trim()) out[k] = String(item[k]).trim();
    });
    if (Number(item.maxScore) > 0) out.maxScore = Number(item.maxScore);   // điểm tối đa của câu (trọng số)
    if (item.answerFormat && typeof item.answerFormat === 'object') out.answerFormat = item.answerFormat;   // kiểu ô trả lời tự luận
    return out;
}

// --- QUẢN LÝ NHẬP VÀ PHÂN TÍCH JSON TRẮC NGHIỆM ---
function handleJsonInput() {
    const jsonQuizTitleInput = document.getElementById('jsonQuizTitle');
    const jsonTextInput = document.getElementById('jsonTextInput');
    const fileInfoIcon = document.getElementById('fileInfoIcon');

    if (!jsonTextInput) return;
    const jsonText = jsonTextInput.value.trim();
    if (!jsonText) {
        showToast('Vui lòng nhập đoạn văn bản JSON câu hỏi.', 'warning');
        return;
    }

    try {
        let raw = JSON.parse(jsonText);
        if (!Array.isArray(raw)) {
            raw = [raw];
        }

        let parsedQuestions = raw.map((item, idx) => {
            if (!item.question) {
                throw new Error(`Câu hỏi thứ ${idx + 1} thiếu trường "question".`);
            }

            // options hoặc answers — câu tự luận thì không có (type "essay" + modelAnswer/keyPoints)
            const rawOptions = item.options || item.answers || [];
            const essay = item.type === 'essay' || !!item.modelAnswer || (Array.isArray(item.keyPoints) && item.keyPoints.length > 0);
            if (!essay && (!Array.isArray(rawOptions) || rawOptions.length === 0)) {
                throw new Error(`Câu hỏi thứ ${idx + 1} phải có mảng "options" hoặc "answers" (câu tự luận: "type": "essay" + "modelAnswer"/"keyPoints").`);
            }
            if (essay) {
                return {
                    question: String(item.question), answers: [], type: 'essay',
                    explanation: String(item.explanation || ''), topic: item.topic ? String(item.topic) : '',
                    ...(item.modelAnswer ? { modelAnswer: String(item.modelAnswer) } : {}),
                    ...(Array.isArray(item.keyPoints) && item.keyPoints.length ? { keyPoints: item.keyPoints } : {}),
                    ...caseFieldsOf(item)
                };
            }

            // Tìm correctAnswerIndex (0-based) hoặc từ answer (1-based)
            let correctIdx = null;
            if (typeof item.correctAnswerIndex === 'number') {
                correctIdx = item.correctAnswerIndex;
            } else if (typeof item.answer === 'number') {
                correctIdx = item.answer - 1; // Chuyển từ 1-based sang 0-based
            } else if (typeof item.answer === 'string') {
                let val = item.answer.trim();
                if (/^[1-4]$/.test(val)) {
                    correctIdx = parseInt(val, 10) - 1;
                } else if (/^[a-dA-D]$/.test(val)) {
                    correctIdx = val.toUpperCase().charCodeAt(0) - 65;
                }
            }

            // Thiếu/sai chỉ mục đáp án KHÔNG còn là lỗi chặn: để null cho autofix suy ra
            // từ giải thích; câu nào thật sự không cứu được sẽ bị loại kèm lý do trong báo cáo.
            if (correctIdx !== null && (correctIdx < 0 || correctIdx >= rawOptions.length)) correctIdx = null;

            return {
                question: String(item.question),
                answers: rawOptions.map(opt => String(opt)),
                correctAnswerIndex: correctIdx,
                explanation: String(item.explanation || ''),
                topic: item.topic ? String(item.topic) : '',
                source: String(item.source || ''),
                level: String(item.level || ''),
                note: String(item.note || ''),
                expanded: String(item.expanded || ''),
                optionExplanations: Array.isArray(item.optionExplanations) ? item.optionExplanations.map(exp => String(exp || '')) : [],
                ...caseFieldsOf(item)
            };
        });

        // Cùng một bộ máy tự chữa lỗi như luồng Excel/CSV
        const { questions: fixedQuestions, report: jsonReport } = autofixQuestions(parsedQuestions);
        renderAutofixReport(document.getElementById('autofix-report'), jsonReport);
        parsedQuestions = fixedQuestions;

        if (parsedQuestions.length === 0) {
            showToast('Không tìm thấy câu hỏi nào trong JSON.', 'warning');
            return;
        }

        // Tạo tiêu đề bộ đề
        let title = (jsonQuizTitleInput ? jsonQuizTitleInput.value.trim() : '') || 'Bộ đề JSON';
        if (!jsonQuizTitleInput || !jsonQuizTitleInput.value.trim()) {
            const now = new Date();
            title += ` (${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()})`;
        }

        // Cập nhật trạng thái bộ đề và tiêu đề
        setQuestions(parsedQuestions);
        setCurrentQuizTitle(title);

        // Hiển thị thông tin xem trước bộ đề
        if (fileNameElem) fileNameElem.textContent = `[JSON] ${title}`;
        if (fileInfoIcon) {
            fileInfoIcon.className = 'fas fa-code text-[#FF69B4] mr-2 text-2xl';
        }
        if (questionCountInfo) {
            const uniqueTopics = new Set(parsedQuestions.map(q => q.topic));
            questionCountInfo.textContent = `✓ Tìm thấy ${parsedQuestions.length} câu hỏi / ${uniqueTopics.size} chủ đề.`;
        }

        if (fileInfo) fileInfo.classList.remove('hidden');
        if (processBtn) processBtn.classList.remove('hidden');
        if (saveBtnPreQuiz) {
            saveBtnPreQuiz.classList.remove('hidden');
            saveBtnPreQuiz.disabled = false;
            saveBtnPreQuiz.innerHTML = '<i class="fas fa-save mr-2"></i> Lưu vào thư viện';
        }

        showToast(`✓ Đã phân tích thành công ${parsedQuestions.length} câu hỏi!`, 'success');
    } catch (e) {
        showToast('Lỗi phân tích JSON: ' + e.message, 'error');
        console.error("Lỗi phân tích JSON bộ đề:", e);
    }
}

// --- SETUP EVENT LISTENERS ---
function setupEventListeners() {
    if (closeModalBtn) closeModalBtn.addEventListener('click', toggleAuthModal);
    if (loginBtn) loginBtn.addEventListener('click', handleLogin);
    if (signupBtn) signupBtn.addEventListener('click', handleSignup);
    document.getElementById('forgotPasswordBtn')?.addEventListener('click', handleForgotPassword);
    document.getElementById('signupCodeInput')?.addEventListener('input', onSignupCodeInput);
    document.getElementById('signupCodeInput')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !document.getElementById('googleLoginBtn')?.disabled) { e.preventDefault(); handleGoogleLogin(); }
    });
    document.getElementById('passwordInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handleLogin(); } });
    document.getElementById('googleLoginBtn')?.addEventListener('click', handleGoogleLogin);
    if (uploadArea) uploadArea.addEventListener('click', () => fileInput.click());
    if (fileInput) fileInput.addEventListener('change', handleFileSelect);
    if (processBtn) processBtn.addEventListener('click', saveAndStartQuiz);
    if (saveBtnPreQuiz) saveBtnPreQuiz.addEventListener('click', saveOnly);
    if (selectCreateQuizBtn) selectCreateQuizBtn.addEventListener('click', async () => {
        if (!await requireFeature('create', { label: 'Tạo bộ đề' })) return;
        showContent('createQuizContent', 'Tạo bộ đề');
    });

    // Chuyển đổi tab tạo bộ đề (Tải file / Nhập JSON)
    const tabUploadFile = document.getElementById('tab-upload-file');
    const tabPasteJson = document.getElementById('tab-paste-json');
    const uploadFilePane = document.getElementById('upload-file-pane');
    const pasteJsonPane = document.getElementById('paste-json-pane');
    
    if (tabUploadFile && tabPasteJson && uploadFilePane && pasteJsonPane) {
        tabUploadFile.addEventListener('click', () => {
            tabUploadFile.classList.add('border-[#FF69B4]', 'text-[#FF69B4]', 'font-bold');
            tabUploadFile.classList.remove('border-transparent', 'text-gray-500', 'font-medium');
            tabPasteJson.classList.add('border-transparent', 'text-gray-500', 'font-medium');
            tabPasteJson.classList.remove('border-[#FF69B4]', 'text-[#FF69B4]', 'font-bold');
            uploadFilePane.classList.remove('hidden');
            pasteJsonPane.classList.add('hidden');
            if (fileInfo) fileInfo.classList.add('hidden');
        });
        
        tabPasteJson.addEventListener('click', () => {
            tabPasteJson.classList.add('border-[#FF69B4]', 'text-[#FF69B4]', 'font-bold');
            tabPasteJson.classList.remove('border-transparent', 'text-gray-500', 'font-medium');
            tabUploadFile.classList.add('border-transparent', 'text-gray-500', 'font-medium');
            tabUploadFile.classList.remove('border-[#FF69B4]', 'text-[#FF69B4]', 'font-bold');
            pasteJsonPane.classList.remove('hidden');
            uploadFilePane.classList.add('hidden');
            if (fileInfo) fileInfo.classList.add('hidden');
        });
    }

    const parseJsonBtn = document.getElementById('parseJsonBtn');
    if (parseJsonBtn) {
        parseJsonBtn.addEventListener('click', handleJsonInput);
    }

    // Chế độ hiển thị thư viện
    const gridLayoutBtn = document.getElementById('library-layout-grid-btn');
    const listLayoutBtn = document.getElementById('library-layout-list-btn');
    
    if (gridLayoutBtn) {
        gridLayoutBtn.addEventListener('click', () => {
            if (getLibraryLayoutMode() !== 'grid') {
                setLibraryLayoutMode('grid');
                updateLayoutButtons();
                renderLibrary(getUserQuizSets(), getCurrentLibraryPage());
            }
        });
    }
    
    if (listLayoutBtn) {
        listLayoutBtn.addEventListener('click', () => {
            if (getLibraryLayoutMode() !== 'list') {
                setLibraryLayoutMode('list');
                updateLayoutButtons();
                renderLibrary(getUserQuizSets(), getCurrentLibraryPage());
            }
        });
    }

    updateLayoutButtons();

    // Số cột lưới tuỳ chỉnh (lưu cục bộ theo thiết bị) — bộ đề & thư mục độc lập
    const quizColsSelect = document.getElementById('quiz-grid-cols-select');
    if (quizColsSelect) {
        quizColsSelect.value = getLibraryGridCols();
        quizColsSelect.addEventListener('change', () => {
            setLibraryGridCols(quizColsSelect.value);
            renderLibrary(getUserQuizSets(), getCurrentLibraryPage());
        });
    }
    const folderColsSelect = document.getElementById('folder-grid-cols-select');
    if (folderColsSelect) {
        folderColsSelect.value = getFolderGridCols();
        folderColsSelect.addEventListener('change', () => {
            setFolderGridCols(folderColsSelect.value);
            renderLibrary(getUserQuizSets(), getCurrentLibraryPage());
        });
    }

    // Kiểu hiện thư mục (thẻ ↔ danh sách) + cây thư mục
    const folderLayoutToggle = document.getElementById('folder-layout-toggle');
    if (folderLayoutToggle) folderLayoutToggle.addEventListener('click', toggleFolderLayout);
    initFolderTree();

    // Sắp xếp thư mục
    const folderSortSelect = document.getElementById('folder-sort-select');
    if (folderSortSelect) {
        folderSortSelect.value = getFolderSortMode();
        folderSortSelect.addEventListener('change', () => {
            setFolderSortMode(folderSortSelect.value);
        });
    }

    // Tìm kiếm thư mục (lọc tức thì theo tên)
    const folderSearchInput = document.getElementById('folder-search-input');
    const folderSearchClear = document.getElementById('folder-search-clear');
    if (folderSearchInput) {
        folderSearchInput.addEventListener('input', () => {
            const val = folderSearchInput.value;
            if (folderSearchClear) folderSearchClear.classList.toggle('hidden', val.trim() === '');
            setFolderSearchTerm(val);
        });
    }
    if (folderSearchClear) {
        folderSearchClear.addEventListener('click', () => {
            if (folderSearchInput) folderSearchInput.value = '';
            folderSearchClear.classList.add('hidden');
            setFolderSearchTerm('');
            if (folderSearchInput) folderSearchInput.focus();
        });
    }

    // Sắp xếp thư viện
    const librarySortSelect = document.getElementById('library-sort-select');
    if (librarySortSelect) {
        librarySortSelect.value = getLibrarySortMode();
        librarySortSelect.addEventListener('change', () => {
            setLibrarySortMode(librarySortSelect.value);
        });
    }

    // Chip lọc nhanh (Tất cả / Gần đây / Chưa làm / Đã ghim)
    const filterChips = document.querySelectorAll('.library-filter-chip');
    filterChips.forEach(chip => {
        chip.addEventListener('click', () => {
            const mode = chip.getAttribute('data-filter') || 'all';
            filterChips.forEach(c => c.classList.toggle('is-active', c === chip));
            setLibraryFilterMode(mode);
        });
    });
    // Khôi phục bộ lọc đã lưu từ phiên trước (state đã đọc localStorage, chỉ cần đồng bộ UI chip)
    const savedFilterMode = getLibraryFilterMode();
    if (savedFilterMode !== 'all') {
        filterChips.forEach(c => c.classList.toggle('is-active', c.getAttribute('data-filter') === savedFilterMode));
    }

    // Gợi ý "còn thư mục phía sau" trên mobile: làm mờ mép của dải cuộn ngang khi còn cuộn được
    const foldersScrollEl = document.getElementById('folders-container');
    if (foldersScrollEl) {
        const updateFolderFade = () => {
            const canScroll = foldersScrollEl.scrollWidth - foldersScrollEl.clientWidth > 8;
            const atEnd = foldersScrollEl.scrollLeft + foldersScrollEl.clientWidth >= foldersScrollEl.scrollWidth - 8;
            foldersScrollEl.classList.toggle('has-overflow-right', canScroll && !atEnd);
            foldersScrollEl.classList.toggle('has-overflow-left', canScroll && foldersScrollEl.scrollLeft > 8);
        };
        foldersScrollEl.addEventListener('scroll', updateFolderFade, { passive: true });
        window.addEventListener('resize', updateFolderFade);
        // Thư mục được render lại nhiều lần → theo dõi thay đổi con để cập nhật fade
        new MutationObserver(updateFolderFade).observe(foldersScrollEl, { childList: true });
    }
    
    if (selectStudyRoomBtn) {
        selectStudyRoomBtn.addEventListener('click', async (event) => {
            event.preventDefault();
            if (!await requireFeature('room', { guestOk: true })) return;
            showContent('myStudyRoomsContent', 'Phòng học của tôi');
        });
    }
    if (selectGpaCalculatorBtn) {
        selectGpaCalculatorBtn.addEventListener('click', () => {
            showContent('gpaCalculatorContent', 'Tính điểm hệ 4');
        });
    }
    if (calculateGpaBtn) calculateGpaBtn.addEventListener('click', calculateGPA);
    if (downloadTemplateBtn) downloadTemplateBtn.addEventListener('click', downloadTemplate);
    
    // Tab cần quyền tính năng (core/features.js — admin bật/tắt theo tài khoản). Khu phòng học: khách vẫn xem được (vào phòng bằng link).
    const FEATURE_TABS = { createQuizContent: ['create'], myStudyRoomsContent: ['room', { guestOk: true }] };
    navLinks.forEach(link => {
        link.addEventListener('click', async (event) => {
            const targetId = link.getAttribute('data-target');
            if (targetId) {
                event.preventDefault();
                const title = navTitle(link);
                const need = FEATURE_TABS[targetId];
                if (need && !await requireFeature(need[0], { label: title, ...need[1] })) return;
                showContent(targetId, title);
            }
        });
    });

    // Event delegation cho Library & Folders
    const libraryContainer = document.getElementById('libraryContent');
    if (libraryContainer) {
        libraryContainer.addEventListener('click', (event) => {
            const target = event.target.closest('button');
            if (!target) return;
            const quizId = target.getAttribute('data-id');
            
            if (target.classList.contains('edit-quiz-btn')) {
                const currentTitle = target.getAttribute('data-title');
                editQuizSetTitle(quizId, currentTitle);
            } else if (target.classList.contains('delete-quiz-btn')) {
                deleteQuizSet(quizId);
            }
        });
    }
    
    const refreshLibraryBtn = document.getElementById('refresh-library-btn');
    if (refreshLibraryBtn) {
        refreshLibraryBtn.addEventListener('click', async () => {
            if (refreshLibraryBtn.disabled) return;
            const icon = refreshLibraryBtn.querySelector('i');
            refreshLibraryBtn.disabled = true;
            refreshLibraryBtn.classList.add('opacity-60', 'cursor-not-allowed');
            if (icon) icon.classList.add('fa-spin');
            try {
                await forceReloadLibrary(); // bỏ cache, lấy dữ liệu mới từ server
            } finally {
                if (icon) icon.classList.remove('fa-spin');
                refreshLibraryBtn.disabled = false;
                refreshLibraryBtn.classList.remove('opacity-60', 'cursor-not-allowed');
            }
        });
    }
    // Tự đồng bộ thư viện khi quay lại app (đặc biệt cho PWA trên iPad/iOS)
    initLibraryAutoSync();
    // Bộ đề đã tải về máy: tự lấy bản mới khi có mạng lại / mở trang (features/quiz/offline-sync.js)
    import('./features/quiz/offline-sync.js').then(m => m.initOfflineAutoRefresh()).catch(() => {});
    // Thùng rác giờ là trang riêng (features/quiz/trash.html) — nút "#open-trash-btn" là thẻ <a> điều hướng trực tiếp
    
    const refreshStatsBtn = document.getElementById('refresh-stats-btn');
    // Nút tải lại: xóa cache lượt làm bài rồi kéo lại toàn bộ lịch sử từ Firestore
    if (refreshStatsBtn) refreshStatsBtn.addEventListener('click', () => loadAndDisplayStats(true));

    // Danh sách "Bộ đề đã đánh dấu & ghi chú" chỉ tải khi người dùng bấm (không tự tải để trang nhẹ hơn)
    const loadMarkedQuizzesBtn = document.getElementById('load-marked-quizzes-btn');
    if (loadMarkedQuizzesBtn) {
        loadMarkedQuizzesBtn.addEventListener('click', () => {
            loadMarkedQuizzesBtn.innerHTML = '<i class="fas fa-rotate"></i> Tải lại';
            loadMarkedNotedQuizzes();
        });
    }

    // Sự kiện Folder Modal
    const createFolderBtn = document.getElementById('create-folder-btn');
    if (createFolderBtn) createFolderBtn.addEventListener('click', () => openFolderModal('create'));

    const closeFolderModalBtn = document.getElementById('closeFolderModalBtn');
    if (closeFolderModalBtn) closeFolderModalBtn.addEventListener('click', closeFolderModal);

    const saveFolderBtn = document.getElementById('saveFolderBtn');
    if (saveFolderBtn) saveFolderBtn.addEventListener('click', saveFolder);

    const closeMoveQuizModalBtn = document.getElementById('closeMoveQuizModalBtn');
    if (closeMoveQuizModalBtn) closeMoveQuizModalBtn.addEventListener('click', closeMoveQuizModal);


    // Tải toàn bộ thư viện về máy để làm offline
    const downloadAllOfflineBtn = document.getElementById('download-all-offline-btn');
    if (downloadAllOfflineBtn) {
        downloadAllOfflineBtn.addEventListener('click', () => downloadWholeLibraryOffline());
    }

    // Chọn nhiều bộ đề (Bulk operations)
    const bulkSelectToggleBtn = document.getElementById('bulk-select-toggle-btn');
    if (bulkSelectToggleBtn) {
        bulkSelectToggleBtn.addEventListener('click', () => {
            if (!getIsSelectionMode()) {
                setIsSelectionMode(true);
                setSelectedQuizIds([]);
                loadAndDisplayLibrary();
                updateBulkActionsToolbar();
            } else {
                exitSelectionMode();
            }
        });
    }

    const bulkSelectAllBtn = document.getElementById('bulk-select-all-btn');
    if (bulkSelectAllBtn) {
        bulkSelectAllBtn.addEventListener('click', () => selectAllInView());
    }

    const bulkDeselectAllBtn = document.getElementById('bulk-deselect-all-btn');
    if (bulkDeselectAllBtn) {
        bulkDeselectAllBtn.addEventListener('click', () => deselectAllInView());
    }

    const bulkCancelBtn = document.getElementById('bulk-cancel-btn');
    if (bulkCancelBtn) bulkCancelBtn.addEventListener('click', exitSelectionMode);

    // Nhấn phím Esc để thoát nhanh chế độ chọn nhiều
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && getIsSelectionMode()) {
            exitSelectionMode();
        }
    });

    const bulkMoveBtn = document.getElementById('bulk-move-btn');
    if (bulkMoveBtn) bulkMoveBtn.addEventListener('click', handleBulkMove);

    const libMixBtn = document.getElementById('lib-mix-btn');
    if (libMixBtn) libMixBtn.addEventListener('click', () => import('./features/quiz/library/quiz-mix.js').then(m => m.openMixBuilder()));

    const bulkMixBtn = document.getElementById('bulk-mix-btn');
    if (bulkMixBtn) bulkMixBtn.addEventListener('click', () => import('./features/quiz/library/quiz-mix.js').then(m => {
        m.openMixBuilder({ fromSelection: true });
        exitSelectionMode();
    }));

    let mixWarmed = false;
    const warmMix = () => {
        if (mixWarmed) return;
        mixWarmed = true;
        return import('./features/quiz/library/quiz-mix.js').then(m => m.preloadMix?.()).catch(() => {});
    };
    [libMixBtn, bulkMixBtn].forEach(btn => {
        if (!btn) return;
        btn.addEventListener('pointerenter', warmMix, { once: true });
        btn.addEventListener('touchstart', warmMix, { passive: true, once: true });
        btn.addEventListener('focus', warmMix, { once: true });
    });
    (window.requestIdleCallback || ((f) => setTimeout(f, 4000)))(warmMix, { timeout: 6000 });

    const bulkDeleteBtn = document.getElementById('bulk-delete-btn');
    if (bulkDeleteBtn) bulkDeleteBtn.addEventListener('click', handleBulkDelete);

    const bulkShareBtn = document.getElementById('bulk-share-btn');
    if (bulkShareBtn) bulkShareBtn.addEventListener('click', handleBulkShare);

    const folderNameInput = document.getElementById('folderNameInput');
    if (folderNameInput) {
        folderNameInput.addEventListener('input', function() {
            this.classList.remove('border-red-400');
        });
    }

    // Sự kiện Folder Modal Icon & Color Pickers
    document.querySelectorAll('.icon-option').forEach(btn => {
        btn.addEventListener('click', function() {
            selectFolderIcon(this.getAttribute('data-icon') || 'fa-folder');
            const iconInput = document.getElementById('folderIconInput');
            if (iconInput) iconInput.value = '';
        });
    });

    document.querySelectorAll('.color-option').forEach(btn => {
        btn.addEventListener('click', function() {
            selectFolderColor(this.getAttribute('data-color') || 'amber');
        });
    });

    // Nhập icon FontAwesome tùy chọn (chấp nhận dán nguyên thẻ <i ...>)
    const folderIconInput = document.getElementById('folderIconInput');
    if (folderIconInput) {
        folderIconInput.addEventListener('input', function() {
            setCustomFolderIcon(this.value);
        });
    }

    // Chọn màu tùy chọn từ bảng màu
    const folderColorInput = document.getElementById('folderColorInput');
    if (folderColorInput) {
        folderColorInput.addEventListener('input', function() {
            setCustomFolderColor(this.value);
        });
    }

    // Close folder/quiz menus when clicking outside
    document.body.addEventListener('click', (e) => {
        if (e.target.closest('.quiz-menu') || e.target.closest('.folder-menu') || e.target.closest('.quiz-menu-btn') || e.target.closest('.folder-menu-btn')) return;
        document.querySelectorAll('.quiz-menu, .folder-menu').forEach(menu => menu.classList.add('hidden'));
    });

    initDragAndDropBreadcrumb();

    const closeShareQuizModalBtn = document.getElementById('closeShareQuizModalBtn');
    if (closeShareQuizModalBtn) closeShareQuizModalBtn.addEventListener('click', closeShareQuizModal);
    document.querySelector('#shareQuizModal [data-close-share]')?.addEventListener('click', closeShareQuizModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !document.getElementById('shareQuizModal')?.classList.contains('hidden')) closeShareQuizModal();
    });

    const shareQuizModal = document.getElementById('shareQuizModal');
    if (shareQuizModal) {
        shareQuizModal.addEventListener('click', (e) => {
            if (e.target === shareQuizModal) closeShareQuizModal();
        });
    }

    const copyShareLinkBtn = document.getElementById('copy-share-link-btn');
    if (copyShareLinkBtn) {
        copyShareLinkBtn.addEventListener('click', () => {
            const input = document.getElementById('share-link-input');
            if (input && input.value) {
                // Chia sẻ nhiều bộ đề: ô input một dòng làm mất xuống dòng → bản đầy đủ nằm ở data-copy
                navigator.clipboard.writeText(input.dataset.copy || input.value)
                    .then(() => {
                        // Phản hồi ngay trên nút (đỡ phải nhìn toast): "Đã sao chép" 1,6 giây rồi trả lại
                        const old = copyShareLinkBtn.innerHTML;
                        copyShareLinkBtn.classList.add('is-done');
                        copyShareLinkBtn.innerHTML = '<i class="fas fa-check"></i> Đã sao chép';
                        setTimeout(() => { copyShareLinkBtn.innerHTML = old; copyShareLinkBtn.classList.remove('is-done'); }, 1600);
                    })
                    .catch(() => showToast('Không thể sao chép!', 'error'));
            }
        });
    }

    const copyShareEmbedBtn = document.getElementById('copy-share-embed-btn');
    if (copyShareEmbedBtn) {
        copyShareEmbedBtn.addEventListener('click', () => {
            const input = document.getElementById('share-embed-input');
            if (input && input.value) {
                navigator.clipboard.writeText(input.value)
                    .then(() => showToast('Đã copy mã nhúng!', 'success'))
                    .catch(() => showToast('Không thể sao chép!', 'error'));
            }
        });
    }

    // Gắn sự kiện tìm kiếm
    const librarySearchInput = document.getElementById('library-search-input');
    if (librarySearchInput) {
        librarySearchInput.addEventListener('input', handleLibrarySearch);

        // Nút xóa nhanh từ khóa (×) — chỉ hiện khi có chữ
        const librarySearchClear = document.getElementById('library-search-clear');
        const updateSearchClear = () => {
            if (librarySearchClear) librarySearchClear.classList.toggle('hidden', librarySearchInput.value.trim() === '');
        };
        librarySearchInput.addEventListener('input', updateSearchClear);
        if (librarySearchClear) {
            librarySearchClear.addEventListener('click', () => {
                librarySearchInput.value = '';
                librarySearchInput.dispatchEvent(new Event('input')); // chạy lại handleLibrarySearch + ẩn nút ×
                librarySearchInput.focus();
            });
        }
        // Esc trong ô tìm kiếm: có chữ thì xóa, trống thì bỏ focus
        librarySearchInput.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            if (librarySearchInput.value) {
                librarySearchInput.value = '';
                librarySearchInput.dispatchEvent(new Event('input'));
            } else {
                librarySearchInput.blur();
            }
        });
        // Phím "/" focus nhanh ô tìm kiếm khi đang mở tab Thư viện (và không gõ ở ô khác)
        document.addEventListener('keydown', (e) => {
            if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
            const ae = document.activeElement;
            if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)) return;
            const libraryPanel = document.getElementById('libraryContent');
            if (!libraryPanel || libraryPanel.classList.contains('hidden')) return;
            e.preventDefault();
            // Ô tìm kiếm giờ luôn hiện; nếu panel đang bị tự ẩn khi cuộn thì hiện lại cho dễ thấy
            document.getElementById('library-panel')?.classList.remove('lib-panel-hidden');
            librarySearchInput.focus();
        });

        const searchModeQuiz = document.getElementById('search-mode-quiz');
        const searchModeQuestion = document.getElementById('search-mode-question');
        if (searchModeQuiz) searchModeQuiz.addEventListener('change', handleLibrarySearch);
        if (searchModeQuestion) searchModeQuestion.addEventListener('change', handleLibrarySearch);

        // Segmented Control Mobile
        const modeQuizBtn = document.getElementById('search-mode-quiz-btn');
        const modeQuestionBtn = document.getElementById('search-mode-question-btn');
        
        if (modeQuizBtn && modeQuestionBtn) {
            // Chỉ bật/tắt các class trạng thái, giữ nguyên class bố cục để không làm vỡ giao diện
            const setSegmentActive = (btn, active) => {
                if (active) {
                    btn.classList.add('bg-white', 'text-pink-600', 'shadow-sm');
                    btn.classList.remove('text-gray-500', 'hover:text-gray-700');
                } else {
                    btn.classList.remove('bg-white', 'text-pink-600', 'shadow-sm');
                    btn.classList.add('text-gray-500', 'hover:text-gray-700');
                }
            };
            const updateSegmentedUI = (activeMode) => {
                const isQuiz = activeMode === 'quiz';
                setSegmentActive(modeQuizBtn, isQuiz);
                setSegmentActive(modeQuestionBtn, !isQuiz);
                librarySearchInput.placeholder = isQuiz ? 'Tìm kiếm bộ đề...' : 'Tìm kiếm câu hỏi...';
            };

            modeQuizBtn.addEventListener('click', () => {
                if (searchModeQuiz) {
                    searchModeQuiz.checked = true;
                    searchModeQuiz.dispatchEvent(new Event('change'));
                    updateSegmentedUI('quiz');
                    localStorage.setItem('librarySearchMode', 'quiz');
                }
            });
            modeQuestionBtn.addEventListener('click', () => {
                if (searchModeQuestion) {
                    searchModeQuestion.checked = true;
                    searchModeQuestion.dispatchEvent(new Event('change'));
                    updateSegmentedUI('question');
                    localStorage.setItem('librarySearchMode', 'question');
                }
            });

            // Khôi phục chế độ tìm (bộ đề / câu hỏi) đã chọn ở phiên trước
            if (localStorage.getItem('librarySearchMode') === 'question' && searchModeQuestion) {
                searchModeQuestion.checked = true;
                updateSegmentedUI('question');
            }
        }
    }
}

// --- KHỞI CHẠY ỨNG DỤNG ---
document.addEventListener('DOMContentLoaded', () => {
    setupEventListeners();
    initDashboardUI();
    // Chế độ app: vừa chọn Gmail xong quay về trang này → làm nốt như popup (core/google-signin.js)
    resumeGoogle('login').then(r => r && afterGoogleLogin(r.result, r.data?.secret)).catch(googleLoginFailed);

    // Tự động chuyển tab nếu URL có hash (#libraryContent). Phải chạy SAU setupEventListeners:
    // trước đây bấm hộ khi lối tắt chưa có handler → chỉ nhảy tới href="#" và mất hash.
    const hash = window.location.hash.replace('#', '');
    if (hash) {
        const navLink = document.querySelector(`.nav-link[data-target="${hash}"]`);
        if (navLink) navLink.click();
    }

    // Bị trang khác đá về vì chưa đăng nhập → mở sẵn ô đăng nhập cho đỡ phải bấm
    if (new URLSearchParams(location.search).get('next')) {
        onSessionUser(u => { if (u) goNextAfterLogin(); else window.openAuthModal('Tính năng bạn vừa mở'); });
    }
});
