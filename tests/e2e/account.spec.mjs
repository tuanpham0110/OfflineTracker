// Optional account (js/account.js). Firebase is replaced by fakes: the Auth SDK by a small module
// served through page.route, Firestore by an in-memory REST endpoint shared by every "device"
// (browser context) of a test, so the whole sign-in → sync → second device → sign-out flow runs.
import { test, expect } from '@playwright/test';
import { openWith, stored, activeState, doneState, checkin, confirmYes, settle, fillCheckin, KEY, H } from './helpers.mjs';

const FAKE_APP = 'export function initializeApp(c) { return { options: c }; }';
const FAKE_AUTH = `
const listeners = [];
const accounts = () => JSON.parse(sessionStorage.getItem('fake-accounts') || '{}');
let current = JSON.parse(sessionStorage.getItem('fake-user') || 'null');
const wrap = (u) => u && { ...u, getIdToken: async () => 'token-' + u.uid };
function set(u) { current = u; sessionStorage.setItem('fake-user', JSON.stringify(u)); listeners.forEach((f) => f(wrap(u))); }
const fail = (code) => { const e = new Error(code); e.code = code; throw e; };
export function getAuth() { return {}; }
export function onAuthStateChanged(a, f) { listeners.push(f); setTimeout(() => f(wrap(current)), 0); return () => {}; }
export class GoogleAuthProvider { setCustomParameters() {} }
export async function signInWithPopup() { const u = { uid: 'g-lan', email: 'lan@example.com', displayName: 'Lan', photoURL: null }; set(u); return { user: wrap(u) }; }
export async function createUserWithEmailAndPassword(a, email, pw) {
    const acc = accounts(); if (acc[email]) fail('auth/email-already-in-use'); if (pw.length < 6) fail('auth/weak-password');
    acc[email] = { pw, uid: 'e-' + email }; sessionStorage.setItem('fake-accounts', JSON.stringify(acc));
    const u = { uid: acc[email].uid, email, displayName: null, photoURL: null }; set(u); return { user: wrap(u) };
}
export async function signInWithEmailAndPassword(a, email, pw) {
    if (email === 'minh@example.com' && pw === 'matkhau123') { const u = { uid: 'e-minh', email, displayName: 'Minh', photoURL: null }; set(u); return { user: wrap(u) }; }
    fail('auth/invalid-credential');
}
export async function updateProfile(u, p) { set({ ...current, ...p }); }
export async function sendPasswordResetEmail() {}
export async function signOut() { set(null); }
`;
const CONFIG = "window.OT_FIREBASE = { apiKey: 'test', authDomain: 'demo.firebaseapp.com', projectId: 'demo', appId: '1' };";

/** In-memory Firestore: one document per uid, with updateTime and write preconditions. */
function fakeFirestore() {
    const docs = new Map(), times = new Map();
    let clock = 0;
    const fail = (route, cors, status, code) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: { status: code } }) });
    const handler = async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        const uid = decodeURIComponent(url.pathname.split('/').pop());
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, PATCH, OPTIONS' };
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
        if (req.headers().authorization !== 'Bearer token-' + uid) return route.fulfill({ status: 403, headers: cors, body: '{}' });
        if (req.method() === 'GET') {
            const d = docs.get(uid);
            return d ? route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ fields: d, updateTime: times.get(uid) }) }) : route.fulfill({ status: 404, headers: cors, body: '{}' });
        }
        const at = url.searchParams.get('currentDocument.updateTime'), exists = url.searchParams.get('currentDocument.exists');
        if (exists === 'false' && docs.has(uid)) return fail(route, cors, 409, 'ALREADY_EXISTS');
        if (at && times.get(uid) !== at) return fail(route, cors, 400, 'FAILED_PRECONDITION');
        docs.set(uid, JSON.parse(req.postData()).fields);
        times.set(uid, `2026-01-01T00:00:00.${String(++clock).padStart(6, '0')}Z`);
        return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{}' });
    };
    const data = (uid) => { const d = docs.get(uid); return d ? JSON.parse(d.data.stringValue) : null; };
    const seed = (uid, v) => { docs.set(uid, { data: { stringValue: JSON.stringify(v) }, updatedAt: { integerValue: String(v.updatedAt) } }); times.set(uid, `2025-01-01T00:00:00.${String(++clock).padStart(6, '0')}Z`); };
    return { handler, data, docs, seed };
}

