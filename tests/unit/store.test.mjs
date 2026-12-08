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
        assert.deepEqual(Object.keys(out), ['version', 'challenge', 'checkins', 'reflection', 'history']);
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

describe('history', () => {
    const OT = loadOT(['store']);
    const done = (id, startAt) => ({ challenge: challenge({ id, startAt, endAt: startAt + 24 * H, summarySeen: true }), checkins: [checkin({ id: id + '-e', ts: startAt + H })], reflection: { q1: 'a', q2: '', q3: '', q4: '' }, archivedAt: startAt + 24 * H });

    test('old data without history loads with an empty one', () => {
        assert.deepEqual(OT.sanitize({ challenge: challenge() }).history, []);
    });

    test('keeps valid entries, newest first; drops broken ones and duplicate ids', () => {
        const h = OT.sanitize({ history: [done('a', 1000), null, { challenge: { id: 'x' } }, done('b', 9 * 24 * H), done('a', 5 * 24 * H)] }).history;
        assert.deepEqual(h.map((x) => x.challenge.id), ['b', 'a']);
        assert.equal(h[1].challenge.startAt, 1000);
        assert.equal(h[1].checkins[0].id, 'a-e');
        assert.equal(h[1].reflection.q1, 'a');
    });

    test('at most HISTORY_MAX entries are kept', () => {
        const many = Array.from({ length: OT.HISTORY_MAX + 5 }, (_, i) => done('j' + i, (i + 1) * 30 * H));
        assert.equal(OT.sanitize({ history: many }).history.length, OT.HISTORY_MAX);
    });

    test('over HISTORY_MAX: the newest are kept, wherever they are in the list', () => {
        const many = Array.from({ length: OT.HISTORY_MAX + 5 }, (_, i) => done('j' + i, (i + 1) * 30 * H));
        const kept = OT.sanitize({ history: many }).history.map((h) => h.challenge.id);
        assert.equal(kept[0], 'j' + (OT.HISTORY_MAX + 4), 'the newest, last in the input');
        assert.ok(!kept.includes('j0') && !kept.includes('j4'), 'the oldest go');
        // merge: the other side's newest journey is not the one dropped
        const a = OT.sanitize({ history: many.slice(0, OT.HISTORY_MAX), updatedAt: 9 });
        const b = OT.sanitize({ history: [done('newest', 10000 * H)], updatedAt: 1 });
        const m = OT.merge(a, b, 20000 * H);
        assert.equal(m.history.length, OT.HISTORY_MAX);
        assert.equal(m.history[0].challenge.id, 'newest');
        assert.ok(!m.history.some((h) => h.challenge.id === 'j0'));
    });

    test('archive: a finished journey moves into history, the rest starts blank', () => {
        const st = { ...OT.blank(), challenge: challenge({ id: 'c1' }), checkins: [checkin()], reflection: { q1: 'x', q2: '', q3: '', q4: '' }, history: [done('old', 0)] };
        const next = OT.archive(st, 1000 + 30 * H);
        assert.equal(next.challenge, null);
        assert.deepEqual(next.checkins, []);
        assert.deepEqual(next.history.map((h) => h.challenge.id), ['c1', 'old']);
        assert.equal(next.history[0].checkins.length, 1);
        assert.equal(next.history[0].reflection.q1, 'x');
        assert.equal(next.history[0].challenge.endedAt, null, 'completed, not ended early');
        assert.equal(st.history.length, 1, 'input is not changed');
    });

    test('archive: a running journey is closed at "now"; a scheduled one is dropped', () => {
        const running = OT.archive({ ...OT.blank(), challenge: challenge() }, 1000 + 2 * H);
        assert.equal(running.history[0].challenge.endedAt, 1000 + 2 * H);
        assert.equal(OT.endedEarly(running.history[0].challenge), true);
        assert.deepEqual(OT.archive({ ...OT.blank(), challenge: challenge() }, 500).history, []);
        assert.deepEqual(OT.archive(OT.blank(), 500).history, []);
    });

    test('archive twice (e.g. two tabs) does not duplicate', () => {
        const st = { ...OT.blank(), challenge: challenge(), history: [done('c1', 1000)] };
        assert.equal(OT.archive(st, 1000 + 30 * H).history.length, 1);
    });

    test('forget removes one entry and returns it', () => {
        const st = { ...OT.blank(), history: [done('a', 1000), done('b', 2000)] };
        assert.equal(OT.forget(st, 'a').challenge.id, 'a');
        assert.deepEqual(st.history.map((h) => h.challenge.id), ['b']);
        assert.equal(OT.forget(st, 'zzz'), null);
    });
});

