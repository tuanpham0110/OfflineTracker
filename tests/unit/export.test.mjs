import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadOT, monoCtx } from '../helpers/browser-env.mjs';

const OT = loadOT(['store', 'export']);
const { fmt } = OT;
const { buildPDF, wrap, ellipsize, clampLines } = OT.exporter;
const S = 1000, M = 60 * S, H = 60 * M;

describe('fmt.clock', () => {
    test('hh:mm:ss, rounded down to the second', () => {
        assert.equal(fmt.clock(0), '00:00:00');
        assert.equal(fmt.clock(999), '00:00:00');
        assert.equal(fmt.clock(59 * S + 999), '00:00:59');
        assert.equal(fmt.clock(H + 2 * M + 3 * S), '01:02:03');
        assert.equal(fmt.clock(24 * H), '24:00:00');
    });
    test('negative time shows zero', () => {
        assert.equal(fmt.clock(-5000), '00:00:00');
    });
    test('hours are not capped at 24 (scheduled up to 7 days ahead)', () => {
        assert.equal(fmt.clock(7 * 24 * H - S), '167:59:59');
    });
});

describe('fmt.duration', () => {
    test('minutes, hours, both', () => {
        assert.equal(fmt.duration(0), '0 phút');
        assert.equal(fmt.duration(45 * M), '45 phút');
        assert.equal(fmt.duration(H), '1 giờ');
        assert.equal(fmt.duration(H + 30 * M), '1 giờ 30 phút');
        assert.equal(fmt.duration(24 * H), '24 giờ');
    });
    test('rounds to the nearest minute (59.5 min → 1 giờ)', () => {
        assert.equal(fmt.duration(29 * S), '0 phút');
        assert.equal(fmt.duration(30 * S), '1 phút');
        assert.equal(fmt.duration(59 * M + 30 * S), '1 giờ');
    });
    test('negative time is 0 phút', () => {
        assert.equal(fmt.duration(-H), '0 phút');
    });
});

describe('fmt dates (local time)', () => {
    const ts = new Date(2026, 0, 4, 7, 5).getTime(); // Sunday 4 Jan 2026, 07:05
    test('time, date, dayKey, dayLabel, localInput', () => {
        assert.equal(fmt.time(ts), '07:05');
        assert.equal(fmt.date(ts), '04/01/2026');
        assert.equal(fmt.dateTime(ts), '07:05 · 04/01/2026');
        assert.equal(fmt.dayKey(ts), '2026-01-04');
        assert.equal(fmt.dayLabel(ts), 'Chủ nhật, 04/01');
        assert.equal(fmt.localInput(ts), '2026-01-04T07:05');
        assert.equal(new Date(fmt.localInput(ts)).getTime(), ts, 'localInput reads back as the same minute');
    });
    test('list', () => {
        assert.equal(fmt.list([]), '—');
        assert.equal(fmt.list(null), '—');
        assert.equal(fmt.list(['a', 'b']), 'a, b');
    });
});

