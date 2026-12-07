// Measures the two layout questions from the review in a real browser:
//  (a) does the header still fit on one row at 360–390 px when the timer chip is shown?
//  (b) does the 7-day countdown (167:59:59) fit, or is it cut off by body { overflow-x: clip }?
import { test, expect } from '@playwright/test';
import { openWith, activeState, scheduledState, H } from './helpers.mjs';

const SEVEN_DAYS = 7 * 24 * H - 60_000; // just under the 7-day limit: the clock shows 167:5x:xx

/** Boxes of the header's children, and whether anything spills over or wraps. */
const measureHeader = (page) => page.evaluate(() => {
    const inner = document.querySelector('.site-header__in');
    const vw = document.documentElement.clientWidth;
    const kids = [...inner.children].filter((el) => getComputedStyle(el).display !== 'none').map((el) => {
        const r = el.getBoundingClientRect();
        return { cls: el.className.split(' ')[0], left: Math.round(r.left), right: Math.round(r.right * 10) / 10, top: Math.round(r.top), height: Math.round(r.height), cut: el.scrollWidth > el.clientWidth + 1 };
    });
    const chipText = document.querySelector('#timer-chip-time');
    return {
        vw, kids,
        innerOverflow: inner.scrollWidth - inner.clientWidth,
        headerHeight: Math.round(document.querySelector('.site-header').getBoundingClientRect().height),
        chip: chipText.textContent,
        brandLines: Math.round(document.querySelector('.brand').getBoundingClientRect().height),
    };
});

const measureCountdown = (page) => page.evaluate(() => {
    const el = document.querySelector('#countdown');
    const r = el.getBoundingClientRect();
    const parent = el.parentElement.getBoundingClientRect();
    return { text: el.textContent, left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), scroll: el.scrollWidth, client: el.clientWidth, parentRight: Math.round(parent.right), vw: document.documentElement.clientWidth, fontSize: getComputedStyle(el).fontSize };
});

for (const [name, data] of [
    ['active journey (23:xx:xx)', activeState()],
    ['scheduled 7 days ahead (167:xx:xx)', scheduledState(SEVEN_DAYS)],
]) {
    test(`(a) header fits on one row with the timer chip — ${name}`, async ({ page }, info) => {
        await openWith(page, '#log', data);
        await expect(page.locator('#timer-chip')).toBeVisible();
        const own = page.viewportSize();
        // the project's viewport plus the widths around the breakpoints (320 = smallest phones)
        for (const width of [own.width, 320, 375, 414, 479, 480, 768, 959, 960, 1024]) {
            await page.setViewportSize({ width, height: own.height });
            const m = await measureHeader(page);
            await info.attach(`header-${width}.png`, { body: await page.locator('.site-header').screenshot(), contentType: 'image/png' });
            const at = `@${width}px: ${JSON.stringify(m.kids)}`;
            expect(m.innerOverflow, `header content wider than the header ${at}`).toBeLessThanOrEqual(0);
            for (const k of m.kids) {
                expect(k.right, `${k.cls} ends past the viewport ${at}`).toBeLessThanOrEqual(m.vw);
                expect(k.left, `${k.cls} starts before the viewport ${at}`).toBeGreaterThanOrEqual(0);
                expect(k.cut, `${k.cls} has cut-off content ${at}`).toBe(false);
            }
            for (let i = 1; i < m.kids.length; i++) expect(m.kids[i].left, `${m.kids[i].cls} overlaps ${m.kids[i - 1].cls} ${at}`).toBeGreaterThanOrEqual(m.kids[i - 1].right - 0.5);
            const mids = m.kids.map((k) => k.top + k.height / 2);
            expect(Math.max(...mids) - Math.min(...mids), `header items are on one row ${at}`).toBeLessThanOrEqual(2);
            expect(m.headerHeight, `header height ${at}`).toBeLessThanOrEqual(72);
        }
    });
}

test('(b) 7-day countdown 167:59:59 is fully visible', async ({ page }, info) => {
    await openWith(page, '#journey', scheduledState(7 * 24 * H - 500));
    await expect(page.locator('#countdown')).toContainText('167');
    const m = await measureCountdown(page);
    await info.attach('countdown.json', { body: JSON.stringify(m, null, 2), contentType: 'application/json' });
    await info.attach('countdown.png', { body: await page.screenshot(), contentType: 'image/png' });
    expect(m.text.replace(/\D/g, '').length, 'shows hhh:mm:ss').toBe(7);
    expect(m.scroll, 'text wider than its box').toBeLessThanOrEqual(m.client + 1);
    expect(m.left).toBeGreaterThanOrEqual(0);
    expect(m.right, 'countdown ends past the viewport (hidden by overflow-x: clip)').toBeLessThanOrEqual(m.vw);
});

test('no page scrolls sideways (overflow hidden by clip is measured per element)', async ({ page }) => {
    for (const [hash, data] of [['#welcome', undefined], ['#journey', scheduledState(SEVEN_DAYS)], ['#log', activeState()], ['#summary', activeState({ startAt: Date.now() - 25 * H, summarySeen: true })]]) {
        await openWith(page, hash, data);
        const wide = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth;
            const out = [];
            for (const el of document.querySelectorAll('.page.is-active *, .site-header *')) {
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('[hidden], .toc, .sr-only, dialog:not([open])')) continue;
                const r = el.getBoundingClientRect();
                if (r.width && (r.right > vw + 0.5 || r.left < -0.5)) out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].join('.')} [${Math.round(r.left)}–${Math.round(r.right)}]`);
            }
            return out.slice(0, 8);
        });
        expect(wide, `elements outside the viewport on ${hash}`).toEqual([]);
    }
});
