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
    let persistent = true;
    // Set when the saved JSON could not be read: { backupKey, at }. While the backup
    // could not be written, saving is refused so the unreadable original is never overwritten.
    let corrupted = null;
    let readOnly = false;

    function blank() {
        return { version: 1, challenge: null, checkins: [], reflection: { q1: '', q2: '', q3: '', q4: '' } };
    }

    function sanitize(d) {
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
        let raw;
        try {
            raw = window.localStorage.getItem(KEY);
            persistent = true;
        } catch (e) {
            // storage blocked (private mode, sandboxed frame, disabled cookies)
            persistent = false;
            return memory || blank();
        }
        if (!raw) return memory || blank();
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

    function save(data) {
        memory = data;
        if (readOnly) { persistent = false; return false; }
        try {
            window.localStorage.setItem(KEY, JSON.stringify(data));
            persistent = true;
            return true;
        } catch (e) {
            persistent = false;
            return false;
        }
    }

    // "Delete all data" also removes backups of unreadable data.
    function wipe() {
        memory = null;
        corrupted = null;
        readOnly = false;
        try {
            const ls = window.localStorage;
            ls.removeItem(KEY);
            for (let i = ls.length - 1; i >= 0; i--) { const k = ls.key(i); if (k && k.startsWith(CORRUPT_PREFIX)) ls.removeItem(k); }
        } catch (e) { /* storage blocked: nothing persisted to remove */ }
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
        label, load, save, wipe, probe, uid, blank, sanitize, endOf, endedEarly, status, stats, backup,
        isPersistent: () => persistent,
        // null, or { backupKey, at } when saved data could not be read (backupKey null = backup failed, saving disabled)
        corruption: () => (corrupted ? { backupKey: corrupted.backupKey, at: corrupted.at } : null),
        dismissCorruption: () => { if (!readOnly) corrupted = null; },
    };
})();