describe('wrap / ellipsize / clampLines', () => {
    const ctx = monoCtx(10); // 10 px per character
    const fits = (lines, maxW) => lines.every((l) => ctx.measureText(l).width <= maxW);

    test('short text stays on one line', () => {
        assert.deepEqual(wrap(ctx, 'xin chào', 100), ['xin chào']);
    });
    test('breaks between words, every line fits', () => {
        const lines = wrap(ctx, 'một hai ba bốn năm sáu bảy tám chín mười', 100);
        assert.deepEqual(lines, ['một hai ba', 'bốn năm', 'sáu bảy', 'tám chín', 'mười']);
        assert.ok(fits(lines, 100));
    });
    test('collapses runs of spaces', () => {
        assert.deepEqual(wrap(ctx, '  a    b  ', 100), ['a b']);
    });
    test('keeps line breaks and empty paragraphs', () => {
        assert.deepEqual(wrap(ctx, 'a\n\nb', 100), ['a', '', 'b']);
    });
    test('splits a word longer than the line (e.g. a URL)', () => {
        const lines = wrap(ctx, 'ok https://example.com/very/long/path end', 80);
        assert.ok(fits(lines, 80), JSON.stringify(lines));
        assert.equal(lines.join('').replace(/ /g, ''), 'okhttps://example.com/very/long/pathend');
        assert.equal(lines[0], 'ok');
    });
    test('ellipsize leaves short text alone and cuts long text with "…"', () => {
        assert.equal(ellipsize(ctx, 'abc', 100), 'abc');
        const out = ellipsize(ctx, 'Đang học tập hoặc làm việc', 100);
        assert.ok(out.endsWith('…'));
        assert.ok(ctx.measureText(out).width <= 100, out);
        assert.equal(ellipsize(ctx, 'abc   def', 50), 'abc…', 'no space before the dots');
    });
    test('clampLines keeps at most n lines, the last one ending in "…"', () => {
        const text = 'một hai ba bốn năm sáu bảy tám chín mười';
        assert.deepEqual(clampLines(ctx, 'ngắn', 100, 2), ['ngắn']);
        const out = clampLines(ctx, text, 100, 2);
        assert.equal(out.length, 2);
        assert.equal(out[0], 'một hai ba');
        assert.ok(out[1].endsWith('…'), out[1]);
        assert.ok(fits(out, 100));
    });
    test('clampLines with a tail: "…" plus the tail, still within the width; no tail when it fits', () => {
        const q = '“một hai ba bốn năm sáu bảy tám chín mười”';
        const out = clampLines(ctx, q, 100, 2, '”');
        assert.equal(out.length, 2);
        assert.ok(out[1].endsWith('…”'), out[1]);
        assert.ok(fits(out, 100), JSON.stringify(out));
        assert.deepEqual(clampLines(ctx, '“ngắn”', 100, 2, '”'), ['“ngắn”']);
        // a single word longer than the line is still cut, not dropped
        const one = clampLines(ctx, '“' + 'a'.repeat(40) + '”', 100, 1, '”');
        assert.equal(one.length, 1);
        assert.match(one[0], /^“a+…”$/);
        assert.ok(fits(one, 100));
    });
});

describe('buildPDF', () => {
    const latin1 = (u8) => Buffer.from(u8).toString('latin1');
    async function parse(blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        return { bytes, text: latin1(bytes) };
    }
    // fake "JPEG" payloads, including bytes that look like PDF keywords
    const fakeJpg = (n, seed) => { const b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = (i * 31 + seed * 7) & 255; b.set(Buffer.from('endobj xref %%EOF'), 10); return b; };

    for (const pages of [1, 3]) {
        test(`${pages} page(s): header, xref offsets, stream lengths, trailer`, async () => {
            const jpgs = Array.from({ length: pages }, (_, i) => fakeJpg(500 + i * 123, i));
            const blob = buildPDF(jpgs, 1240, 1754);
            assert.equal(blob.type, 'application/pdf');
            const { bytes, text } = await parse(blob);
            assert.ok(text.startsWith('%PDF-1.4\n'));
            assert.ok(text.endsWith('%%EOF\n'));

            const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
            assert.equal(text.slice(startxref, startxref + 5), 'xref\n', 'startxref points at the xref table');
            const [, first, count] = text.slice(startxref).match(/^xref\n(\d+) (\d+)\n/).map(Number);
            const total = 2 + pages * 3;
            assert.equal(first, 0); assert.equal(count, total + 1);
            assert.match(text, new RegExp(`/Size ${total + 1} `));

            const rows = text.slice(startxref).split('\n').slice(2, 2 + count);
            assert.equal(rows[0], '0000000000 65535 f ');
            for (let i = 1; i <= total; i++) {
                assert.match(rows[i], /^\d{10} 00000 n $/, 'xref rows are 20 bytes');
                const off = Number(rows[i].slice(0, 10));
                assert.equal(text.slice(off, off + `${i} 0 obj\n`.length), `${i} 0 obj\n`, `object ${i} at its xref offset`);
            }

            assert.match(text, new RegExp(`/Type /Pages /Count ${pages} `));
            assert.equal((text.match(/\/Type \/Page /g) || []).length, pages);

            // every stream's /Length matches the bytes between "stream\n" and "\nendstream"
            const re = /\/Length (\d+) >>\nstream\n/g; let m, streams = 0;
            while ((m = re.exec(text))) {
                const start = m.index + m[0].length, len = Number(m[1]);
                assert.equal(text.slice(start + len, start + len + 10), '\nendstream', `stream at ${start}`);
                streams++;
            }
            assert.equal(streams, pages * 2, 'one content stream and one image per page');
            // the image bytes are embedded unchanged
            const img0 = text.indexOf('/Filter /DCTDecode');
            const s0 = text.indexOf('stream\n', img0) + 7;
            assert.deepEqual(bytes.slice(s0, s0 + jpgs[0].length), jpgs[0]);
            assert.match(text, /\/Width 1240 \/Height 1754 /);
        });
    }
});
