import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadOT, memoryStorage } from '../helpers/browser-env.mjs';

const H = 3600000;
const KEY = 'offline-tracker:v1';
const challenge = (over = {}) => ({ id: 'c1', platforms: ['tiktok'], hardest: 'idle', hardestOther: '', startAt: 1000, endAt: 1000 + 24 * H, endedAt: null, createdAt: 1000, summarySeen: false, ...over });
const checkin = (over = {}) => ({ id: 'e1', ts: 5000, app: 'tiktok', context: 'rest', feeling: 'bored', choice: 'resisted', note: '', createdAt: 5000, updatedAt: null, ...over });

describe('sanitize', () => {
    const OT = loadOT(['store']);

    test('anything that is not an object becomes a blank state', () => {
        for (const v of [null, undefined, 42, 'x', true]) assert.deepEqual(OT.sanitize(v), OT.blank());
    });

    test('keeps a valid challenge as is', () => {
        const c = challenge({ platforms: ['tiktok', 'instagram'], endedAt: 2000, summarySeen: true });
        assert.deepEqual(OT.sanitize({ challenge: c }).challenge, c);
    });

    test('drops a challenge with missing, non-finite or reversed times', () => {
        for (const bad of [{ startAt: 'x' }, { endAt: NaN }, { endAt: Infinity }, { endAt: 1000 }, { endAt: 500 }, { startAt: undefined }]) {
            assert.equal(OT.sanitize({ challenge: challenge(bad) }).challenge, null, JSON.stringify(bad));
        }
        assert.equal(OT.sanitize({ challenge: 'yes' }).challenge, null);
    });

    test('filters unknown values and clamps text in the challenge', () => {
        const c = OT.sanitize({ challenge: challenge({ id: 7, platforms: ['tiktok', 'myspace', null], hardest: 'nope', hardestOther: 'x'.repeat(500), endedAt: 'soon', createdAt: undefined }) }).challenge;
        assert.equal(c.id, '7');
        assert.deepEqual(c.platforms, ['tiktok']);
        assert.equal(c.hardest, '');
        assert.equal(c.hardestOther.length, 200);
        assert.equal(c.endedAt, null);
        assert.equal(c.createdAt, c.startAt);
        assert.deepEqual(OT.sanitize({ challenge: challenge({ platforms: 'tiktok' }) }).challenge.platforms, []);
    });

    test('gives a challenge without id a fresh one', () => {
        const c = OT.sanitize({ challenge: challenge({ id: '' }) }).challenge;
        assert.match(c.id, /\S{8,}/);
    });

    test('drops check-ins without id or finite time; unknown options fall back', () => {
        const out = OT.sanitize({ checkins: [
            checkin(), null, 'x', checkin({ id: '' }), checkin({ id: 'e2', ts: NaN }), checkin({ id: 'e3', ts: '5' }),
            checkin({ id: 'e4', app: 'x"] , *', context: 'moon', feeling: 1, choice: 'maybe', note: 'n'.repeat(2000), createdAt: 'a', updatedAt: 'b' }),
        ] }).checkins;
        assert.deepEqual(out.map((c) => c.id), ['e1', 'e4']);
        assert.deepEqual(out[0], checkin());
        const e4 = out[1];
        assert.equal(e4.app, 'unknown'); assert.equal(e4.context, 'other'); assert.equal(e4.feeling, 'other'); assert.equal(e4.choice, 'resisted');
        assert.equal(e4.note.length, 1000);
        assert.equal(e4.createdAt, e4.ts); assert.equal(e4.updatedAt, null);
    });

    test('reflection: only q1–q4 strings, clamped to 3000 characters', () => {
        const r = OT.sanitize({ reflection: { q1: 'a', q2: 5, q3: 'c'.repeat(4000), q9: 'x' } }).reflection;
        assert.deepEqual(Object.keys(r), ['q1', 'q2', 'q3', 'q4']);
        assert.equal(r.q1, 'a'); assert.equal(r.q2, ''); assert.equal(r.q3.length, 3000); assert.equal(r.q4, '');
    });

    test('drops extra keys and is not open to prototype pollution', () => {
        const out = OT.sanitize(JSON.parse('{"__proto__": {"polluted": 1}, "extra": 1, "checkins": [{"id": "e1", "ts": 1, "__proto__": {"polluted": 2}}]}'));
        assert.deepEqual(Object.keys(out), ['version', 'challenge', 'checkins', 'reflection']);
        assert.equal({}.polluted, undefined);
        assert.equal(out.checkins[0].polluted, undefined);
    });
});

