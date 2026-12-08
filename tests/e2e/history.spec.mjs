// History: past journeys are kept when a new one starts, can be viewed, exported and deleted.
import { test, expect } from '@playwright/test';
import { openWith, stored, doneState, activeState, checkin, confirmYes, settle, H } from './helpers.mjs';

const past = (id, daysAgo, over = {}) => {
    const s = doneState({ startAt: Date.now() - daysAgo * 24 * H, checkins: [checkin({ id: id + '-e', ts: Date.now() - daysAgo * 24 * H + H, note: 'ghi chú ' + id })], reflection: { q1: 'trả lời ' + id, q2: '', q3: '', q4: '' } });
    return { ...s, challenge: { ...s.challenge, id }, archivedAt: Date.now(), ...over };
};

test('starting a new journey keeps the finished one in history', async ({ page }) => {
    await openWith(page, '#summary', doneState({ checkins: [checkin({ id: 'x1' })], reflection: { q1: 'điều tôi nhận ra', q2: '', q3: '', q4: '' } }));
    await page.locator('#page-summary [data-action="new-journey"]').click();
    await confirmYes(page);
    await expect(page).toHaveURL(/#welcome$/);
    let s = await stored(page);
    expect(s.challenge).toBeNull();
    expect(s.history).toHaveLength(1);
    expect(s.history[0].challenge.id).toBe('c1');
    expect(s.history[0].checkins.map((c) => c.id)).toEqual(['x1']);
    expect(s.history[0].reflection.q1).toBe('điều tôi nhận ra');

    // a second journey: history survives the setup form
    await page.locator('#setup-form input[name="hardest"]').first().check({ force: true });
    await page.locator('#setup-form button[type="submit"]').click();
    await expect(page).toHaveURL(/#journey$/);
    s = await stored(page);
    expect(s.challenge).not.toBeNull();
    expect(s.history).toHaveLength(1);

    await page.goto('./#history');
    await expect(page.locator('#history-list .hist')).toHaveCount(2); // the running one + the past one
    await expect(page.locator('#history-list .hist').first()).toContainText('Đang diễn ra');
});

test('ending a running journey with "new journey" stores it as ended early', async ({ page }) => {
    await openWith(page, '#welcome', activeState());
    await page.locator('#setup-locked [data-action="new-journey"]').click();
    await confirmYes(page);
    const s = await stored(page);
    expect(s.history).toHaveLength(1);
    expect(s.history[0].challenge.endedAt).toBeGreaterThan(s.history[0].challenge.startAt);
});

test('view, export and delete (with undo) a past journey', async ({ page }) => {
    const data = { version: 1, challenge: null, checkins: [], reflection: { q1: '', q2: '', q3: '', q4: '' }, history: [past('old', 10), past('newer', 3)] };
    await openWith(page, '#history', data);
    await expect(page.locator('.stepmeter')).toBeHidden();
    await expect(page.locator('#history-stats .stat').first()).toContainText('2');
    const cards = page.locator('#history-list [data-hist]');
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toHaveAttribute('data-hist', 'newer'); // newest first

    await cards.first().click();
    await page.waitForSelector('#dlg-history[open]', { state: 'attached' });
    await settle(page);
    await expect(page.locator('#hs-body')).toContainText('trả lời newer');
    await expect(page.locator('#hs-body')).toContainText('ghi chú newer');

    const dl = page.waitForEvent('download');
    await page.locator('#hs-json').click();
    const file = await dl;
    expect(file.suggestedFilename()).toMatch(/^offline-tracker-\d{4}-\d\d-\d\d\.json$/);

    await page.locator('#hs-delete').click();
    await confirmYes(page);
    await expect(cards).toHaveCount(1);
    expect((await stored(page)).history.map((h) => h.challenge.id)).toEqual(['old']);
    await page.locator('#toast-action').click();
    await expect(cards).toHaveCount(2);
    expect((await stored(page)).history.map((h) => h.challenge.id)).toEqual(['newer', 'old']);
});

test('"Hoàn tác" after another tab deleted everything does not write the data back', async ({ page, context }) => {
    const data = { version: 1, challenge: null, checkins: [], reflection: { q1: '', q2: '', q3: '', q4: '' }, history: [past('old', 10), past('newer', 3)] };
    await openWith(page, '#history', data);
    const cards = page.locator('#history-list [data-hist]');
    await cards.first().click();
    await page.waitForSelector('#dlg-history[open]', { state: 'attached' });
    await settle(page);
    await page.locator('#hs-delete').click();
    await confirmYes(page);
    await expect(page.locator('#toast-action')).toHaveText('Hoàn tác');

    const other = await context.newPage();
    await other.goto('./#log');
    await other.locator('[data-action="wipe"]').click();
    await confirmYes(other);
    await expect.poll(() => stored(page)).toBeNull();

    await page.locator('#toast-action').click();
    await expect(page.locator('#toast-text')).toContainText('Không thể hoàn tác');
    expect(await stored(page)).toBeNull();
    await expect(cards).toHaveCount(0);
});

test('empty history shows a call to action', async ({ page }) => {
    await openWith(page, '#history');
    await expect(page.locator('#history-list .empty')).toContainText('Chưa có hành trình nào');
});
