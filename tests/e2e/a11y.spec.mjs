// Automated accessibility scan (axe-core, WCAG 2.1 A/AA) of every page and the main dialogs.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { openWith, activeState, doneState, scheduledState, checkin, settle, H } from './helpers.mjs';

const scan = async (page, info, name) => {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const found = r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
    await info.attach(`axe-${name}.json`, { body: JSON.stringify(found, null, 2), contentType: 'application/json' });
    expect(found, `axe violations on ${name}`).toEqual([]);
};
const entries = () => [checkin({ id: 'a1', note: 'Một ghi chú' }), checkin({ id: 'a2', ts: Date.now() - 3 * H, choice: 'opened' })];

const pages = [
    ['welcome (new visitor)', '#welcome', undefined],
    ['welcome with errors shown', '#welcome', undefined, async (page) => page.locator('#setup-form button[type="submit"]').click()],
    ['journey (scheduled)', '#journey', scheduledState(3 * H)],
    ['journey (active)', '#journey', activeState({ checkins: entries() })],
    ['log', '#log', activeState({ checkins: entries() })],
    ['summary (locked)', '#summary', activeState()],
    ['summary (done)', '#summary', doneState({ checkins: entries() })],
    ['check-in dialog', '#journey', activeState(), async (page) => page.locator('[data-action="open-checkin"]:visible').first().click()],
    ['check-in dialog with errors', '#journey', activeState(), async (page) => { await page.locator('[data-action="open-checkin"]:visible').first().click(); await page.locator('#ci-submit').click(); }],
    ['confirm dialog', '#log', activeState({ checkins: entries() }), async (page) => page.locator('#timeline-list [data-del="a1"]').click()],
    ['storage warning', '#welcome', '{broken'],
    ['history', '#history', { ...doneState({ checkins: entries() }), history: [{ ...doneState({ startAt: Date.now() - 5 * 24 * H, checkins: entries() }), challenge: { ...doneState().challenge, id: 'old', startAt: Date.now() - 5 * 24 * H, endAt: Date.now() - 4 * 24 * H } }] }],
    ['history dialog', '#history', { version: 1, challenge: null, checkins: [], reflection: { q1: '', q2: '', q3: '', q4: '' }, history: [{ ...doneState({ checkins: entries(), reflection: { q1: 'Câu trả lời', q2: '', q3: '', q4: '' } }) }] }, async (page) => page.locator('[data-hist]').first().click()],
];

for (const [name, hash, data, act] of pages) {
    test(`axe: ${name}`, async ({ page }, info) => {
        await page.emulateMedia({ reducedMotion: 'reduce' }); // no half-faded elements during the scan
        await openWith(page, hash, data);
        if (act) { await act(page); await settle(page); await page.waitForTimeout(100); }
        await scan(page, info, name.replace(/\W+/g, '-'));
    });
}