async function withFirebase(context, fs) {
    await context.route('**/js/firebase-config.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG }));
    await context.route('**/vendor/firebase-13.4.0/firebase-app.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_APP }));
    await context.route('**/vendor/firebase-13.4.0/firebase-auth.js', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_AUTH }));
    await context.route('https://firestore.googleapis.com/**', fs.handler);
}
// the service worker would answer from its cache and skip the routes above
test.use({ serviceWorkers: 'block' });

const openAccount = async (page) => {
    await page.locator('#menu-btn').click();
    await page.locator('.acct-card').click();
    await page.waitForSelector('#dlg-account[open]', { state: 'attached' });
    await settle(page);
};

test('without a Firebase configuration there is no sign-in anywhere', async ({ page }) => {
    await openWith(page, '#welcome');
    await expect(page.locator('html')).not.toHaveClass(/cloud-on/);
    for (const sel of ['#acct-head', '.acct-card', '#acct-note-text']) await expect(page.locator(sel)).toBeHidden();
});

test('sign in with Google: device data goes to the account and back on a second device', async ({ page, context, browser }) => {
    const fs = fakeFirestore();
    await withFirebase(context, fs);
    await openWith(page, '#journey', activeState({ checkins: [checkin({ id: 'k1', note: 'trước khi đăng nhập' })] }));
    await expect(page.locator('html')).toHaveClass(/cloud-on/);
    await expect(page.locator('#acct-note-text')).toContainText('Đăng nhập');

    await openAccount(page);
    await page.locator('#ac-google').click();
    await expect(page.locator('#toast-text')).toContainText('Xin chào, Lan');
    await expect(page.locator('html')).toHaveClass(/signed-in/);
    expect(fs.data('g-lan').checkins.map((c) => c.id)).toEqual(['k1']);
    expect(await page.evaluate((k) => localStorage.getItem(k + ':owner'), KEY)).toBe('g-lan');
    await expect(page.locator('#acct-drawer-name')).toHaveText('Lan');

    // a new check-in is sent to the account shortly after
    await page.locator('[data-action="open-checkin"]:visible').first().click();
    await fillCheckin(page);
    await page.locator('#ci-submit').click();
    await expect.poll(() => fs.data('g-lan').checkins.length).toBe(2);

    // second device: empty, signs in, gets the journey
    const ctx2 = await browser.newContext({ serviceWorkers: 'block' });
    await withFirebase(ctx2, fs);
    const p2 = await ctx2.newPage();
    await openWith(p2, '#journey');
    await expect(p2.locator('#journey-none')).toBeVisible();
    await openAccount(p2);
    await p2.locator('#ac-google').click();
    await expect(p2.locator('#journey-main')).toBeVisible();
    expect((await stored(p2)).checkins).toHaveLength(2);

    // device 2 ends the journey and starts over: device 1 picks it up when its tab is shown again
    await p2.goto('./#welcome');
    await p2.locator('#setup-locked [data-action="new-journey"]').click();
    await confirmYes(p2);
    await expect.poll(() => fs.data('g-lan').history.length).toBe(1);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(async () => (await stored(page))?.history?.length).toBe(1);
    await page.goto('./#history');
    await expect(page.locator('#history-list [data-hist]')).toHaveCount(1);
    await ctx2.close();
});

test('signing in merges: a journey from the account and one from this device are both kept', async ({ page, context }) => {
    const fs = fakeFirestore();
    const remote = { ...doneState({ startAt: Date.now() - 5 * 24 * H }), history: [], updatedAt: Date.now() - 1000 };
    remote.challenge.id = 'from-account';
    fs.seed('e-minh', remote);
    await withFirebase(context, fs);
    await openWith(page, '#welcome', { ...activeState(), updatedAt: Date.now() });

    await openAccount(page);
    await page.locator('#ac-email').fill('minh@example.com');
    await page.locator('#ac-pass').fill('sai');
    await page.locator('#ac-submit').click();
    await expect(page.locator('#ac-error')).toContainText('Email hoặc mật khẩu chưa đúng');
    await page.locator('#ac-pass').fill('matkhau123');
    await page.locator('#ac-submit').click();
    await expect(page.locator('html')).toHaveClass(/signed-in/);

    await expect.poll(async () => (await stored(page))?.history?.map((h) => h.challenge.id)).toEqual(['from-account']);
    expect((await stored(page)).challenge.id).toBe('c1'); // this device changed last: its journey stays current
    expect(fs.data('e-minh').history.map((h) => h.challenge.id)).toEqual(['from-account']);
});

