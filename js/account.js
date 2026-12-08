/* OFFLINE TRACKER — optional account: sign in with Firebase Auth, keep the journal in Firestore.

   Runs only when js/firebase-config.js gives a configuration; otherwise every element marked
   [data-cloud] stays hidden and the site works exactly as before (data in this browser only).

   Data flow
   - The journal still lives in localStorage (OT.load / OT.save); the account holds a copy in
     Firestore at users/{uid} as { data: <JSON string>, updatedAt: <ms> }, read and written through
     the Firestore REST API (the Firestore SDK would add ~700 KB for one document).
   - Signing in merges this device with the account (OT.merge) and marks the device data as
     belonging to that account (OWNER key), so another person's data is never merged in.
   - app.js fires "ot:saved" after each save: the change is sent ~1 s later. The account is read
     again when the tab is shown, every minute while it is visible and when the connection returns;
     a newer copy replaces the device data and app.js is told through "ot:external".
   - Signing out removes the journal from this device (it stays in the account).

   The Firebase Auth SDK is self-hosted in js/vendor/ and only loaded when configured. */
const OT = window.OT, UI = window.UI;
const { $, esc, icon } = UI;
const cfg = window.OT_FIREBASE;
const root = document.documentElement;
const SDK = './vendor/firebase-13.4.0/';
const OWNER = OT.KEY + ':owner';
const PUSH_DELAY = 1200, PULL_EVERY = 60000;

let A = null, auth = null, user = null;
let justSignedIn = false; // set while the user signs in from the dialog: report the first sync
let pushing = null, pushTimer = null, lastSync = 0, syncState = 'idle';
// rev counts the changes saved on this device ("ot:saved"); sentRev is the last one the account
// holds. Counting (not a true/false flag) keeps a change made while a send is under way pending.
let rev = 0, sentRev = 0;
const dirty = () => rev !== sentRev;
// true until this device and the account have been combined after sign-in (firstSync succeeded):
// until then nothing is sent, and every retry runs the whole merge again.
let needMerge = false;

if (cfg && cfg.apiKey && cfg.projectId) start();