describe('stats', () => {
    const OT = loadOT(['store']);
    // local time, so the 3-hour windows do not depend on the machine's time zone
    const at = (h, m = 0) => new Date(2026, 0, 15, h, m).getTime();

    test('no check-ins', () => {
        const s = OT.stats([]);
        assert.equal(s.total, 0); assert.equal(s.opened, 0); assert.equal(s.notOpened, 0);
        assert.deepEqual(s.topApp.labels, []); assert.equal(s.topApp.count, 0);
    });

    test('counts, most frequent value and opened / not opened', () => {
        const s = OT.stats([
            checkin({ app: 'tiktok', choice: 'opened' }), checkin({ app: 'tiktok', choice: 'resisted' }),
            checkin({ app: 'facebook', choice: 'switched' }), checkin({ app: 'tiktok', choice: 'necessary' }),
        ]);
        assert.equal(s.total, 4); assert.equal(s.opened, 1); assert.equal(s.notOpened, 3);
        assert.deepEqual(s.topApp.labels, ['TikTok']); assert.equal(s.topApp.count, 3);
        assert.deepEqual(s.topApp.counts, { tiktok: 3, facebook: 1 });
    });

    test('a tie lists every winner, in option order', () => {
        const s = OT.stats([checkin({ feeling: 'stress' }), checkin({ feeling: 'bored' })]);
        assert.deepEqual(s.topFeeling.labels, ['Buồn chán', 'Căng thẳng']);
    });

    test('3-hour windows use the local hour, edges included', () => {
        const s = OT.stats([at(0, 0), at(2, 59), at(3, 0), at(23, 59)].map((ts, i) => checkin({ id: 'w' + i, ts })));
        assert.deepEqual(s.topWindow.counts, { 0: 2, 1: 1, 7: 1 });
        assert.deepEqual(s.topWindow.labels, ['00:00 – 03:00']);
    });
});

describe('status / endOf / endedEarly', () => {
    const OT = loadOT(['store']);
    const c = challenge({ startAt: 1000, endAt: 1000 + 24 * H });
    test('status over time', () => {
        assert.equal(OT.status(null, 0), 'none');
        assert.equal(OT.status(c, 999), 'scheduled');
        assert.equal(OT.status(c, 1000), 'active');
        assert.equal(OT.status(c, c.endAt - 1), 'active');
        assert.equal(OT.status(c, c.endAt), 'done');
        assert.equal(OT.status({ ...c, endedAt: 2000 }, 1500), 'done');
    });
    test('end time and "ended early"', () => {
        assert.equal(OT.endOf(c), c.endAt);
        assert.equal(OT.endOf({ ...c, endedAt: 5000 }), 5000);
        assert.equal(OT.endOf({ ...c, endedAt: c.endAt + H }), c.endAt);
        assert.equal(OT.endedEarly(c), false);
        assert.equal(OT.endedEarly({ ...c, endedAt: 5000 }), true);
        assert.equal(OT.endedEarly({ ...c, endedAt: c.endAt }), false);
        assert.equal(OT.endedEarly(null), false);
    });
});

describe('load / save with broken or blocked storage', () => {
    test('round trip', () => {
        const ls = memoryStorage();
        const OT = loadOT(['store'], { localStorage: ls });
        const d = { ...OT.blank(), challenge: challenge() };
        assert.equal(OT.save(d), true);
        assert.deepEqual(loadOT(['store'], { localStorage: ls }).load(), d);
    });

    test('unreadable JSON is copied to a backup key, never overwritten', () => {
        const ls = memoryStorage({ [KEY]: '{"challenge": broken' });
        const OT = loadOT(['store'], { localStorage: ls });
        assert.deepEqual(OT.load(), OT.blank());
        const info = OT.corruption();
        assert.ok(info && info.backupKey.startsWith(KEY + ':corrupt:'));
        assert.equal(ls.getItem(info.backupKey), '{"challenge": broken');
        assert.equal(ls.getItem(KEY), null);
        assert.equal(OT.backup(), '{"challenge": broken');
        assert.equal(OT.save(OT.blank()), true); // a new journey may be saved; the backup stays
        assert.equal(ls.getItem(info.backupKey), '{"challenge": broken');
    });

    test('valid JSON of the wrong shape is treated as corrupted too', () => {
        for (const raw of ['[]', '"text"', 'null', '42']) {
            const OT = loadOT(['store'], { localStorage: memoryStorage({ [KEY]: raw }) });
            OT.load();
            assert.ok(OT.corruption(), raw);
        }
    });

    test('when the backup cannot be written, saving is refused until wipe()', () => {
        const ls = memoryStorage({ [KEY]: '{bad' }, { failOn: (k) => k.includes(':corrupt:') });
        const OT = loadOT(['store'], { localStorage: ls });
        OT.load();
        assert.equal(OT.corruption().backupKey, null);
        assert.equal(OT.backup(), '{bad');
        assert.equal(OT.save(OT.blank()), false);
        assert.equal(ls.getItem(KEY), '{bad');
        OT.dismissCorruption();
        assert.ok(OT.corruption(), 'cannot be dismissed while saving is refused');
        OT.wipe();
        assert.equal(OT.corruption(), null);
        assert.equal(OT.save(OT.blank()), true);
    });

    test('blocked storage: works in memory, is not reported as corruption', () => {
        const blocked = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); }, removeItem() { throw new Error('SecurityError'); }, key: () => null, length: 0 };
        const OT = loadOT(['store'], { localStorage: blocked });
        assert.deepEqual(OT.load(), OT.blank());
        assert.equal(OT.corruption(), null);
        assert.equal(OT.probe(), false);
        const d = { ...OT.blank(), challenge: challenge() };
        assert.equal(OT.save(d), false);
        assert.deepEqual(OT.load(), d, 'kept in memory for this session');
        assert.doesNotThrow(() => OT.wipe());
    });

    test('wipe() removes the data and every backup, nothing else', () => {
        const ls = memoryStorage({ [KEY]: '{}', [KEY + ':corrupt:1']: 'a', [KEY + ':corrupt:2']: 'b', other: 'keep' });
        loadOT(['store'], { localStorage: ls }).wipe();
        assert.deepEqual(Object.keys(ls.data), ['other']);
    });
});