test('sign out removes the journal from this device, not from the account', async ({ page, context }) => {
    const fs = fakeFirestore();
    await withFirebase(context, fs);
    await openWith(page, '#log', activeState({ checkins: [checkin({ id: 'k1' })] }));
    await openAccount(page);
    await page.locator('#ac-google').click();
    await expect(page.locator('html')).toHaveClass(/signed-in/);
    await expect.poll(() => fs.data('g-lan') && fs.data('g-lan').checkins.length).toBe(1);

    await openAccount(page);
    await expect(page.locator('#ac-in')).toBeVisible();
    await page.locator('#ac-signout').click();
    await confirmYes(page);
    await expect(page.locator('html')).not.toHaveClass(/signed-in/);
    expect(await stored(page)).toBeNull();
    expect(await page.evaluate((k) => localStorage.getItem(k + ':owner'), KEY)).toBeNull();
    expect(fs.data('g-lan').checkins).toHaveLength(1);
    await expect(page.locator('#log-stats .empty')).toBeVisible();
});

test('"Xóa toàn bộ" empties the account, reaches the other device and is not undone by signing in again', async ({ page, context, browser }) => {
    const fs = fakeFirestore();
    await withFirebase(context, fs);
    await openWith(page, '#log', activeState({ checkins: [checkin({ id: 'k1' })] }));
    await openAccount(page);
    await page.locator('#ac-google').click();
    await expect.poll(() => fs.data('g-lan') && fs.data('g-lan').checkins.length).toBe(1);

    // second device, signed in with the same data
    const ctx2 = await browser.newContext({ serviceWorkers: 'block' });
    await withFirebase(ctx2, fs);
    const p2 = await ctx2.newPage();
    await openWith(p2, '#log');
    await openAccount(p2);
    await p2.locator('#ac-google').click();
    await expect.poll(async () => (await stored(p2)) && (await stored(p2)).checkins.length).toBe(1);

    // device 1 deletes everything
    await page.goto('./#log');
    await page.locator('[data-action="wipe"]').click();
    await confirmYes(page);
    await expect.poll(() => fs.data('g-lan').challenge).toBeNull();
    expect(fs.data('g-lan').checkins).toHaveLength(0);
    expect(Number.isFinite(fs.data('g-lan').updatedAt)).toBe(true);

    // device 2 takes the empty copy when its tab is shown again
    await p2.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(async () => (await stored(p2))?.challenge).toBeNull();
    expect((await stored(p2)).checkins).toHaveLength(0);

    // a third device that still holds the old journal signs in: the old journal does not come back
    const ctx3 = await browser.newContext({ serviceWorkers: 'block' });
    await withFirebase(ctx3, fs);
    const p3 = await ctx3.newPage();
    await openWith(p3, '#log', { ...activeState({ checkins: [checkin({ id: 'k1' })] }), updatedAt: Date.now() - 60000 });
    await openAccount(p3);
    await p3.locator('#ac-google').click();
    await expect(p3.locator('html')).toHaveClass(/signed-in/);
    await expect.poll(async () => (await stored(p3))?.challenge).toBeNull();
    expect(fs.data('g-lan').challenge).toBeNull();
    expect(fs.data('g-lan').history).toHaveLength(0);
    await ctx2.close(); await ctx3.close();
});

