/* OFFLINE TRACKER — optional account: sign in with Firebase Auth, keep the journal in Firestore.

   Runs only when js/firebase-config.js gives a configuration; otherwise every element marked
   [data-cloud] stays hidden and the site works exactly as before (data in this browser only).

   Data flow
   - The journal still lives in localStorage (OT.load / OT.save); the account holds a copy in
     Firestore at users/{uid} as { data: <JSON string>, updatedAt: <ms> }, read and written through
     the Firestore REST API (the Firestore SDK would add ~700 KB for one document).
   - Signing in merges this device with the account (OT.merge) and marks the device data as
     belonging to that account (OWNER key), so another person's data is never merged in.
   - Every sync (sync()) reads the account first, combines it with the device data (OT.merge) and
     writes back only if the account has not changed since it was read (Firestore precondition on
     updateTime); otherwise it starts again from the newer copy. So a device that was offline never
     overwrites newer data, a deleted journey or "Xóa toàn bộ" from another device.
   - app.js fires "ot:saved" after each save: a sync runs ~1 s later. One also runs when the tab is
     shown, every minute while it is visible and when the connection returns; when the device data
     changes, app.js is told through "ot:external".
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
let running = null, pushTimer = null, lastSync = 0, syncState = 'idle';
let session = 0; // +1 on every sign-in / sign-out: a reply for an older session is ignored
// rev counts the changes saved on this device ("ot:saved"); sentRev is the last one the account
// holds. Counting (not a true/false flag) keeps a change made while a send is under way pending.
let rev = 0, sentRev = 0;
const dirty = () => rev !== sentRev;
// true until this device and the account have been combined once after sign-in.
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

// Thrown when the account changed since it was read (another device wrote first).
class Conflict extends Error {}

async function api(u, method, body, query) {
    const token = await u.getIdToken();
    const res = await fetch(docUrl(u.uid) + (query || ''), {
        method,
        headers: body ? { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } : { Authorization: 'Bearer ' + token },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
    });
    if (method === 'GET' && res.status === 404) return null;
    if (!res.ok) {
        const err = await res.json().catch(() => null);
        const code = err && err.error && err.error.status;
        if (['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'ABORTED'].includes(code) || (method === 'PATCH' && code === 'NOT_FOUND')) throw new Conflict(code);
        throw new Error('Firestore ' + res.status);
    }
    return res.json();
}
// { data (sanitized, or null), version (updateTime; null = no document yet) }
async function pull(u) {
    const doc = await api(u, 'GET');
    if (!doc) return { data: null, version: null };
    const raw = doc.fields && doc.fields.data && doc.fields.data.stringValue;
    let data = null;
    if (raw) { try { data = OT.sanitize(JSON.parse(raw)); } catch (e) { data = null; } }
    return { data, version: doc.updateTime || null };
}
// Writes only if the account is still the version that was read; otherwise throws Conflict.
const push = (u, data, version) => api(u, 'PATCH',
    { fields: { data: { stringValue: JSON.stringify(data) }, updatedAt: { integerValue: String(data.updatedAt || Date.now()) } } },
    '?updateMask.fieldPaths=data&updateMask.fieldPaths=updatedAt&' +
    (version ? 'currentDocument.updateTime=' + encodeURIComponent(version) : 'currentDocument.exists=false'));

// ---------- sync ----------
const owner = () => { try { return localStorage.getItem(OWNER); } catch (e) { return null; } };
const setOwner = (uid) => { try { if (uid) localStorage.setItem(OWNER, uid); else localStorage.removeItem(OWNER); } catch (e) { /* storage blocked */ } };
const notifyApp = () => document.dispatchEvent(new CustomEvent('ot:external'));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const content = (d) => { const c = { ...d }; delete c.updatedAt; return c; };

async function onUser(u) {
    const was = user;
    user = u;
    session++;
    if ((was && was.uid) !== (u && u.uid)) OT.newEpoch(); // another account: no "Hoàn tác" into it
    root.classList.toggle('signed-in', !!u);
    render();
    if (u && (!was || was.uid !== u.uid)) {
        const loud = justSignedIn; justSignedIn = false; needMerge = true;
        const ok = await sync();
        if (loud && user === u) {
            if (ok) UI.toast(`Xin chào${u.displayName ? ', ' + u.displayName : ''}! Nhật ký đã được đồng bộ với tài khoản.`);
            else UI.toast('Đã đăng nhập nhưng chưa đồng bộ được. Sẽ thử lại khi có mạng.', { type: 'error' });
        }
    }
}

// One sync with the account, the only way anything is read from or written to it:
// read the account, combine it with this device (OT.merge: deletions, wipes and history are kept
// from both sides), keep the result here, and write it back only if the account is still the
// version that was read; if another device wrote meanwhile, start again from its copy.
// One sync runs at a time; a call while one runs waits for it and then runs again.
// Returns true when the account holds every change made on this device.
function sync() {
    const run = (running || Promise.resolve()).then(syncOnce, syncOnce);
    running = run;
    run.finally(() => { if (running === run) running = null; });
    return run;
}
async function syncOnce() {
    const u = user, s = session;
    if (!u) return !dirty();
    const live = () => user === u && session === s; // false once signed out (or another account)
    setSync('syncing');
    try {
        for (let attempt = 0; attempt < 4; attempt++) {
            const { data: remote, version } = await pull(u);
            if (!live()) return false;
            const local = OT.load(), r = rev; // read together: r is the change `local` includes
            const mine = owner();
            let next;
            if (mine && mine !== u.uid) next = remote || OT.blank(); // device data belongs to another account
            else next = remote ? OT.merge(local, remote, Date.now()) : local;
            // updatedAt stays the time of the last edit (merge() keeps the later of the two): a
            // sync, above all one the account refused, must not make this copy look newer.
            // Data saved before updatedAt existed gets one now, else an empty copy would tie with it.
            if (!Number.isFinite(next.updatedAt) && (next.challenge || next.history.length)) next.updatedAt = Date.now();
            const send = !remote || !same(next, remote);
            if (!same(next, local)) {
                OT.save(next, true);
                if (!same(content(next), content(local))) notifyApp(); // edits made from now on build on it
            }
            setOwner(u.uid);
            if (send) {
                try { await push(u, next, version); } catch (e) { if (e instanceof Conflict && live()) continue; throw e; }
                if (!live()) return false;
            }
            sentRev = Math.max(sentRev, r); needMerge = false; lastSync = Date.now();
            setSync(dirty() ? 'pending' : 'ok'); // a change saved meanwhile has its own timer (onSaved)
            return !dirty();
        }
        throw new Error('the account kept changing');
    } catch (e) {
        if (!live()) return false;
        console.warn(e);
        setSync('error');
        return false;
    }
}

function onSaved() {
    rev++;
    if (!user) return;
    setSync('pending');
    clearTimeout(pushTimer);
    pushTimer = setTimeout(flush, PUSH_DELAY);
}
// Sends this device's changes (if any). Returns true when the account holds every change.
async function flush() {
    clearTimeout(pushTimer); pushTimer = null;
    if (!user) return !dirty();
    if (!dirty() && !needMerge && !running) return true;
    return sync();
}
// Reads the account: what changed on another device is combined into this one.
async function refresh() {
    if (!user || document.hidden || running) return;
    await sync();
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
    if (dirty() || needMerge || running) {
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
