// The critical user flows, end to end in a real browser.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openWith, stored, fillCheckin, activeState, doneState, checkin, confirmYes, settle, H } from './helpers.mjs';
import { inspectPDF, inspectPNG } from '../helpers/files.mjs';

const toast = (page) => page.locator('#toast-text');
const openCheckinBtn = (page) => page.locator('[data-action="open-checkin"]:visible').first();
const localInput = (ts) => { const d = new Date(ts), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

test.describe('start, schedule and time passing', () => {
    test('start now: a 24-hour journey begins and the clock runs', async ({ page }) => {
        await page.clock.install({ time: new Date() });
        await openWith(page, '#welcome');
        await page.locator('#setup-form input[name="hardest"]').first().check({ force: true });
        await page.locator('#setup-form button[type="submit"]').click();
        await expect(page).toHaveURL(/#journey$/);
        const s = await stored(page);
        expect(s.challenge.endAt - s.challenge.startAt).toBe(24 * H);
        expect(s.challenge.platforms.length).toBeGreaterThan(0);
        await expect(page.locator('#countdown')).toHaveText(/^2[34]:\d\d:\d\d$/);
        await page.clock.fastForward('01:00:00');
        await expect(page.locator('#countdown')).toHaveText(/^2[23]:\d\d:\d\d$/);
    });

    test('schedule for later: waits, then starts on time', async ({ page }) => {
        const t0 = Date.now();
        await page.clock.install({ time: t0 });
        await openWith(page, '#welcome');
        await page.locator('#setup-form input[name="startMode"][value="later"]').check({ force: true });
        const startAt = Math.ceil((t0 + 2 * H) / 60000) * 60000;
        await page.locator('#start-at').fill(localInput(startAt));
        await page.locator('#setup-form input[name="hardest"]').first().check({ force: true });
        await page.locator('#setup-form button[type="submit"]').click();
        await expect(page).toHaveURL(/#journey$/);
        expect((await stored(page)).challenge.startAt).toBe(startAt);
        await expect(page.locator('#count-sub')).toHaveText('Còn lại tới lúc bắt đầu');
        await expect(openCheckinBtn(page)).toHaveCount(0); // no check-in before the start
        await page.clock.fastForward(startAt - t0 + 2000);
        await expect(toast(page)).toHaveText('Hành trình 24 giờ đã bắt đầu.');
        await expect(page.locator('#count-sub')).toHaveText('Thời gian còn lại');
    });

    test('a start time in the past or beyond 7 days is refused at the field', async ({ page }) => {
        await openWith(page, '#welcome');
        await page.locator('#setup-form input[name="startMode"][value="later"]').check({ force: true });
        await page.locator('#setup-form input[name="hardest"]').first().check({ force: true });
        for (const ts of [Date.now() - H, Date.now() + 8 * 24 * H]) {
            await page.locator('#start-at').fill(localInput(ts));
            await page.locator('#setup-form button[type="submit"]').click();
            await expect(page.locator('#f-start')).toHaveClass(/is-invalid/);
            await expect(page.locator('#f-start')).toHaveAttribute('aria-describedby', 'e-start');
            expect(await stored(page)).toBeNull();
        }
    });

    test('fast-forward to the end of the 24 hours: the summary opens by itself', async ({ page }) => {
        const t0 = Date.now();
        await page.clock.install({ time: t0 });
        await openWith(page, '#journey', activeState({ startAt: t0 - 23 * H }));
        await page.clock.fastForward('01:00:05');
        await expect(page).toHaveURL(/#summary$/);
        await expect(toast(page)).toContainText('Bạn đã đi hết 24 giờ');
        expect((await stored(page)).challenge.summarySeen).toBe(true);
    });
});

test.describe('check-in', () => {
    test('double / triple submit saves exactly one check-in', async ({ page }) => {
        await openWith(page, '#journey', activeState());
        await openCheckinBtn(page).click();
        await fillCheckin(page);
        const submit = page.locator('#ci-submit');
        await submit.click({ clickCount: 3, delay: 0 });
        await page.evaluate(() => { const f = document.querySelector('#checkin-form'); f.requestSubmit(); f.requestSubmit(); });
        await expect(page.locator('#dlg-checkin')).not.toHaveAttribute('open', '');
        await page.waitForTimeout(400);
        expect((await stored(page)).checkins).toHaveLength(1);
        await expect(submit).toBeEnabled();
    });

    test('a check-in started before the end is not saved after the end', async ({ page }) => {
        const t0 = Date.now();
        await page.clock.install({ time: t0 });
        await openWith(page, '#journey', activeState({ startAt: t0 - 24 * H + 3000 }));
        await openCheckinBtn(page).click();
        await fillCheckin(page);
        await page.clock.fastForward(5000);
        await page.locator('#ci-submit').click();
        await expect(toast(page)).toContainText('không được lưu');
        await expect(page).toHaveURL(/#summary$/);
        expect((await stored(page)).checkins).toHaveLength(0);
    });
});

test.describe('delete and undo', () => {
    test('undo restores in the same journey', async ({ page }) => {
        await openWith(page, '#log', activeState({ checkins: [checkin({ id: 'a1' })] }));
        await page.locator('#timeline-list [data-del="a1"]').click();
        await confirmYes(page);
        await expect.poll(async () => (await stored(page)).checkins.length).toBe(0);
        await page.locator('#toast-action').click();
        await expect.poll(async () => (await stored(page)).checkins.map((c) => c.id)).toEqual(['a1']);
        await expect(page.locator('#timeline-list [data-view="a1"]')).toBeFocused();
    });

    test('undo does not bring the entry into a new journey started in another tab', async ({ page, context }) => {
        await openWith(page, '#log', activeState({ checkins: [checkin({ id: 'a1' })] }));
        await page.locator('#timeline-list [data-del="a1"]').click();
        await confirmYes(page);
        await expect(page.locator('#toast-action')).toHaveText('Hoàn tác');

        // second tab: wipe everything and start a new journey through the UI
        const other = await context.newPage();
        await other.goto('./#log');
        await other.locator('[data-action="wipe"]').click();
        await confirmYes(other);
        await expect(other).toHaveURL(/#welcome$/);
        await other.locator('#setup-form input[name="hardest"]').first().check({ force: true });
        await other.locator('#setup-form button[type="submit"]').click();
        await expect(other).toHaveURL(/#journey$/);
        const newId = (await stored(other)).challenge.id;
        expect(newId).not.toBe('c1');

        await page.locator('#toast-action').click();
        await expect(toast(page)).toHaveText('Không thể hoàn tác vì hành trình đã thay đổi.');
        const s = await stored(page);
        expect(s.challenge.id).toBe(newId);
        expect(s.checkins).toHaveLength(0);
    });
});

test.describe('reflection is not lost', () => {
    test('closing the tab right after typing keeps the answer', async ({ page, context }) => {
        await openWith(page, '#summary', doneState());
        await page.locator('#rf-1').click();
        await page.keyboard.type('Gõ xong là đóng tab ngay');
        await page.close({ runBeforeUnload: true }); // well inside the 400 ms autosave delay
        const again = await context.newPage();
        await again.goto('./#summary');
        await expect(again.locator('#rf-1')).toHaveValue('Gõ xong là đóng tab ngay');
    });

    test('reloading right after typing keeps the answer', async ({ page }) => {
        await openWith(page, '#summary', doneState());
        await page.locator('#rf-2').fill('trước khi tải lại');
        await page.reload();
        await expect(page.locator('#rf-2')).toHaveValue('trước khi tải lại');
    });
});

test.describe('broken or blocked storage', () => {
    test('unreadable data: banner, backup kept, original downloadable', async ({ page }) => {
        await openWith(page, '#welcome', '{"challenge": broken');
        const banner = page.locator('#storage-banner');
        await expect(banner).toHaveClass(/is-on/);
        await expect(banner).toContainText('Không đọc được');
        const keys = await page.evaluate(() => Object.keys(localStorage));
        const backupKey = keys.find((k) => k.includes(':corrupt:'));
        expect(backupKey).toBeTruthy();
        const [dl] = await Promise.all([page.waitForEvent('download'), banner.locator('[data-action="download-backup"]').click()]);
        expect(readFileSync(await dl.path(), 'utf8')).toBe('{"challenge": broken');
        // a new journey can be started; the backup stays
        await page.locator('#setup-form input[name="hardest"]').first().check({ force: true });
        await page.locator('#setup-form button[type="submit"]').click();
        await expect(page).toHaveURL(/#journey$/);
        expect(await page.evaluate((k) => localStorage.getItem(k), backupKey)).toBe('{"challenge": broken');
    });

    test('storage blocked: warning shown, the app still works for this visit', async ({ page }) => {
        await page.addInitScript(() => {
            Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } });
        });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto('./#welcome');
        await expect(page.locator('#storage-banner')).toHaveClass(/is-on/);
        await page.locator('#setup-form input[name="hardest"]').first().check({ force: true });
        await page.locator('#setup-form button[type="submit"]').click();
        await expect(page).toHaveURL(/#journey$/);
        await openCheckinBtn(page).click();
        await fillCheckin(page);
        await page.locator('#ci-submit').click();
        await page.goto('./#log');
        await expect(page.locator('#timeline-list .entry')).toHaveCount(1);
        expect(errors).toEqual([]);
    });
});

test.describe('exports', () => {
    const many = () => Array.from({ length: 30 }, (_, i) => checkin({ id: 'x' + i, ts: Date.now() - 20 * H + i * 30 * 60000, choice: i % 3 ? 'resisted' : 'opened', note: i % 4 ? '' : 'Ghi chú tiếng Việt có dấu: ắ ằ ẳ ẵ ặ. '.repeat(6) }));

    test('JSON', async ({ page }) => {
        await openWith(page, '#log', activeState({ checkins: many() }));
        const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#page-log [data-action="export-json"]').click()]);
        expect(dl.suggestedFilename()).toMatch(/^offline-tracker-\d{4}-\d\d-\d\d\.json$/);
        const data = JSON.parse(readFileSync(await dl.path(), 'utf8'));
        expect(data.app).toBe('OFFLINE TRACKER');
        expect(data.checkins).toHaveLength(30);
        expect(data.checkins[0].appLabel).toBe('TikTok');
        await expect(toast(page)).toContainText('Đang tải xuống dữ liệu JSON');
    });

    test('JSON with only history (after "Bắt đầu hành trình mới") holds that history', async ({ page }) => {
        const past = doneState({ checkins: [checkin({ id: 'h1' })] });
        await openWith(page, '#log', { ...past, challenge: null, checkins: [], history: [{ challenge: past.challenge, checkins: past.checkins, reflection: past.reflection, archivedAt: Date.now() }] });
        const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#page-log [data-action="export-json"]').click()]);
        const data = JSON.parse(readFileSync(await dl.path(), 'utf8'));
        expect(data.challenge).toBeNull();
        expect(data.history).toHaveLength(1);
        expect(data.history[0].checkins.map((c) => c.id)).toEqual(['h1']);
    });

    test('PDF', async ({ page }) => {
        await openWith(page, '#summary', doneState({ checkins: many(), reflection: { q1: 'Một', q2: 'Hai', q3: '', q4: 'Bốn' } }));
        const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.locator('#page-summary [data-action="export-pdf"]').click()]);
        expect(dl.suggestedFilename()).toMatch(/^offline-tracker-nhat-ky-.*\.pdf$/);
        const { pages } = inspectPDF(readFileSync(await dl.path()));
        expect(pages).toBeGreaterThan(1);
    });

    test('PNG via the preview dialog', async ({ page }) => {
        await openWith(page, '#summary', doneState({ checkins: many() }));
        await page.locator('#page-summary [data-action="export-png"]').click();
        await expect(page.locator('#dlg-preview')).toHaveAttribute('open', '');
        const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#pv-save').click()]);
        const { width, height } = inspectPNG(readFileSync(await dl.path()));
        expect(width).toBeGreaterThan(500);
        expect(height).toBeGreaterThan(width);
        await page.locator('#dlg-preview [data-close]').first().click();
        await expect(page.locator('#pv-img')).not.toHaveAttribute('src', /.+/);
    });
});

test.describe('offline', () => {
    test('opens offline after visiting the QR image and a 404 page', async ({ page, context }) => {
        await page.goto('./');
        await page.evaluate(() => navigator.serviceWorker.ready);
        await page.reload(); // now controlled by the service worker
        expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
        await page.goto('./qr/offline-tracker-qr.png');
        await page.goto('./khong-ton-tai');
        await expect(page.locator('h1')).toContainText('Không tìm thấy trang');
        await page.waitForTimeout(500); // let the service worker finish its background cache writes

        await context.setOffline(true);
        for (const url of ['./#log', './khong-ton-tai', './#journey']) {
            await page.goto(url);
            await expect(page.locator('#page-journey')).toHaveCount(1); // the app shell, not the 404 page
            await expect(page.locator('.page.is-active')).toHaveCount(1);
        }
        expect(await page.evaluate(() => getComputedStyle(document.querySelector('.tabbar')).position)).toBe('fixed');
        expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/Segoe UI/);
        await context.setOffline(false);
    });
});

test.describe('actions that went stale while a dialog was open', () => {
    const endEarly = async (page) => {
        await page.locator('#end-early').click();
        await page.waitForSelector('#dlg-confirm[open]', { state: 'attached' });
        await settle(page);
    };

    test('end early: another tab deletes everything before "yes" → no crash, nothing written', async ({ page, context }) => {
        const errors = []; page.on('pageerror', (e) => errors.push(e.message));
        await openWith(page, '#journey', activeState());
        await endEarly(page);
        const other = await context.newPage();
        await other.goto('./#log');
        await other.locator('[data-action="wipe"]').click();
        await confirmYes(other);
        await page.locator('#cf-yes').click();
        await page.waitForTimeout(500);
        expect(errors).toEqual([]);
        expect(await stored(page)).toBeNull();
        await expect(page).not.toHaveURL(/#summary$/);
    });

    test('end early: another tab starts a new journey before "yes" → the new one is not ended', async ({ page, context }) => {
        await openWith(page, '#journey', activeState());
        await endEarly(page);
        const other = await context.newPage();
        await other.goto('./#log');
        await other.locator('[data-action="wipe"]').click();
        await confirmYes(other);
        await expect(other).toHaveURL(/#welcome$/);
        await other.locator('#setup-form input[name="hardest"]').first().check({ force: true });
        await other.locator('#setup-form button[type="submit"]').click();
        await expect(other).toHaveURL(/#journey$/);
        await page.locator('#cf-yes').click();
        await page.waitForTimeout(500);
        const s = await stored(page);
        expect(s.challenge.id).not.toBe('c1');
        expect(s.challenge.endedAt).toBeNull();
    });

    test('delete a check-in: another tab deletes it first → "yes" does not delete the next one', async ({ page, context }) => {
        await openWith(page, '#log', activeState({ checkins: [checkin({ id: 'a', ts: Date.now() - 60000 }), checkin({ id: 'b', ts: Date.now() - 30000 })] }));
        await page.locator('#timeline-list [data-del="a"]').click();
        await page.waitForSelector('#dlg-confirm[open]', { state: 'attached' });
        const other = await context.newPage();
        await other.goto('./#log');
        await other.locator('#timeline-list [data-del="a"]').click();
        await confirmYes(other);
        await expect.poll(async () => (await stored(page)).checkins.map((c) => c.id)).toEqual(['b']);
        await settle(page);
        await page.locator('#cf-yes').click();
        await expect(toast(page)).toContainText('không còn trong nhật ký');
        expect((await stored(page)).checkins.map((c) => c.id)).toEqual(['b']);
    });

    test('check-in sheet: another tab starts a new journey before saving → not saved into the new one', async ({ page, context }) => {
        await openWith(page, '#journey', activeState());
        await openCheckinBtn(page).click();
        await fillCheckin(page);
        const other = await context.newPage();
        await other.goto('./#log');
        await other.locator('[data-action="wipe"]').click();
        await confirmYes(other);
        await other.locator('#setup-form input[name="hardest"]').first().check({ force: true });
        await other.locator('#setup-form button[type="submit"]').click();
        await expect(other).toHaveURL(/#journey$/);
        await page.locator('#ci-submit').click();
        await expect(toast(page)).toContainText('Hành trình đã thay đổi');
        const s = await stored(page);
        expect(s.challenge.id).not.toBe('c1');
        expect(s.checkins).toHaveLength(0);
    });

    test('end early: the 24 hours run out before "yes" → recorded as completed, not ended early', async ({ page }) => {
        const t0 = Date.now();
        await page.clock.install({ time: t0 });
        await openWith(page, '#journey', activeState({ startAt: t0 - 24 * H + 3000 }));
        await endEarly(page);
        await page.clock.fastForward(5000);
        await page.locator('#cf-yes').click();
        await page.clock.fastForward(2000);
        await expect(page).toHaveURL(/#summary$/);
        const s = await stored(page);
        expect(s.challenge.endedAt).toBeNull();
        expect(s.challenge.summarySeen).toBe(true);
    });

    test('"Bắt đầu ngay" on a journey that is no longer scheduled changes nothing', async ({ page }) => {
        const data = activeState();
        await openWith(page, '#journey', data);
        await page.evaluate(() => document.querySelector('[data-action="start-now"]').click()); // stale, hidden button
        await page.waitForTimeout(300);
        const s = await stored(page);
        expect(s.challenge.startAt).toBe(data.challenge.startAt);
    });
});