test('a first sync that failed is done in full on the next try, with the changes from this device', async ({ page, context }) => {
    const fs = fakeFirestore();
    const remote = { ...doneState({ startAt: Date.now() - 5 * 24 * H }), history: [], updatedAt: Date.now() - 1000 };
    remote.challenge.id = 'from-account';
    fs.seed('g-lan', remote);
    await withFirebase(context, fs);
    let offline = true;
    await context.route('https://firestore.googleapis.com/**', (r) => (offline ? r.abort() : fs.handler(r)));
    await openWith(page, '#log', { ...activeState({ checkins: [checkin({ id: 'k1' })] }), updatedAt: Date.now() });
    await openAccount(page);
    await page.locator('#ac-google').click();
    await expect(page.locator('#toast-text')).toContainText('chưa đồng bộ được');

    offline = false;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => fs.data('g-lan').challenge.id).toBe('c1');
    expect(fs.data('g-lan').checkins.map((c) => c.id)).toEqual(['k1']);
    expect(fs.data('g-lan').history.map((h) => h.challenge.id)).toEqual(['from-account']);
});

test('a reply that arrives after signing out does not put the journal back', async ({ page, context }) => {
    const fs = fakeFirestore();
    await withFirebase(context, fs);
    const held = [];
    let hold = false;
    await context.route('https://firestore.googleapis.com/**', (r) => (hold && r.request().method() === 'GET' ? held.push(r) : fs.handler(r)));
    await openWith(page, '#log', activeState({ checkins: [checkin({ id: 'k1', note: 'riêng tư' })] }));
    await openAccount(page);
    await page.locator('#ac-google').click();
    await expect.poll(() => fs.data('g-lan') && fs.data('g-lan').checkins.length).toBe(1);

    await openAccount(page);
    await page.locator('#ac-signout').click();
    await page.waitForSelector('#dlg-confirm[open]', { state: 'attached' });
    // while "Đăng xuất?" is open, a read of the account starts and its reply is held back
    hold = true;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => held.length).toBe(1);
    await settle(page);
    await page.locator('#cf-yes').click();
    await expect(page.locator('html')).not.toHaveClass(/signed-in/);
    expect(await stored(page)).toBeNull();

    hold = false;
    await Promise.all(held.map((r) => fs.handler(r)));
    await page.waitForTimeout(500);
    expect(await stored(page)).toBeNull();
    expect(await page.evaluate((k) => localStorage.getItem(k + ':owner'), KEY)).toBeNull();
});

test('a device that was offline does not overwrite what another device did meanwhile', async ({ page, context, browser }) => {
    const fs = fakeFirestore();
    await withFirebase(context, fs);
    await openWith(page, '#journey', activeState({ checkins: [checkin({ id: 'k1' })] }));
    await openAccount(page);
    await page.locator('#ac-google').click();
    await expect.poll(() => fs.data('g-lan') && fs.data('g-lan').checkins.length).toBe(1);

    // device 2 signs in, then loses the connection and records a check-in
    const ctx2 = await browser.newContext({ serviceWorkers: 'block' });
    await withFirebase(ctx2, fs);
    let offline = false;
    await ctx2.route('https://firestore.googleapis.com/**', (r) => (offline ? r.abort() : fs.handler(r)));
    const p2 = await ctx2.newPage();
    await openWith(p2, '#journey');
    await openAccount(p2);
    await p2.locator('#ac-google').click();
    await expect.poll(async () => (await stored(p2)) && (await stored(p2)).checkins.length).toBe(1);
    offline = true;
    await p2.locator('[data-action="open-checkin"]:visible').first().click();
    await fillCheckin(p2);
    await p2.locator('#ci-submit').click();
    await expect(p2.locator('html')).toHaveClass(/sync-error/);

    // meanwhile device 1 records one too: device 2 coming back keeps both
    await page.locator('[data-action="open-checkin"]:visible').first().click();
    await fillCheckin(page);
    await page.locator('#ci-submit').click();
    await expect.poll(() => fs.data('g-lan').checkins.length).toBe(2);
    offline = false;
    await p2.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(() => fs.data('g-lan').checkins.length).toBe(3);
    await expect.poll(async () => (await stored(p2))?.checkins.length).toBe(3);

    // device 2 offline again with a change; device 1 deletes everything: the deletion stays
    offline = true;
    await p2.locator('[data-action="open-checkin"]:visible').first().click();
    await fillCheckin(p2);
    await p2.locator('#ci-submit').click();
    await expect(p2.locator('html')).toHaveClass(/sync-error/);
    await page.goto('./#log');
    await page.locator('[data-action="wipe"]').click();
    await confirmYes(page);
    await expect.poll(() => fs.data('g-lan').challenge).toBeNull();
    offline = false;
    await p2.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(async () => (await stored(p2))?.challenge).toBeNull();
    await p2.waitForTimeout(500);
    expect(fs.data('g-lan').challenge).toBeNull();
    expect(fs.data('g-lan').checkins).toHaveLength(0);
    expect(Number.isFinite(fs.data('g-lan').wipedAt)).toBe(true);
    await ctx2.close();
});

