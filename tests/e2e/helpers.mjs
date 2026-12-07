// Shared helpers for the Playwright tests.
export const KEY = 'offline-tracker:v1';
export const H = 3600000;

export const checkin = (over = {}) => {
    const t = Date.now();
    return { id: 'e' + Math.random().toString(36).slice(2, 8), ts: t - H, app: 'tiktok', context: 'rest', feeling: 'bored', choice: 'resisted', note: '', createdAt: t - H, updatedAt: null, ...over };
};

/** Stored state; journey runs from startAt for 24 h (or as given). */
export function stateWith({ startAt = Date.now() - 2 * H, endAt, endedAt = null, summarySeen = false, checkins = [], reflection } = {}) {
    return {
        version: 1,
        challenge: { id: 'c1', platforms: ['tiktok', 'facebook'], hardest: 'idle', hardestOther: '', startAt, endAt: endAt ?? startAt + 24 * H, endedAt, createdAt: startAt, summarySeen },
        checkins,
        reflection: reflection || { q1: '', q2: '', q3: '', q4: '' },
    };
}
export const activeState = (o = {}) => stateWith(o);
export const doneState = (o = {}) => stateWith({ startAt: Date.now() - 25 * H, summarySeen: true, ...o });
export const scheduledState = (ms, o = {}) => stateWith({ startAt: Date.now() + ms, ...o });

/** Opens the app at `hash` with `data` in localStorage (written before any app script runs). */
export async function openWith(page, hash, data) {
    await page.goto('about:blank');
    await page.addInitScript(([k, v]) => {
        // only on the first load of this test, so reloads keep what the app saved
        if (!sessionStorage.getItem('ot-seeded')) {
            sessionStorage.setItem('ot-seeded', '1');
            localStorage.clear();
            if (v !== null) localStorage.setItem(k, v);
        }
    }, [KEY, data === undefined ? null : typeof data === 'string' ? data : JSON.stringify(data)]);
    await page.goto('./' + hash);
    await page.waitForSelector('.page.is-active');
}

export const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);

/** Fills the four required check-in groups with their first option. */
export async function fillCheckin(page) {
    await page.waitForSelector('#dlg-checkin[open]', { state: 'attached' });
    await settle(page);
    for (const k of ['app', 'context', 'feeling', 'choice']) await page.locator(`#checkin-form input[name="${k}"]`).first().check({ force: true });
}

/** Waits until open dialogs have finished their opening animation (clicks mid-animation can miss). */
export async function settle(page) {
    await page.waitForFunction(() => [...document.querySelectorAll('dialog[open]')]
        .flatMap((d) => d.getAnimations({ subtree: true }))
        .every((a) => a.playState !== 'running'));
}

/** Clicks a button that opens a dialog, then waits for the dialog to settle. */
export async function openDialogWith(page, locator) {
    await locator.click();
    await page.waitForSelector('dialog[open]', { state: 'attached' });
    await settle(page);
}

/** Confirms the open confirm dialog. */
export async function confirmYes(page) {
    await page.waitForSelector('#dlg-confirm[open]', { state: 'attached' });
    await settle(page);
    await page.locator('#cf-yes').click();
    await page.waitForSelector('#dlg-confirm:not([open])', { state: 'attached' });
}