async function start() {
    try {
        const [fb, fa] = await Promise.all([import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js')]);
        A = fa;
        auth = fa.getAuth(fb.initializeApp(cfg));
        auth.languageCode = 'vi';
    } catch (e) {
        // offline on the first visit, or the SDK was blocked: the site keeps working locally
        console.warn('OFFLINE TRACKER: không tải được Firebase, tạm thời chỉ lưu trên máy.', e);
        window.addEventListener('online', start, { once: true });
        return;
    }
    root.classList.add('cloud-on');
    wire();
    A.onAuthStateChanged(auth, onUser);
}

// ---------- Firestore (REST) ----------
const docUrl = (uid) => `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents/users/${encodeURIComponent(uid)}`;

async function api(method, body) {
    const u = user;
    if (!u) throw new Error('signed out');
    const token = await u.getIdToken();
    const url = docUrl(u.uid) + (method === 'PATCH' ? '?updateMask.fieldPaths=data&updateMask.fieldPaths=updatedAt' : '');
    const res = await fetch(url, {
        method,
        headers: body ? { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } : { Authorization: 'Bearer ' + token },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
    });
    if (method === 'GET' && res.status === 404) return null;
    if (!res.ok) throw new Error('Firestore ' + res.status);
    return res.json();
}
async function pull() {
    const doc = await api('GET');
    const raw = doc && doc.fields && doc.fields.data && doc.fields.data.stringValue;
    if (!raw) return null;
    try { return OT.sanitize(JSON.parse(raw)); } catch (e) { return null; }
}
const push = (data) => api('PATCH', { fields: { data: { stringValue: JSON.stringify(data) }, updatedAt: { integerValue: String(data.updatedAt || Date.now()) } } });

// ---------- sync ----------
const owner = () => { try { return localStorage.getItem(OWNER); } catch (e) { return null; } };
const setOwner = (uid) => { try { if (uid) localStorage.setItem(OWNER, uid); else localStorage.removeItem(OWNER); } catch (e) { /* storage blocked */ } };
const notifyApp = () => document.dispatchEvent(new CustomEvent('ot:external'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function onUser(u) {
    const was = user;
    user = u;
    root.classList.toggle('signed-in', !!u);
    render();
    if (u && (!was || was.uid !== u.uid)) { const loud = justSignedIn; justSignedIn = false; needMerge = true; await firstSync(!loud); }
}

// After signing in (or opening the site while signed in): combine device and account.
// Returns true once done. On failure needMerge stays set and refresh()/flush() run it again.
async function firstSync(quiet) {
    if (pushing) await pushing;
    if (!user || !needMerge) return !needMerge;
    const u = user;
    setSync('syncing');
    let done;
    pushing = (async () => {
        try {
            const remote = await pull();
            if (user !== u) return false;
            const local = OT.load(), r = rev; // read together: r is the change `local` includes
            const mine = owner();
            let next;
            if (mine && mine !== u.uid) next = remote || OT.blank(); // device data belongs to another account
            else next = remote ? OT.merge(local, remote, Date.now()) : local;
            const send = !remote || !same(next, remote);
            if (send) next.updatedAt = Date.now(); // other devices must see that something changed
            OT.save(next, true);
            setOwner(u.uid);
            notifyApp(); // edits made while sending build on the merged data
            if (send) await push(next);
            if (user !== u) return false;
            needMerge = false; sentRev = r; lastSync = Date.now();
            return true;
        } catch (e) {
            console.warn(e);
            return false;
        }
    })();
    try { done = await pushing; } finally { pushing = null; }
    if (user !== u) return false;
    if (!done) {
        setSync('error');
        if (!quiet) UI.toast('Đã đăng nhập nhưng chưa đồng bộ được. Sẽ thử lại khi có mạng.', { type: 'error' });
        return false;
    }
    setSync('ok');
    if (!quiet) UI.toast(`Xin chào${u.displayName ? ', ' + u.displayName : ''}! Nhật ký đã được đồng bộ với tài khoản.`);
    if (dirty()) schedulePush(); // changed on this device while the merge was being sent
    return true;
}

function onSaved() {
    rev++;
    schedulePush();
}
function schedulePush() {
    if (!user) return;
    setSync('pending');
    clearTimeout(pushTimer);
    pushTimer = setTimeout(flush, PUSH_DELAY);
}
// Sends the device data if it changed. Returns true when the account holds every change.
async function flush() {
    clearTimeout(pushTimer); pushTimer = null;
    if (pushing) await pushing;
    if (!user) return !dirty();
    if (needMerge) return firstSync(true);
    if (!dirty()) return true;
    const r = rev, data = OT.load(); // read together: r is the change `data` includes
    setSync('syncing');
    pushing = push(data)
        .then(() => { sentRev = Math.max(sentRev, r); lastSync = Date.now(); setSync(dirty() ? 'pending' : 'ok'); })
        .catch((e) => { console.warn(e); setSync('error'); })
        .finally(() => { pushing = null; });
    await pushing; // a change saved meanwhile has its own timer (onSaved)
    return !dirty();
}
// Reads the account: a copy changed on another device since this one replaces the device data.
async function refresh() {
    if (!user || document.hidden || syncState === 'syncing') return;
    if (needMerge) { await firstSync(true); return; }
    if (dirty() && !(await flush())) return;
    const r = rev;
    try {
        const remote = await pull();
        if (rev !== r) return; // changed on this device meanwhile: that change is sent first
        const local = OT.load();
        if (remote && (remote.updatedAt || 0) > (local.updatedAt || 0)) { OT.save(remote, true); notifyApp(); }
        lastSync = Date.now(); setSync('ok');
    } catch (e) { console.warn(e); setSync('error'); }
}

// ---------- sign in / out ----------
const ERR = {
    'auth/invalid-email': 'Email chưa đúng định dạng.',
    'auth/missing-email': 'Hãy nhập email.',
    'auth/missing-password': 'Hãy nhập mật khẩu.',
    'auth/invalid-credential': 'Email hoặc mật khẩu chưa đúng.',
    'auth/wrong-password': 'Email hoặc mật khẩu chưa đúng.',
    'auth/user-not-found': 'Email hoặc mật khẩu chưa đúng.',
    'auth/email-already-in-use': 'Email này đã có tài khoản. Hãy đăng nhập.',
    'auth/weak-password': 'Mật khẩu cần ít nhất 6 ký tự.',
    'auth/too-many-requests': 'Bạn đã thử quá nhiều lần. Hãy đợi một lúc rồi thử lại.',
    'auth/network-request-failed': 'Không có kết nối mạng. Hãy kiểm tra rồi thử lại.',
    'auth/popup-blocked': 'Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép cửa sổ bật lên rồi thử lại.',
    'auth/operation-not-allowed': 'Cách đăng nhập này chưa được bật cho website.',
    'auth/unauthorized-domain': 'Tên miền này chưa được phép đăng nhập (Firebase → Authentication → Settings → Authorized domains).',
    'auth/user-disabled': 'Tài khoản này đã bị khóa.',
};
const QUIET = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'];

let mode = 'in'; // 'in' (sign in) | 'up' (create an account)
function setMode(m) {
    mode = m;
    const up = m === 'up';
    $('#ac-title').textContent = up ? 'Tạo tài khoản' : 'Đăng nhập';
    $('#ac-name-wrap').hidden = !up;
    $('#ac-pass').autocomplete = up ? 'new-password' : 'current-password';
    $('#ac-pass-hint').hidden = !up;
    $('#ac-submit').textContent = up ? 'Tạo tài khoản' : 'Đăng nhập';
    $('#ac-mode').textContent = up ? 'Đã có tài khoản? Đăng nhập' : 'Chưa có tài khoản? Đăng ký';
    $('#ac-forgot').hidden = up;
    showError('');
}
function showError(msg) {
    const box = $('#ac-error');
    box.hidden = !msg;
    box.innerHTML = msg ? `${icon('alert')}<div>${esc(msg)}</div>` : '';
}
async function run(btn, label, fn, signingIn) {
    showError('');
    justSignedIn = !!signingIn;
    UI.setLoading(btn, true, label);
    try { await fn(); return true; }
    catch (e) {
        justSignedIn = false;
        if (!QUIET.includes(e && e.code)) showError(ERR[e && e.code] || 'Có lỗi xảy ra, hãy thử lại.');
        if (!ERR[e && e.code] && !QUIET.includes(e && e.code)) console.warn(e);
        return false;
    } finally { UI.setLoading(btn, false); }
}
async function signedIn() {
    $('#ac-form').reset();
    await UI.closeDialog($('#dlg-account'));
}

async function signOutFlow() {
    await UI.closeDialog($('#dlg-account'));
    let text = 'Nhật ký vẫn được giữ trên tài khoản. Dữ liệu trên thiết bị này sẽ được xóa để người khác dùng máy không xem được; đăng nhập lại để mở tiếp.';
    if (dirty() || needMerge || pushing) {
        const ok = await flush();
        if (!ok) text = 'Chưa gửi được những thay đổi mới nhất lên tài khoản (có thể do mất mạng). Đăng xuất bây giờ sẽ mất các thay đổi đó trên thiết bị này.';
    }
    if (!await UI.confirm('Đăng xuất?', text, 'Đăng xuất')) return;
    clearTimeout(pushTimer); sentRev = rev; needMerge = false;
    await A.signOut(auth);
    OT.wipe(); setOwner(null);
    notifyApp();
    UI.toast('Đã đăng xuất. Dữ liệu trên thiết bị này đã được xóa.');
}

function wire() {
    document.addEventListener('click', (e) => {
        if (!e.target.closest('[data-action="account"]')) return;
        e.preventDefault();
        if (!user) setMode('in');
        render();
        UI.openDialog($('#dlg-account'));
    });
    $('#ac-google').addEventListener('click', async (e) => {
        if (await run(e.currentTarget, 'Đang mở Google...', async () => {
            const p = new A.GoogleAuthProvider();
            p.setCustomParameters({ prompt: 'select_account' });
            await A.signInWithPopup(auth, p);
        }, true)) await signedIn();
    });
    $('#ac-mode').addEventListener('click', () => setMode(mode === 'in' ? 'up' : 'in'));
    $('#ac-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = $('#ac-email').value.trim(), pass = $('#ac-pass').value, name = $('#ac-name').value.trim().slice(0, 60);
        if (!email || !pass) { showError(!email ? 'Hãy nhập email.' : 'Hãy nhập mật khẩu.'); ($(!email ? '#ac-email' : '#ac-pass')).focus(); return; }
        if (await run($('#ac-submit'), mode === 'up' ? 'Đang tạo tài khoản...' : 'Đang đăng nhập...', async () => {
            if (mode === 'up') {
                const c = await A.createUserWithEmailAndPassword(auth, email, pass);
                if (name) { await A.updateProfile(c.user, { displayName: name }); render(); }
            } else await A.signInWithEmailAndPassword(auth, email, pass);
        }, true)) await signedIn();
    });
    $('#ac-forgot').addEventListener('click', async (e) => {
        const email = $('#ac-email').value.trim();
        if (!email) { showError('Nhập email của bạn trước, rồi bấm "Quên mật khẩu?".'); $('#ac-email').focus(); return; }
        if (await run(e.currentTarget, 'Đang gửi...', () => A.sendPasswordResetEmail(auth, email))) {
            UI.toast(`Nếu ${email} có tài khoản, thư đặt lại mật khẩu đã được gửi.`, { type: 'info' });
        }
    });
    $('#ac-signout').addEventListener('click', signOutFlow);
    $('#ac-sync-now').addEventListener('click', async (e) => {
        UI.setLoading(e.currentTarget, true, 'Đang đồng bộ...');
        try { await refresh(); } finally { UI.setLoading(e.currentTarget, false); }
    });

    document.addEventListener('ot:saved', onSaved);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (dirty() || needMerge) flush(); } else refresh(); });
    window.addEventListener('online', () => { if (dirty() || needMerge) flush(); else refresh(); });
    setInterval(refresh, PULL_EVERY);
    setInterval(renderSync, 30000); // "x phút trước"
}