test('a write refused because another device wrote first does not undo what that device did', async ({ page, context }) => {
    const fs = fakeFirestore();
    await withFirebase(context, fs);
    let beforePatch = null;
    await context.route('https://firestore.googleapis.com/**', async (r) => {
        if (r.request().method() === 'PATCH' && beforePatch) { const f = beforePatch; beforePatch = null; await f(); }
        return fs.handler(r);
    });
    await openWith(page, '#journey', activeState({ checkins: [checkin({ id: 'k1' })] }));
    await openAccount(page);
    await page.locator('#ac-google').click();
    await expect.poll(() => fs.data('g-lan') && fs.data('g-lan').checkins.length).toBe(1);

    // a check-in here; just before it is written, another device (edited a moment later) ends the journey
    await page.locator('[data-action="open-checkin"]:visible').first().click();
    await fillCheckin(page);
    await page.locator('#ci-submit').click();
    const edited = (await stored(page)).updatedAt;
    const ended = Date.now();
    beforePatch = async () => {
        const other = fs.data('g-lan');
        other.challenge.endedAt = ended; other.challenge.summarySeen = true; other.updatedAt = edited + 1;
        fs.seed('g-lan', other);
    };
    await expect.poll(() => fs.data('g-lan').checkins.length).toBe(2);
    expect(beforePatch).toBeNull(); // the first write was refused and done again
    expect(fs.data('g-lan').challenge.endedAt).toBe(ended);
    await expect.poll(async () => (await stored(page))?.challenge?.endedAt).toBe(ended);
});

test('creating an account with a short password shows the reason', async ({ page, context }) => {
    await withFirebase(context, fakeFirestore());
    await openWith(page, '#welcome');
    await openAccount(page);
    await page.locator('#ac-mode').click();
    await expect(page.locator('#ac-title')).toHaveText('Tạo tài khoản');
    await page.locator('#ac-email').fill('moi@example.com');
    await page.locator('#ac-pass').fill('123');
    await page.locator('#ac-submit').click();
    await expect(page.locator('#ac-error')).toContainText('ít nhất 6 ký tự');
    await page.locator('#ac-name').fill('Người Mới');
    await page.locator('#ac-pass').fill('123456');
    await page.locator('#ac-submit').click();
    await expect(page.locator('#acct-drawer-name')).toHaveText('Người Mới');
});

test('signed in with a running journey, the header still fits from 960px', async ({ page, context }) => {
    await withFirebase(context, fakeFirestore());
    await openWith(page, '#journey', activeState());
    await openAccount(page);
    await page.locator('#ac-google').click();
    await expect(page.locator('html')).toHaveClass(/signed-in/);
    for (const width of [960, 1100, 1366]) {
        await page.setViewportSize({ width, height: 800 });
        const boxes = await page.evaluate(() => ['.brand', '#timer-chip', '.desk-nav', '#acct-head', '#menu-btn'].map((s) => {
            const r = document.querySelector(s).getBoundingClientRect();
            return { s, left: r.left, right: r.right, mid: (r.top + r.bottom) / 2 };
        }));
        for (let i = 1; i < boxes.length; i++) expect(boxes[i].left, `${boxes[i].s} overlaps ${boxes[i - 1].s} at ${width}px`).toBeGreaterThanOrEqual(boxes[i - 1].right - 0.5);
        expect(boxes.at(-1).right).toBeLessThanOrEqual(width);
        for (const b of boxes) expect(Math.abs(b.mid - boxes[0].mid), `${b.s} on the same row at ${width}px`).toBeLessThanOrEqual(4);
    }
});
