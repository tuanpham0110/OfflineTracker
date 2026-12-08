/* OFFLINE TRACKER — data model, options and local storage.
   Everything lives in this browser (localStorage). Nothing is sent to a server. */
(function () {
    'use strict';

    const KEY = 'offline-tracker:v1';
    const DAY_MS = 24 * 60 * 60 * 1000;

    // ---- Option lists (edit labels here to change wording across the whole site) ----
    const PLATFORMS = [
        { v: 'tiktok', l: 'TikTok' },
        { v: 'facebook', l: 'Facebook' },
        { v: 'instagram', l: 'Instagram' },
    ];
    const HARDEST = [
        { v: 'unconscious', l: 'Thói quen mở điện thoại vô thức' },
        { v: 'fomo', l: 'Sợ bỏ lỡ thông tin hoặc xu hướng' },
        { v: 'idle', l: 'Không biết làm gì khi rảnh' },
        { v: 'bedtime', l: 'Thói quen xem video trước khi ngủ' },
        { v: 'friends', l: 'Muốn cập nhật hoạt động của bạn bè' },
        { v: 'other', l: 'Khác' },
    ];
    const APPS = [
        { v: 'tiktok', l: 'TikTok' },
        { v: 'facebook', l: 'Facebook' },
        { v: 'instagram', l: 'Instagram' },
        { v: 'multi', l: 'Nhiều ứng dụng' },
        { v: 'unknown', l: 'Không xác định' },
    ];
    const CONTEXTS = [
        { v: 'rest', l: 'Đang nghỉ ngơi' },
        { v: 'work', l: 'Đang học tập hoặc làm việc' },
        { v: 'waiting', l: 'Đang chờ đợi' },
        { v: 'bedtime', l: 'Trước khi đi ngủ' },
        { v: 'wakeup', l: 'Vừa thức dậy' },
        { v: 'alone', l: 'Đang ở một mình' },
        { v: 'social', l: 'Đang trò chuyện với người khác' },
        { v: 'other', l: 'Khác' },
    ];
    const FEELINGS = [
        { v: 'bored', l: 'Buồn chán' },
        { v: 'curious', l: 'Tò mò' },
        { v: 'fomo', l: 'Lo sợ bỏ lỡ thông tin' },
        { v: 'stress', l: 'Căng thẳng' },
        { v: 'fun', l: 'Muốn giải trí' },
        { v: 'habit', l: 'Theo thói quen' },
        { v: 'other', l: 'Khác' },
    ];
    const CHOICES = [
        { v: 'resisted', l: 'Tiếp tục không mở ứng dụng', open: false },
        { v: 'switched', l: 'Chuyển sang hoạt động khác', open: false },
        { v: 'opened', l: 'Đã mở mạng xã hội', open: true },
        { v: 'necessary', l: 'Sử dụng điện thoại cho mục đích cần thiết', open: false },
    ];
    const REFLECTIONS = [
        'Khoảnh khắc nào khiến bạn muốn mở mạng xã hội nhiều nhất?',
        'Bạn đã sử dụng khoảng thời gian đó cho hoạt động gì?',
        'Có điều gì khiến bạn bất ngờ về thói quen của bản thân?',
        'Sau trải nghiệm này, bạn muốn thay đổi điều gì trong cách sử dụng mạng xã hội?',
    ];
    const ALTERNATIVES = [
        { i: 'bookOpen', l: 'Đọc vài trang sách' },
        { i: 'walk', l: 'Đi dạo một vòng' },
        { i: 'music', l: 'Nghe nhạc' },
        { i: 'users', l: 'Gặp gỡ bạn bè' },
        { i: 'home', l: 'Dọn dẹp không gian sống' },
        { i: 'pen', l: 'Viết nhật ký' },
        { i: 'moon', l: 'Nghỉ ngơi hoặc ngủ sớm' },
    ];

    const label = (list, v) => (list.find((o) => o.v === v) || { l: '—' }).l;
    // keep a stored value only if it is one of the known options
    const pick = (list, v, fallback) => (list.some((o) => o.v === v) ? v : fallback);

    // ---- Storage ----
    const CORRUPT_PREFIX = KEY + ':corrupt:';
    let memory = null;
    // true while `memory` is newer than what localStorage holds (the last save failed, e.g. storage
    // full): load() then reads memory, so a failed save never loses this session's changes.
    let unsaved = false;
    // +1 whenever the data is deleted as a whole (wipe() here, or in another tab) or replaced by
    // another account's: an "Hoàn tác" offered before must not write old data back.
    let epoch = 0;
    // Set when the saved JSON could not be read: { backupKey, at }. While the backup
    // could not be written, saving is refused so the unreadable original is never overwritten.
    let corrupted = null;
    let readOnly = false;

    function blank() {
        return { version: 1, challenge: null, checkins: [], reflection: { q1: '', q2: '', q3: '', q4: '' }, history: [] };
    }

    // Past journeys kept after "Bắt đầu hành trình mới": newest first, at most HISTORY_MAX.
    const HISTORY_MAX = 100;

    function sanitize(d) {
        const b = sanitizeJourney(d);
        if (d && typeof d === 'object' && Array.isArray(d.history)) {
            const seen = new Set();
            for (const h of d.history) {
                if (!h || typeof h !== 'object') continue;
                const j = sanitizeJourney(h);
                if (!j.challenge || seen.has(j.challenge.id)) continue;
                seen.add(j.challenge.id);
                b.history.push({ challenge: j.challenge, checkins: j.checkins, reflection: j.reflection, archivedAt: Number.isFinite(h.archivedAt) ? h.archivedAt : endOf(j.challenge) });
                if (b.history.length >= HISTORY_MAX) break;
            }
            b.history.sort((x, y) => y.challenge.startAt - x.challenge.startAt);
        }
        // when this state was last changed (set by save()); used to sync with an account
        if (d && typeof d === 'object' && Number.isFinite(d.updatedAt)) b.updatedAt = d.updatedAt;
        // when "Xóa toàn bộ" last ran on a signed-in device: merge() drops anything older
        if (d && typeof d === 'object' && Number.isFinite(d.wipedAt)) b.wipedAt = d.wipedAt;
        const del = cleanDeleted(d && typeof d === 'object' ? d.deleted : null);
        if (del) b.deleted = del;
        return b;
    }

    // Journeys removed from history and check-ins deleted, by id (ids are unique across both), so a
    // device that still has one cannot bring it back:
    // { id: time } with a positive time when it was removed, a negative one when "Hoàn tác" put it
    // back. For each id the latest of the two counts. The newest DELETED_MAX are kept.
    const DELETED_MAX = 500;
    function cleanDeleted(m) {
        if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
        const list = Object.keys(m).filter((k) => Number.isFinite(m[k]) && m[k] !== 0)
            .sort((a, b) => Math.abs(m[b]) - Math.abs(m[a])).slice(0, DELETED_MAX);
        if (!list.length) return null;
        const out = {};
        for (const k of list) out[k] = m[k];
        return out;
    }
    function joinDeleted(a, b) {
        const out = { ...(a || {}) };
        for (const k in b || {}) if (!(k in out) || Math.abs(b[k]) > Math.abs(out[k])) out[k] = b[k];
        return cleanDeleted(out);
    }
    function markDeleted(data, id, now) { data.deleted = joinDeleted(data.deleted, { [id]: now || Date.now() }); }
    function markRestored(data, id, now) { data.deleted = joinDeleted(data.deleted, { [id]: -(now || Date.now()) }); }

    // challenge + checkins + reflection of one journey (the current one, or one in history)
    function sanitizeJourney(d) {
        const b = blank();
        if (!d || typeof d !== 'object') return b;
        const c = d.challenge;
        if (c && typeof c === 'object' && Number.isFinite(c.startAt) && Number.isFinite(c.endAt) && c.endAt > c.startAt) {
            b.challenge = {
                id: String(c.id || uid()),
                platforms: Array.isArray(c.platforms) ? c.platforms.filter((p) => PLATFORMS.some((o) => o.v === p)) : [],
                hardest: pick(HARDEST, c.hardest, ''),
                hardestOther: typeof c.hardestOther === 'string' ? c.hardestOther.slice(0, 200) : '',
                startAt: c.startAt,
                endAt: c.endAt,
                endedAt: Number.isFinite(c.endedAt) ? c.endedAt : null,
                createdAt: Number.isFinite(c.createdAt) ? c.createdAt : c.startAt,
                summarySeen: !!c.summarySeen,
            };
        }
        if (Array.isArray(d.checkins)) {
            b.checkins = d.checkins
                .filter((x) => x && typeof x === 'object' && x.id && Number.isFinite(x.ts))
                .map((x) => ({
                    id: String(x.id), ts: x.ts,
                    app: pick(APPS, x.app, 'unknown'), context: pick(CONTEXTS, x.context, 'other'),
                    feeling: pick(FEELINGS, x.feeling, 'other'), choice: pick(CHOICES, x.choice, 'resisted'),
                    note: typeof x.note === 'string' ? x.note.slice(0, 1000) : '',
                    createdAt: Number.isFinite(x.createdAt) ? x.createdAt : x.ts,
                    updatedAt: Number.isFinite(x.updatedAt) ? x.updatedAt : null,
                }));
        }
        if (d.reflection && typeof d.reflection === 'object') {
            for (const k of ['q1', 'q2', 'q3', 'q4']) if (typeof d.reflection[k] === 'string') b.reflection[k] = d.reflection[k].slice(0, 3000);
        }
        return b;
    }

    function load() {
        if (unsaved && memory) return memory;
        let raw;
        try {
            raw = window.localStorage.getItem(KEY);
        } catch (e) {
            // storage blocked (private mode, sandboxed frame, disabled cookies)
            return memory || blank();
        }
        if (!raw) return blank();
        let parsed;
        try { parsed = JSON.parse(raw); } catch (e) { return quarantine(raw); }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return quarantine(raw);
        return sanitize(parsed);
    }

    // Unreadable data: copy it to its own key before anything can overwrite it.
    function quarantine(raw) {
        const backupKey = CORRUPT_PREFIX + Date.now();
        try {
            window.localStorage.setItem(backupKey, raw);
            window.localStorage.removeItem(KEY);
            corrupted = { backupKey, at: Date.now() };
        } catch (e) {
            corrupted = { backupKey: null, at: Date.now(), raw };
            readOnly = true;
        }
        return memory || blank();
    }

    // Raw text of the unreadable data, for the user to download.
    function backup() {
        if (!corrupted) return null;
        if (corrupted.raw != null) return corrupted.raw;
        try { return window.localStorage.getItem(corrupted.backupKey); } catch (e) { return null; }
    }

    // keepStamp: data that came from the account keeps its own updatedAt
    function save(data, keepStamp) {
        if (!keepStamp || !Number.isFinite(data.updatedAt)) data.updatedAt = Date.now();
        memory = data;
        unsaved = true;
        if (readOnly) return false;
        try {
            window.localStorage.setItem(KEY, JSON.stringify(data));
            unsaved = false;
            return true;
        } catch (e) {
            return false;
        }
    }

    // "Delete all data" also removes backups of unreadable data.
    function wipe() {
        epoch++;
        memory = null;
        unsaved = false;
        corrupted = null;
        readOnly = false;
        try {
            const ls = window.localStorage;
            ls.removeItem(KEY);
            for (let i = ls.length - 1; i >= 0; i--) { const k = ls.key(i); if (k && k.startsWith(CORRUPT_PREFIX)) ls.removeItem(k); }
        } catch (e) { /* storage blocked: nothing persisted to remove */ }
    }

    // Another tab changed or removed the data (key null = localStorage.clear()): what it stored
    // wins, so the copy kept in memory must not be read again. Registered before app.js's listener.
    if (typeof window.addEventListener === 'function') {
        window.addEventListener('storage', (e) => {
            if (e.key === KEY || e.key === null) { memory = null; unsaved = false; }
            if ((e.key === KEY || e.key === null) && e.newValue == null) epoch++; // removed: "Xóa toàn bộ" or sign-out there
        });
    }

    function probe() {
        try {
            const k = KEY + ':probe';
            window.localStorage.setItem(k, '1');
            window.localStorage.removeItem(k);
            return true;
        } catch (e) { return false; }
    }

    function uid() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
        return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }

    // ---- Derived values ----
    function endOf(c) { return c.endedAt ? Math.min(c.endAt, c.endedAt) : c.endAt; }

    // Moves the current journey into history and returns a state ready for a new one.
    // A journey that never started (still scheduled) is dropped: there is nothing to look back on.
    // One still running is closed at `now`, as if it had been ended early.
    function archive(data, now) {
        const next = blank();
        if (Number.isFinite(data.wipedAt)) next.wipedAt = data.wipedAt;
        if (data.deleted) next.deleted = { ...data.deleted };
        next.history = (data.history || []).slice();
        const e = historyEntry(data, now);
        if (e && !next.history.some((h) => h.challenge.id === e.challenge.id)) {
            next.history.unshift(e);
            tidyHistory(next.history);
        }
        return next;
    }
    // The history entry for the current journey of `data`, or null if it never started.
    function historyEntry(data, now) {
        const c = data.challenge;
        if (!c || now < c.startAt) return null;
        const challenge = { ...c, summarySeen: true };
        if (!challenge.endedAt && now < challenge.endAt) challenge.endedAt = now;
        return {
            challenge,
            checkins: (data.checkins || []).map((x) => ({ ...x })),
            reflection: { ...blank().reflection, ...(data.reflection || {}) },
            archivedAt: now,
        };
    }
    function tidyHistory(list) {
        list.sort((x, y) => y.challenge.startAt - x.challenge.startAt);
        list.length = Math.min(list.length, HISTORY_MAX);
    }

    // Combines the data on this device with the data in the account (every sync).
    // Journeys are matched by id wherever they are (current or history), so nothing recorded on
    // one side is lost because the other side moved that journey:
    // - a journey on both sides: fields and reflection from the side changed last (updatedAt),
    //   check-ins from both (the later edit of each), ended if either side ended it (earliest end);
    // - a journey in history on either side stays in history (archiving cannot be undone);
    // - the current journey is the winning side's; the other side's different current journey
    //   goes into history (or is dropped if it never started);
    // - deletion marks (deleted) remove journeys, current or past, and check-ins, on both sides;
    // - a side that ran "Xóa toàn bộ" (wipedAt) removes every journey created before it.
    // Both inputs must be sanitized; neither is changed.
    function merge(local, remote, now) {
        const wiped = Math.max(local.wipedAt || 0, remote.wipedAt || 0);
        if (wiped) { local = afterWipe(local, wiped); remote = afterWipe(remote, wiped); }
        const deleted = joinDeleted(local.deleted, remote.deleted);
        const gone = (id) => !!(deleted && deleted[id] > 0);
        const lt = local.updatedAt || 0, rt = remote.updatedAt || 0;
        const win = rt > lt ? remote : local, lose = win === local ? remote : local;
        const W = journeysOf(win), L = journeysOf(lose);
        const out = blank();
        for (const id of new Set([...W.keys(), ...L.keys()])) {
            if (gone(id)) continue;
            const w = W.get(id), l = L.get(id);
            const j = w && l ? joinJourney(w.j, l.j) : clone((w || l).j);
            j.checkins = j.checkins.filter((x) => !gone(x.id));
            const past = [w, l].filter((x) => x && x.past);
            if (past.length) {
                out.history.push({ ...j, archivedAt: Math.min(...past.map((x) => x.archivedAt)) });
            } else if (w) {
                out.challenge = j.challenge; out.checkins = j.checkins; out.reflection = j.reflection;
            } else {
                const e = historyEntry(j, now); // the losing side's current journey
                if (e) out.history.push(e);
            }
        }
        out.updatedAt = Math.max(lt, rt);
        if (wiped) out.wipedAt = wiped;
        if (deleted) out.deleted = deleted;
        return sanitize(out);
    }
    const clone = (x) => JSON.parse(JSON.stringify(x));
    // id -> { j: { challenge, checkins, reflection }, past, archivedAt } for every journey of `d`
    function journeysOf(d) {
        const m = new Map();
        for (const h of d.history) m.set(h.challenge.id, { j: h, past: true, archivedAt: h.archivedAt });
        if (d.challenge && !m.has(d.challenge.id)) m.set(d.challenge.id, { j: { challenge: d.challenge, checkins: d.checkins, reflection: d.reflection }, past: false });
        return m;
    }
    // The same journey from two sides; `w` is from the side changed last.
    function joinJourney(w, l) {
        const out = { challenge: clone(w.challenge), checkins: [], reflection: clone(w.reflection) };
        const at = (x) => x.updatedAt || x.createdAt || 0;
        const byId = new Map(w.checkins.map((x) => [x.id, x]));
        for (const x of l.checkins) { const o = byId.get(x.id); if (!o || at(x) > at(o)) byId.set(x.id, x); }
        out.checkins = clone([...byId.values()]); // winner's order, then the other side's new ones
        const ends = [w.challenge.endedAt, l.challenge.endedAt].filter(Number.isFinite);
        out.challenge.endedAt = ends.length ? Math.min(...ends) : null;
        out.challenge.summarySeen = !!(w.challenge.summarySeen || l.challenge.summarySeen);
        return out;
    }
    // A copy of `d` without what existed before the wipe at `at`. A journey counts by when it was
    // created, not when it went into history: a device that missed the wipe may archive an old one later.
    function afterWipe(d, at) {
        const out = sanitize(JSON.parse(JSON.stringify(d)));
        out.history = out.history.filter((h) => h.challenge.createdAt > at);
        if (out.challenge && !(out.challenge.createdAt > at)) {
            out.challenge = null; out.checkins = []; out.reflection = blank().reflection;
        }
        return out;
    }

    // Removes one past journey from history; returns it (or null).
    // and marks it deleted, so syncing does not bring it back from another device.
    function forget(data, id, now) {
        const i = (data.history || []).findIndex((h) => h.challenge.id === id);
        if (i < 0) return null;
        markDeleted(data, id, now);
        return data.history.splice(i, 1)[0];
    }
    // "Hoàn tác" after forget(): puts the entry back at `index` and clears the mark.
    function unforget(data, entry, index, now) {
        const id = entry.challenge.id;
        if (!data.history.some((h) => h.challenge.id === id)) data.history.splice(Math.min(index, data.history.length), 0, entry);
        markRestored(data, id, now);
    }
    // Single definition of "ended early", shared by the summary page, the PNG and the PDF.
    function endedEarly(c) { return !!(c && c.endedAt && c.endedAt < c.endAt); }

    function status(c, now) {
        if (!c) return 'none';
        if (c.endedAt) return 'done';
        if (now < c.startAt) return 'scheduled';
        if (now >= c.endAt) return 'done';
        return 'active';
    }

    function modeOf(items, key, list) {
        const counts = {};
        for (const it of items) counts[it[key]] = (counts[it[key]] || 0) + 1;
        let max = 0;
        for (const k in counts) max = Math.max(max, counts[k]);
        if (!max) return { labels: [], count: 0, counts };
        const winners = list.filter((o) => counts[o.v] === max).map((o) => o.l);
        return { labels: winners, count: max, counts };
    }

    const WINDOWS = Array.from({ length: 8 }, (_, i) => ({
        v: i, l: `${i * 3}h`,
        long: `${String(i * 3).padStart(2, '0')}:00 – ${String(i * 3 + 3).padStart(2, '0')}:00`,
    }));

    function stats(checkins) {
        const withWin = checkins.map((c) => ({ ...c, win: Math.floor(new Date(c.ts).getHours() / 3) }));
        const app = modeOf(checkins, 'app', APPS);
        const feel = modeOf(checkins, 'feeling', FEELINGS);
        const win = modeOf(withWin, 'win', WINDOWS.map((w) => ({ v: w.v, l: w.long })));
        const ctx = modeOf(checkins, 'context', CONTEXTS);
        const choice = modeOf(checkins, 'choice', CHOICES);
        const opened = checkins.filter((c) => c.choice === 'opened').length;
        return {
            total: checkins.length,
            topApp: app, topFeeling: feel, topWindow: win, topContext: ctx, choices: choice,
            notOpened: checkins.length - opened,
            opened,
        };
    }

    window.OT = {
        KEY, DAY_MS, PLATFORMS, HARDEST, APPS, CONTEXTS, FEELINGS, CHOICES, REFLECTIONS, ALTERNATIVES, WINDOWS,
        label, load, save, wipe, probe, uid, blank, sanitize, archive, forget, unforget, markDeleted, markRestored, merge, HISTORY_MAX, endOf, endedEarly, status, stats, backup,
        // null, or { backupKey, at } when saved data could not be read (backupKey null = backup failed, saving disabled)
        corruption: () => (corrupted ? { backupKey: corrupted.backupKey, at: corrupted.at } : null),
        dismissCorruption: () => { if (!readOnly) corrupted = null; },
        epoch: () => epoch,
        newEpoch: () => { epoch++; },
    };
})();