// ---------- rendering ----------
function avatar(u, size) {
    const name = (u && (u.displayName || u.email)) || '';
    if (u && u.photoURL && /^https:\/\//.test(u.photoURL)) return `<img src="${esc(u.photoURL)}" alt="" width="${size}" height="${size}" referrerpolicy="no-referrer">`;
    return u ? esc(name.trim().charAt(0).toUpperCase() || '?') : icon('user');
}
function render() {
    const u = user;
    const name = u ? (u.displayName || u.email || 'Tài khoản') : '';
    // header (desktop) and drawer
    $('#acct-head-av').innerHTML = avatar(u, 32);
    $('#acct-head-label').textContent = u ? name : 'Đăng nhập';
    $('#acct-head').setAttribute('aria-label', u ? `Tài khoản: ${name}` : 'Đăng nhập');
    $('#acct-drawer-av').innerHTML = avatar(u, 40);
    $('#acct-drawer-name').textContent = u ? name : 'Đăng nhập';
    $('#acct-drawer-sub').textContent = u ? (u.email || 'Đang đồng bộ nhật ký') : 'Lưu nhật ký trên mọi thiết bị';
    $('#acct-note-text').innerHTML = u
        ? `Đang đồng bộ với tài khoản <strong>${esc(u.email || name)}</strong>. Nhật ký mở được trên mọi thiết bị bạn đăng nhập.`
        : 'Muốn mở nhật ký trên nhiều thiết bị? <button type="button" class="linklike" data-action="account">Đăng nhập</button> để lưu lên tài khoản. Không bắt buộc.';
    $('#data-where').textContent = u
        ? 'Nhật ký nằm trên trình duyệt này và được đồng bộ vào tài khoản của bạn (chỉ bạn đọc được). Website không phát hiện hay xác minh việc bạn mở ứng dụng; mọi số liệu đều do bạn tự ghi.'
        : 'Nhật ký chỉ nằm trên trình duyệt này, không gửi lên máy chủ nào. Website không phát hiện hay xác minh việc bạn mở ứng dụng; mọi số liệu đều do bạn tự ghi.';
    $('#footer-data').textContent = u ? 'Dữ liệu được đồng bộ với tài khoản của bạn' : 'Dữ liệu chỉ lưu trên thiết bị của bạn';
    $('#drawer-foot').textContent = u ? 'Nhật ký được đồng bộ với tài khoản của bạn.' : 'Không bắt buộc tài khoản. Khi chưa đăng nhập, nhật ký chỉ lưu trên trình duyệt này.';
    // dialog
    $('#ac-out').hidden = !!u;
    $('#ac-in').hidden = !u;
    if (u) {
        $('#ac-title').textContent = 'Tài khoản';
        $('#ac-sub').textContent = 'Nhật ký, lịch sử và phần tự phản tư được đồng bộ.';
        $('#ac-av').innerHTML = avatar(u, 56);
        $('#ac-name-out').textContent = name;
        $('#ac-email-out').textContent = u.email && u.email !== name ? u.email : '';
    } else {
        $('#ac-sub').textContent = 'Lưu nhật ký và lịch sử lên tài khoản để mở trên mọi thiết bị.';
        setMode(mode);
    }
    renderSync();
}
function setSync(s) { syncState = s; renderSync(); }
function renderSync() {
    const el = $('#ac-sync'); if (!el) return;
    const ago = lastSync ? Math.round((Date.now() - lastSync) / 60000) : null;
    const when = ago === null ? '' : ago < 1 ? 'vừa xong' : `${ago} phút trước`;
    const text = syncState === 'syncing' ? 'Đang đồng bộ...'
        : syncState === 'pending' ? 'Có thay đổi, sắp đồng bộ...'
            : syncState === 'error' ? 'Chưa đồng bộ được (mất mạng?). Thay đổi vẫn được giữ trên máy và sẽ gửi lại sau.'
                : when ? `Đã đồng bộ ${when}.` : '';
    el.textContent = text;
    el.classList.toggle('is-error', syncState === 'error');
    root.classList.toggle('sync-error', !!user && syncState === 'error');
}
