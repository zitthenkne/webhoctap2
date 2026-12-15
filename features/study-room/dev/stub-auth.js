// CHỈ DÙNG ĐỂ XEM TRƯỚC — giả lập firebase-auth.
// ?as=guest  -> giả bộ chưa đăng nhập VÀ Firebase tắt đăng nhập ẩn danh,
//               để thử luồng "khách vào bằng link" (hỏi tên rồi vào thẳng).
const asGuest = new URLSearchParams(location.search).get('as') === 'guest';

export function onAuthStateChanged(_auth, cb) {
    cb(asGuest ? null : { uid: 'u1', displayName: 'Việt Thành', email: 'thanh@ump.edu.vn', photoURL: null, isAnonymous: false, emailVerified: true, providerData: [{ providerId: 'google.com' }], getIdToken: async () => 'dev', getIdTokenResult: async () => ({ claims: { firebase: { sign_in_provider: 'google.com' } }, token: 'dev' }), reload: async () => {} });
    return () => {};
}
export const signInAnonymously = async () => {
    if (asGuest) throw Object.assign(new Error('admin-restricted-operation'), { code: 'auth/admin-restricted-operation' });
    return {};
};
// Các tên còn lại mà cây module (core/auth-session.js…) import — phòng xem trước không dùng tới, chỉ cần có để module nạp được
const noop = async () => ({});
export const sendEmailVerification = noop, sendPasswordResetEmail = noop, signOut = noop, signInWithCredential = noop,
    signInWithPopup = noop, linkWithPopup = noop, signInWithRedirect = noop, linkWithRedirect = noop,
    getRedirectResult = async () => null, updateProfile = noop, updatePassword = noop, signInWithEmailAndPassword = noop;
export const initializeAuth = () => ({ currentUser: null });
export const indexedDBLocalPersistence = {}, browserLocalPersistence = {}, browserSessionPersistence = {}, browserPopupRedirectResolver = {};
export class GoogleAuthProvider { static credential() { return {}; } addScope() {} setCustomParameters() {} }