describe('merge (signing in on a device that already has data)', () => {
    const OT = loadOT(['store']);
    const st = (over) => OT.sanitize({ ...OT.blank(), ...over });
    const past = (id, startAt) => ({ challenge: challenge({ id, startAt, endAt: startAt + 24 * H }), checkins: [], reflection: { q1: '', q2: '', q3: '', q4: '' }, archivedAt: startAt + 24 * H });

    test('the side changed last gives the current journey; history is the union', () => {
        const local = st({ challenge: challenge({ id: 'L', startAt: 100 * H, endAt: 124 * H }), checkins: [checkin({ id: 'l1' })], history: [past('a', 0), past('b', 30 * H)], updatedAt: 10 });
        const remote = st({ challenge: challenge({ id: 'R', startAt: 200 * H, endAt: 224 * H }), checkins: [checkin({ id: 'r1' })], history: [past('b', 30 * H), past('c', 60 * H)], updatedAt: 20 });
        const m = OT.merge(local, remote, 210 * H);
        assert.equal(m.challenge.id, 'R');
        assert.deepEqual(m.checkins.map((c) => c.id), ['r1']);
        assert.deepEqual(m.history.map((h) => h.challenge.id), ['L', 'c', 'b', 'a']);
        assert.deepEqual(m.history[0].checkins.map((c) => c.id), ['l1'], 'the losing journey keeps its check-ins');
        assert.equal(m.updatedAt, 20);
        assert.equal(local.challenge.id, 'L', 'inputs unchanged');
    });

    test('same journey on both sides: the newer copy wins, no duplicate', () => {
        const local = st({ challenge: challenge({ id: 'X' }), checkins: [checkin({ id: 'old' })], updatedAt: 5 });
        const remote = st({ challenge: challenge({ id: 'X' }), checkins: [checkin({ id: 'old' }), checkin({ id: 'new' })], updatedAt: 9 });
        const m = OT.merge(local, remote, 2 * H);
        assert.equal(m.checkins.length, 2);
        assert.deepEqual(m.history, []);
    });

    test('empty account: the device data is kept as is', () => {
        const local = st({ challenge: challenge(), history: [past('a', 0)], updatedAt: 5 });
        const m = OT.merge(local, OT.blank(), 2 * H);
        assert.equal(m.challenge.id, 'c1');
        assert.equal(m.history.length, 1);
    });

    test('a journey archived on one side is not brought back as current by the other', () => {
        const local = st({ challenge: challenge({ id: 'X' }), updatedAt: 5 });
        const remote = st({ history: [past('X', 1000)], updatedAt: 9 });
        const m = OT.merge(local, remote, 30 * H);
        assert.equal(m.challenge, null);
        assert.deepEqual(m.history.map((h) => h.challenge.id), ['X']);
    });

    test('a scheduled journey that never started is not put into history', () => {
        const local = st({ challenge: challenge({ id: 'S', startAt: 100 * H, endAt: 124 * H }), updatedAt: 5 });
        const remote = st({ challenge: challenge({ id: 'R' }), updatedAt: 9 });
        assert.deepEqual(OT.merge(local, remote, 2 * H).history, []);
    });

    test('"Xóa toàn bộ" on one side: older data on the other side does not come back', () => {
        const wipedAt = 50 * H;
        const old = st({ challenge: challenge({ id: 'old' }), checkins: [checkin()], history: [past('a', 0)], updatedAt: 40 * H });
        const wiped = st({ updatedAt: wipedAt, wipedAt });
        for (const m of [OT.merge(old, wiped, 60 * H), OT.merge(wiped, old, 60 * H)]) {
            assert.equal(m.challenge, null);
            assert.deepEqual(m.checkins, []);
            assert.deepEqual(m.history, []);
            assert.equal(m.wipedAt, wipedAt, 'the mark is kept for the next merge');
        }
    });

    test('a journey started after the wipe is kept, even on the side that missed it', () => {
        const wipedAt = 50 * H;
        const local = st({ challenge: challenge({ id: 'new', startAt: 70 * H, endAt: 94 * H, createdAt: 70 * H }), history: [past('a', 0), { ...past('b', 60 * H), archivedAt: 65 * H, challenge: challenge({ id: 'b', startAt: 60 * H, endAt: 84 * H, createdAt: 60 * H }) }], updatedAt: 70 * H });
        const m = OT.merge(local, st({ updatedAt: wipedAt, wipedAt }), 80 * H);
        assert.equal(m.challenge.id, 'new');
        assert.deepEqual(m.history.map((h) => h.challenge.id), ['b']);
    });

    test('an old journey archived after the wipe, on a device that missed it, does not come back', () => {
        const wipedAt = 50 * H;
        const late = { ...past('old', 0), archivedAt: 60 * H }; // created at 1000 ms, archived after the wipe
        const local = st({ history: [late], updatedAt: 60 * H });
        const m = OT.merge(local, st({ updatedAt: wipedAt, wipedAt }), 70 * H);
        assert.deepEqual(m.history, []);
    });

    test('a journey removed from history on one side is not brought back by the other', () => {
        const a = st({ history: [past('x', 0), past('y', 30 * H)], updatedAt: 10 });
        const b = OT.sanitize(JSON.parse(JSON.stringify(a)));
        OT.forget(b, 'x', 20);
        b.updatedAt = 20;
        assert.ok(b.deleted.x > 0);
        for (const m of [OT.merge(a, b, 40 * H), OT.merge(b, a, 40 * H)]) {
            assert.deepEqual(m.history.map((h) => h.challenge.id), ['y']);
            assert.equal(m.deleted.x, 20, 'the mark travels with the data');
        }
        // the older side changed later (e.g. a new check-in offline): still removed
        assert.deepEqual(OT.merge({ ...a, updatedAt: 99 }, b, 40 * H).history.map((h) => h.challenge.id), ['y']);
    });

    test('"Hoàn tác" after removing a journey wins over the older removal', () => {
        const d = st({ history: [past('x', 0)], updatedAt: 10 });
        const removed = OT.sanitize(JSON.parse(JSON.stringify(d)));
        const j = OT.forget(removed, 'x', 20);
        const restored = OT.sanitize(JSON.parse(JSON.stringify(removed)));
        OT.unforget(restored, j, 0, 30);
        assert.deepEqual(restored.history.map((h) => h.challenge.id), ['x']);
        assert.deepEqual(OT.merge(removed, { ...restored, updatedAt: 30 }, 40 * H).history.map((h) => h.challenge.id), ['x']);
        assert.deepEqual(OT.merge({ ...restored, updatedAt: 30 }, removed, 40 * H).history.map((h) => h.challenge.id), ['x']);
    });

    test('same journey changed on both sides: check-ins from both, the later edit of each, deletions kept', () => {
        const base = { challenge: challenge({ id: 'X' }), checkins: [checkin({ id: 'k1' }), checkin({ id: 'k2' }), checkin({ id: 'k3' })] };
        const a = st({ ...base, checkins: [...base.checkins, checkin({ id: 'a1', ts: 6000, createdAt: 6000 })], updatedAt: 10 });
        a.checkins[0] = { ...a.checkins[0], note: 'sửa ở A', updatedAt: 9000 };
        const b = st({ ...base, checkins: [checkin({ id: 'k1', note: 'sửa ở B', updatedAt: 7000 }), checkin({ id: 'k3' }), checkin({ id: 'b1', ts: 7000, createdAt: 7000 })], updatedAt: 20 });
        OT.markDeleted(b, 'k2', 15);
        for (const m of [OT.merge(a, b, 2 * H), OT.merge(b, a, 2 * H)]) {
            assert.deepEqual(m.checkins.map((c) => c.id).sort(), ['a1', 'b1', 'k1', 'k3']);
            assert.equal(m.checkins.find((c) => c.id === 'k1').note, 'sửa ở A', 'the later edit wins');
        }
    });

    test('check-ins recorded offline reach the journey after the other side moved it into history', () => {
        const c = challenge({ id: 'J' });
        const b = st({ challenge: c, checkins: [checkin({ id: 'k1' }), checkin({ id: 'off', ts: 6000, createdAt: 6000 })], updatedAt: 6000 });
        const a = st({ history: [{ challenge: { ...c, endedAt: 7000, summarySeen: true }, checkins: [checkin({ id: 'k1' })], reflection: { q1: 'A', q2: '', q3: '', q4: '' }, archivedAt: 7000 }], updatedAt: 7000 });
        for (const m of [OT.merge(a, b, 2 * H), OT.merge(b, a, 2 * H)]) {
            assert.equal(m.challenge, null, 'archived stays archived');
            assert.equal(m.history.length, 1);
            assert.deepEqual(m.history[0].checkins.map((x) => x.id), ['k1', 'off']);
            assert.equal(m.history[0].challenge.endedAt, 7000);
            assert.equal(m.history[0].reflection.q1, 'A');
        }
        // also when B changed last
        const m = OT.merge({ ...b, updatedAt: 9000 }, a, 2 * H);
        assert.deepEqual(m.history[0].checkins.map((x) => x.id), ['k1', 'off']);
        assert.equal(m.history[0].archivedAt, 7000);
    });

    test('a journey deleted on one side does not come back as the current journey of the other', () => {
        const a = st({ updatedAt: 10 });
        OT.markDeleted(a, 'J', 10);
        const b = st({ challenge: challenge({ id: 'J' }), checkins: [checkin()], reflection: { q1: 'x', q2: '', q3: '', q4: '' }, updatedAt: 99 });
        for (const m of [OT.merge(a, b, 2 * H), OT.merge(b, a, 2 * H)]) {
            assert.equal(m.challenge, null);
            assert.deepEqual(m.checkins, []);
            assert.equal(m.reflection.q1, '');
            assert.deepEqual(m.history, []);
        }
    });

    test('a journey ended on one side stays ended even if the other side changed it later', () => {
        const a = st({ challenge: challenge({ id: 'J', endedAt: 5 * H, summarySeen: true }), updatedAt: 10 });
        const b = st({ challenge: challenge({ id: 'J' }), checkins: [checkin({ id: 'late' })], updatedAt: 20 });
        const m = OT.merge(a, b, 6 * H);
        assert.equal(m.challenge.endedAt, 5 * H);
        assert.equal(m.challenge.summarySeen, true);
        assert.deepEqual(m.checkins.map((x) => x.id), ['late']);
        assert.equal(m.updatedAt, 20);
    });

    test('deletion marks: only finite non-zero times are kept, newest first, capped', () => {
        const many = {};
        for (let i = 1; i <= 600; i++) many['id' + i] = i;
        const d = OT.sanitize({ deleted: { ...many, bad: 'x', nan: NaN, zero: 0 } });
        assert.equal(Object.keys(d.deleted).length, 500);
        assert.ok(!('bad' in d.deleted) && !('zero' in d.deleted) && !('id1' in d.deleted) && 'id600' in d.deleted);
        assert.equal(OT.sanitize({ deleted: [] }).deleted, undefined);
    });

    test('archive keeps the wipe mark', () => {
        const d = st({ challenge: challenge(), updatedAt: 5, wipedAt: 3 });
        assert.equal(OT.archive(d, 30 * H).wipedAt, 3);
    });

    test('save() stamps updatedAt unless asked to keep it', () => {
        const ls = memoryStorage();
        const O = loadOT(['store'], { localStorage: ls });
        const d = O.blank();
        O.save(d);
        assert.ok(Number.isFinite(O.load().updatedAt));
        const r = { ...O.blank(), updatedAt: 42 };
        O.save(r, true);
        assert.equal(O.load().updatedAt, 42);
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

    test('storage full: the unsaved state stays the one read until a save succeeds', () => {
        let full = false;
        const ls = memoryStorage({}, { failOn: () => full });
        const OT = loadOT(['store'], { localStorage: ls });
        const first = { ...OT.blank(), challenge: challenge() };
        assert.equal(OT.save(first), true);
        full = true;
        const second = { ...OT.blank(), challenge: challenge(), checkins: [checkin()] };
        assert.equal(OT.save(second), false);
        assert.equal(OT.load().checkins.length, 1, 'not the older copy still in localStorage');
        full = false;
        assert.equal(OT.save(OT.load()), true);
        assert.equal(JSON.parse(ls.getItem(KEY)).checkins.length, 1);
    });

    test('another tab removes the data: the copy kept in memory is not read again', () => {
        const listeners = [];
        const ls = memoryStorage();
        const OT = loadOT(['store'], { localStorage: ls, addEventListener: (t, f) => { if (t === 'storage') listeners.push(f); } });
        OT.save({ ...OT.blank(), challenge: challenge() });
        delete ls.data[KEY];
        listeners.forEach((f) => f({ key: KEY, newValue: null }));
        assert.deepEqual(OT.load(), OT.blank());
        // same after localStorage.clear() (key null), even with an unsaved change
        ls.setItem = () => { throw new Error('QuotaExceededError'); };
        OT.save({ ...OT.blank(), challenge: challenge() });
        listeners.forEach((f) => f({ key: null, newValue: null }));
        assert.deepEqual(OT.load(), OT.blank());
    });

    test('epoch: changes when the data is deleted here or in another tab, not on other changes', () => {
        const listeners = [];
        const ls = memoryStorage();
        const OT = loadOT(['store'], { localStorage: ls, addEventListener: (t, f) => { if (t === 'storage') listeners.push(f); } });
        const e0 = OT.epoch();
        OT.save({ ...OT.blank(), challenge: challenge() });
        listeners.forEach((f) => f({ key: KEY, newValue: '{}' }));
        assert.equal(OT.epoch(), e0, 'a save in another tab is not a deletion');
        listeners.forEach((f) => f({ key: KEY, newValue: null }));
        assert.equal(OT.epoch(), e0 + 1);
        listeners.forEach((f) => f({ key: null, newValue: null }));
        assert.equal(OT.epoch(), e0 + 2);
        OT.wipe();
        assert.equal(OT.epoch(), e0 + 3);
    });

    test('wipe() removes the data and every backup, nothing else', () => {
        const ls = memoryStorage({ [KEY]: '{}', [KEY + ':corrupt:1']: 'a', [KEY + ':corrupt:2']: 'b', other: 'keep' });
        loadOT(['store'], { localStorage: ls }).wipe();
        assert.deepEqual(Object.keys(ls.data), ['other']);
    });
});
