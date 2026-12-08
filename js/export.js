/* OFFLINE TRACKER — formatting helpers, summary image (PNG) and journal PDF.
   Exports are drawn on <canvas> (so Vietnamese text renders with the site font)
   and the PDF is assembled here without any external library. */
(function () {
    'use strict';
    const OT = window.OT;

    // ---------- formatting ----------
    const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    const p2 = (n) => String(n).padStart(2, '0');
    const fmt = {
        time: (ts) => { const d = new Date(ts); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; },
        date: (ts) => { const d = new Date(ts); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`; },
        dateTime: (ts) => `${fmt.time(ts)} · ${fmt.date(ts)}`,
        dayKey: (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; },
        dayLabel: (ts) => { const d = new Date(ts); return `${WEEKDAYS[d.getDay()]}, ${p2(d.getDate())}/${p2(d.getMonth() + 1)}`; },
        clock: (ms) => {
            const s = Math.max(0, Math.floor(ms / 1000));
            return `${p2(Math.floor(s / 3600))}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}`;
        },
        duration: (ms) => {
            const m = Math.max(0, Math.round(ms / 60000));
            const h = Math.floor(m / 60), mm = m % 60;
            if (!h) return `${mm} phút`;
            return mm ? `${h} giờ ${mm} phút` : `${h} giờ`;
        },
        localInput: (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`; },
        list: (labels) => (labels && labels.length ? labels.join(', ') : '—'),
    };
    OT.fmt = fmt;

    const C = { blue: '#2563EB', deep: '#1E3A8A', ice: '#EFF6FF', soft: '#BFDBFE', white: '#FFFFFF', slate: '#334155' };
    const FAMILY = '"Open Sans", "Segoe UI", Roboto, Arial, sans-serif';

    async function fontsReady() {
        if (!document.fonts || !document.fonts.load) return;
        try {
            await Promise.race([
                Promise.all(['400', '500', '600', '700', '800'].map((w) => document.fonts.load(`${w} 32px "Open Sans"`, 'Tiếng Việt 24H'))),
                new Promise((r) => setTimeout(r, 2500)),
            ]);
        } catch (e) { /* fall back to system font */ }
    }

    function font(ctx, size, weight) { ctx.font = `${weight || 400} ${size}px ${FAMILY}`; }
    function spacing(ctx, px) { if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`; }

    function wrap(ctx, text, maxW) {
        const out = [];
        for (const para of String(text).split(/\n/)) {
            const words = para.split(/\s+/).filter(Boolean);
            if (!words.length) { out.push(''); continue; }
            let line = '';
            for (let w of words) {
                // break words longer than the line
                while (ctx.measureText(w).width > maxW) {
                    let i = w.length;
                    while (i > 1 && ctx.measureText(w.slice(0, i)).width > maxW) i--;
                    if (line) { out.push(line); line = ''; }
                    out.push(w.slice(0, i));
                    w = w.slice(i);
                }
                const test = line ? line + ' ' + w : w;
                if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; } else line = test;
            }
            if (line) out.push(line);
        }
        return out;
    }

    // Shortens text to fit maxW, ending with "…" when something was cut.
    function ellipsize(ctx, text, maxW) {
        text = String(text);
        if (ctx.measureText(text).width <= maxW) return text;
        let s = text;
        while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
        return s.trimEnd() + '…';
    }
    // Wraps text into at most maxLines lines; when it does not fit, the last line ends with "…"
    // followed by `tail` (e.g. a closing quote mark), still within maxW.
    function clampLines(ctx, text, maxW, maxLines, tail = '') {
        const lines = wrap(ctx, text, maxW);
        if (lines.length <= maxLines) return lines;
        const out = lines.slice(0, maxLines);
        out[maxLines - 1] = ellipsize(ctx, out[maxLines - 1] + ' ' + lines[maxLines], maxW - (tail ? ctx.measureText(tail).width : 0)) + tail;
        return out;
    }

    // ---------- shared summary numbers ----------
    function summaryData(state) {
        const c = state.challenge;
        const s = OT.stats(state.checkins);
        const end = OT.endOf(c);
        return {
            c, s, start: c.startAt, end, dur: end - c.startAt,
            platforms: c.platforms.map((p) => OT.label(OT.PLATFORMS, p)).join(', ') || '—',
            hardest: c.hardest === 'other' ? (c.hardestOther || 'Khác') : OT.label(OT.HARDEST, c.hardest),
        };
    }

    // ---------- summary image ----------
    async function summaryPNG(state) {
        await fontsReady();
        const W = 1080, H = 1350, M = 80;
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const x = cv.getContext('2d');
        const d = summaryData(state);
        x.fillStyle = C.white; x.fillRect(0, 0, W, H);
        x.textBaseline = 'alphabetic';

        // header
        font(x, 26, 800); spacing(x, 4); x.fillStyle = C.blue; x.fillText('OFFLINE TRACKER', M, M + 20);
        font(x, 22, 600); spacing(x, 2); x.fillStyle = C.deep; x.textAlign = 'right'; x.fillText('24 HOURS, YOUR STORY.', W - M, M + 20); x.textAlign = 'left';
        spacing(x, 0);
        x.fillStyle = C.soft; x.fillRect(M, M + 46, W - 2 * M, 2);

        // giant 24H
        font(x, 300, 800); spacing(x, -14);
        x.fillStyle = C.deep; x.fillText('24', M - 10, M + 330);
        const w24 = x.measureText('24').width;
        x.fillStyle = C.blue; x.fillText('H', M - 10 + w24 + 6, M + 330);
        spacing(x, 0);

        // dial dots on the right
        const cx = W - M - 120, cy = M + 220, r = 110;
        for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
            x.beginPath();
            x.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, i % 6 === 0 ? 9 : 5, 0, Math.PI * 2);
            x.fillStyle = C.blue; x.fill();
        }
        font(x, 30, 800); x.fillStyle = C.deep; x.textAlign = 'center'; x.fillText(fmt.duration(d.dur).replace(' phút', 'p'), cx, cy + 10); x.textAlign = 'left';

        let y = M + 400;
        font(x, 34, 600); x.fillStyle = C.deep;
        for (const ln of wrap(x, 'Bạn vừa dành ' + (OT.endedEarly(d.c) ? fmt.duration(d.dur) : '24 giờ') + ' để quan sát cách mình sử dụng mạng xã hội.', W - 2 * M)) { x.fillText(ln, M, y); y += 46; }
        y += 6;
        font(x, 24, 500); x.fillStyle = C.slate;
        x.fillText(`${fmt.dateTime(d.start)}  →  ${fmt.dateTime(d.end)}`, M, y);
        y += 34;
        x.fillText(`Tạm dừng: ${d.platforms}`, M, y);
        y += 40;

        // stat grid 2x2
        const cells = [
            [String(d.s.total), 'lần check-in'],
            [String(d.s.notOpened), 'lần không mở ứng dụng'],
            [String(d.s.opened), 'lần đã mở lại mạng xã hội'],
            [d.s.total ? fmt.list(d.s.topApp.labels) : '—', 'được nhắc đến nhiều nhất'],
        ];
        const gw = (W - 2 * M - 20) / 2, gh = 190;
        cells.forEach((cell, i) => {
            const gx = M + (i % 2) * (gw + 20), gy = y + Math.floor(i / 2) * (gh + 20);
            x.fillStyle = i === 0 ? C.blue : C.ice;
            roundRect(x, gx, gy, gw, gh, 18); x.fill();
            const isText = i === 3;
            font(x, isText ? 44 : 96, 800); x.fillStyle = i === 0 ? C.white : C.deep;
            const v = ellipsize(x, cell[0], gw - 56);
            x.fillText(v, gx + 28, gy + (isText ? 96 : 112));
            font(x, 24, 500); x.fillStyle = i === 0 ? C.white : C.slate;
            x.fillText(cell[1], gx + 28, gy + 155);
        });
        y += 2 * gh + 20 + 50;

        font(x, 24, 500); x.fillStyle = C.slate;
        const lines = [
            ['Cảm xúc ghi nhận nhiều nhất', d.s.total ? fmt.list(d.s.topFeeling.labels) : '—'],
            ['Khung giờ nhiều thôi thúc nhất', d.s.total ? fmt.list(d.s.topWindow.labels) : '—'],
        ];
        for (const [k, v] of lines) {
            font(x, 22, 500); x.fillStyle = C.slate; x.fillText(k, M, y);
            font(x, 26, 700); x.fillStyle = C.deep;
            const vv = ellipsize(x, v, W - 2 * M - 400);
            x.textAlign = 'right'; x.fillText(vv, W - M, y); x.textAlign = 'left';
            y += 18; x.fillStyle = C.soft; x.fillRect(M, y, W - 2 * M, 2); y += 40;
        }

        const quote = (state.reflection.q4 || state.reflection.q3 || '').trim();
        if (quote && y < H - 200) {
            font(x, 26, 600); x.fillStyle = C.blue;
            const ql = clampLines(x, '“' + quote + '”', W - 2 * M, Math.max(1, Math.floor((H - 130 - y) / 38)), '”');
            for (const ln of ql) { x.fillText(ln, M, y); y += 38; }
        }

        x.fillStyle = C.deep; x.fillRect(0, H - 70, W, 70);
        font(x, 20, 600); x.fillStyle = C.white; spacing(x, 2);
        x.fillText('OFFLINE TRACKER · TẠP CHÍ OFFLINE', M, H - 28);
        spacing(x, 0); font(x, 20, 400); x.fillStyle = C.soft; x.textAlign = 'right';
        x.fillText('Số liệu do người dùng tự ghi nhận', W - M, H - 28); x.textAlign = 'left';

        return await toBlob(cv, 'image/png');
    }

    function roundRect(x, X, Y, w, h, r) {
        x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r);
        x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath();
    }
    function toBlob(cv, type, q) {
        return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('canvas'))), type, q));
    }

    // ---------- journal PDF ----------
    // A4 at 150 dpi
    const PW = 1240, PH = 1754, PM = 110;

    // Lays out the journal on ONE canvas: when a page is full it is encoded to JPEG right away
    // (synchronous toDataURL) and the canvas is cleared for the next page, so memory stays at a
    // single page (~8.7 MB) however long the journal is (iOS Safari limits total canvas memory).
    // A dry pass ({ dry: true }) runs the same layout on a 1×1 canvas only to count the pages,
    // so every footer can say "Trang i/n" as soon as its page is finished.
    class Pager {
        constructor({ dry = false, total = 0, stamp = '' } = {}) {
            this.dry = dry; this.total = total; this.stamp = stamp; this.count = 0; this.jpgs = [];
            this.cv = document.createElement('canvas');
            this.cv.width = dry ? 1 : PW; this.cv.height = dry ? 1 : PH;
            this.x = this.cv.getContext('2d');
            this.add();
        }
        add() {
            if (this.count) this.flush();
            this.count++;
            const x = this.x;
            x.textAlign = 'left'; x.textBaseline = 'alphabetic'; spacing(x, 0);
            x.fillStyle = C.white; x.fillRect(0, 0, PW, PH);
            this.y = PM;
            if (this.count > 1) {
                font(x, 20, 800); spacing(x, 3); x.fillStyle = C.blue; x.fillText('OFFLINE TRACKER', PM, PM - 30); spacing(x, 0);
                x.fillStyle = C.soft; x.fillRect(PM, PM - 14, PW - 2 * PM, 2);
                this.y = PM + 30;
            }
        }
        // footer + encode the finished page
        flush() {
            if (this.dry) return;
            const x = this.x;
            x.fillStyle = C.soft; x.fillRect(PM, PH - PM + 20, PW - 2 * PM, 2);
            font(x, 17, 500); x.fillStyle = C.slate; x.textAlign = 'left'; spacing(x, 0);
            x.fillText('OFFLINE TRACKER · 24 HOURS, YOUR STORY. · Xuất ngày ' + this.stamp, PM, PH - PM + 52);
            x.textAlign = 'right'; x.fillText(`Trang ${this.count}/${this.total}`, PW - PM, PH - PM + 52); x.textAlign = 'left';
            this.jpgs.push(jpegBytes(this.cv));
        }
        // last page: encode it and release the canvas memory
        finish() { this.flush(); this.cv.width = 0; this.cv.height = 0; return this.jpgs; }
        room(h) { if (this.y + h > PH - PM - 30) this.add(); }
        text(str, o) {
            o = Object.assign({ size: 24, weight: 400, color: C.slate, lh: 1.5, indent: 0, after: 0, maxW: PW - 2 * PM }, o || {});
            font(this.x, o.size, o.weight);
            const lines = wrap(this.x, str, o.maxW - o.indent);
            const lh = Math.round(o.size * o.lh);
            for (const ln of lines) {
                this.room(lh);
                font(this.x, o.size, o.weight); this.x.fillStyle = o.color;
                this.x.fillText(ln, PM + o.indent, this.y + o.size);
                this.y += lh;
            }
            this.y += o.after;
        }
        rule(color, h) { this.room(10); this.x.fillStyle = color || C.soft; this.x.fillRect(PM, this.y, PW - 2 * PM, h || 2); this.y += 18; }
        gap(h) { this.y += h; }
    }

    function jpegBytes(cv) {
        const url = cv.toDataURL('image/jpeg', 0.9);
        if (!url.startsWith('data:image/jpeg')) throw new Error('JPEG encoding not supported');
        const bin = atob(url.slice(url.indexOf(',') + 1));
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    async function journalPDF(state) {
        await fontsReady();
        const d = summaryData(state);
        const stamp = fmt.date(Date.now());
        const dry = new Pager({ dry: true });
        drawJournal(dry, state, d);
        let total = dry.count, pg;
        // the layout is deterministic, but if the real pass ever needs another page, redo it with the right total
        for (let attempt = 0; attempt < 2; attempt++) {
            pg = new Pager({ total, stamp });
            drawJournal(pg, state, d);
            if (pg.count === total) break;
            pg.finish(); total = pg.count;
        }
        return buildPDF(pg.finish(), PW, PH);
    }

    function drawJournal(pg, state, d) {
        const x = pg.x;

        // cover header
        font(x, 26, 800); spacing(x, 4); x.fillStyle = C.blue; x.fillText('OFFLINE TRACKER', PM, PM + 10); spacing(x, 0);
        font(x, 22, 500); x.fillStyle = C.slate; x.textAlign = 'right'; x.fillText('Nhật ký 24 giờ', PW - PM, PM + 10); x.textAlign = 'left';
        x.fillStyle = C.blue; x.fillRect(PM, PM + 34, PW - 2 * PM, 4);
        pg.y = PM + 90;
        pg.text('24 HOURS. YOUR STORY.', { size: 76, weight: 800, color: C.deep, lh: 1.05, after: 16 });
        pg.text('Bạn vừa dành thời gian này để quan sát cách mình sử dụng mạng xã hội.', { size: 28, weight: 500, color: C.slate, after: 30 });

        // info table
        const info = [
            ['Thời điểm bắt đầu', fmt.dateTime(d.start)],
            ['Thời điểm kết thúc', fmt.dateTime(d.end) + (OT.endedEarly(d.c) ? ' (kết thúc sớm)' : '')],
            ['Tổng thời gian thử thách', fmt.duration(d.dur)],
            ['Nền tảng tạm dừng', d.platforms],
            ['Dự đoán điều khó nhất', d.hardest || '—'],
        ];
        for (const [k, v] of info) {
            pg.room(50);
            font(x, 22, 500); pg.x.fillStyle = C.slate; pg.x.fillText(k, PM, pg.y + 22);
            const before = pg.y;
            pg.text(v, { size: 24, weight: 700, color: C.deep, indent: 380, lh: 1.4 });
            if (pg.y - before < 40) pg.y = before + 40;
            pg.rule(C.ice, 2);
        }
        pg.gap(20);

        // stats grid
        pg.text('SỐ LIỆU TỪ NHẬT KÝ CỦA BẠN', { size: 22, weight: 800, color: C.blue, after: 12 });
        const s = d.s;
        const tiles = [
            [String(s.total), 'Tổng số lần check-in'],
            [String(s.notOpened), 'Lần lựa chọn không mở ứng dụng'],
            [String(s.opened), 'Lần đã mở lại mạng xã hội'],
            [s.total ? fmt.list(s.topApp.labels) : '—', 'Nền tảng được nhắc nhiều nhất'],
            [s.total ? fmt.list(s.topWindow.labels) : '—', 'Khung giờ nhiều thôi thúc nhất'],
            [s.total ? fmt.list(s.topFeeling.labels) : '—', 'Cảm xúc được ghi nhận nhiều nhất'],
        ];
        const tw = (PW - 2 * PM - 40) / 3, th = 150;
        pg.room(th * 2 + 20);
        tiles.forEach((t, i) => {
            const tx = PM + (i % 3) * (tw + 20), ty = pg.y + Math.floor(i / 3) * (th + 20);
            pg.x.fillStyle = i === 0 ? C.blue : C.ice; roundRect(pg.x, tx, ty, tw, th, 14); pg.x.fill();
            const isNum = i < 3;
            font(pg.x, isNum ? 64 : 28, 800); pg.x.fillStyle = i === 0 ? C.white : C.deep;
            const lines = clampLines(pg.x, t[0], tw - 40, 2);
            lines.forEach((ln, j) => pg.x.fillText(ln, tx + 22, ty + (isNum ? 76 : 50 + j * 34)));
            let ls = 19; font(pg.x, ls, 500);
            while (pg.x.measureText(t[1]).width > tw - 40 && ls > 14) { ls--; font(pg.x, ls, 500); }
            pg.x.fillStyle = i === 0 ? C.white : C.slate;
            pg.x.fillText(t[1], tx + 22, ty + th - 24);
        });
        pg.y += th * 2 + 20 + 40;
        pg.text('Số liệu được tính từ những gì bạn tự ghi nhận. Website không theo dõi hay xác minh việc sử dụng ứng dụng.', { size: 19, color: C.slate, after: 30 });

        // check-ins
        pg.room(120);
        pg.text('NHẬT KÝ CHECK-IN', { size: 22, weight: 800, color: C.blue, after: 6 });
        pg.rule(C.blue, 3);
        const list = state.checkins.slice().sort((a, b) => a.ts - b.ts);
        if (!list.length) {
            pg.text('Chưa có lần check-in nào được ghi lại trong hành trình này.', { size: 24, color: C.slate, after: 20 });
        }
        let lastDay = '';
        list.forEach((e, i) => {
            const dk = fmt.dayKey(e.ts);
            if (dk !== lastDay) {
                pg.room(140);
                pg.text(fmt.dayLabel(e.ts).toUpperCase(), { size: 19, weight: 800, color: C.blue, after: 6 });
                lastDay = dk;
            }
            pg.room(110);
            const top = pg.y;
            font(pg.x, 32, 800); pg.x.fillStyle = C.deep; pg.x.fillText(fmt.time(e.ts), PM, top + 32);
            font(pg.x, 16, 600); pg.x.fillStyle = C.slate; pg.x.fillText('#' + (i + 1), PM, top + 58);
            pg.text(OT.label(OT.CHOICES, e.choice), { size: 25, weight: 700, color: C.deep, indent: 140, lh: 1.35, after: 4 });
            pg.text(`${OT.label(OT.APPS, e.app)}  ·  ${OT.label(OT.CONTEXTS, e.context)}  ·  ${OT.label(OT.FEELINGS, e.feeling)}`, { size: 21, color: C.slate, indent: 140, lh: 1.45 });
            if (e.note) pg.text('“' + e.note + '”', { size: 21, weight: 500, color: C.blue, indent: 140, lh: 1.5, after: 2 });
            if (pg.y < top + 70) pg.y = top + 70;
            pg.gap(8); pg.rule(C.ice, 2);
        });

        // reflection
        pg.gap(20); pg.room(200);
        pg.text('TỰ PHẢN TƯ', { size: 22, weight: 800, color: C.blue, after: 6 });
        pg.rule(C.blue, 3);
        OT.REFLECTIONS.forEach((q, i) => {
            pg.room(120);
            pg.text(`${i + 1}. ${q}`, { size: 24, weight: 700, color: C.deep, lh: 1.4, after: 6 });
            const a = (state.reflection['q' + (i + 1)] || '').trim();
            pg.text(a || '(Chưa trả lời)', { size: 22, color: a ? C.slate : C.soft, lh: 1.55, after: 22 });
        });

    }

    // Minimal PDF 1.4 writer: one full-page JPEG per page.
    function buildPDF(jpgs, pxW, pxH) {
        const enc = new TextEncoder();
        const parts = []; let len = 0; const offs = [];
        const push = (d) => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); len += b.length; };
        const W = 595.28, H = 841.89;
        const n = jpgs.length;
        const pageId = (i) => 3 + i * 3, contId = (i) => 4 + i * 3, imgId = (i) => 5 + i * 3;
        const total = 2 + n * 3;
        push('%PDF-1.4\n%âãÏÓ\n');
        offs[1] = len; push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
        offs[2] = len; push(`2 0 obj\n<< /Type /Pages /Count ${n} /Kids [${jpgs.map((_, i) => pageId(i) + ' 0 R').join(' ')}] >>\nendobj\n`);
        jpgs.forEach((jpg, i) => {
            offs[pageId(i)] = len;
            push(`${pageId(i)} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${imgId(i)} 0 R >> >> /Contents ${contId(i)} 0 R >>\nendobj\n`);
            const stream = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
            offs[contId(i)] = len;
            push(`${contId(i)} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`);
            offs[imgId(i)] = len;
            push(`${imgId(i)} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
            push(jpg);
            push('\nendstream\nendobj\n');
        });
        const xref = len;
        let x = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
        for (let i = 1; i <= total; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
        push(x);
        push(`trailer\n<< /Size ${total + 1} /Root 1 0 R /Info << /Title (OFFLINE TRACKER - 24 HOURS, YOUR STORY.) /Producer (OFFLINE TRACKER) >> >>\nstartxref\n${xref}\n%%EOF\n`);
        return new Blob(parts, { type: 'application/pdf' });
    }

    // The current journey plus, for a full backup, every past journey in history.
    function journalJSON(state) {
        const out = { app: 'OFFLINE TRACKER', exportedAt: new Date().toISOString(), ...journeyJSON(state) };
        if (Array.isArray(state.history) && state.history.length) out.history = state.history.map(journeyJSON);
        return new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    }
    function journeyJSON(state) {
        return {
            challenge: state.challenge ? {
                ...state.challenge,
                startISO: new Date(state.challenge.startAt).toISOString(),
                endISO: new Date(OT.endOf(state.challenge)).toISOString(),
            } : null,
            checkins: state.checkins.slice().sort((a, b) => a.ts - b.ts).map((c) => ({
                ...c, iso: new Date(c.ts).toISOString(),
                appLabel: OT.label(OT.APPS, c.app), contextLabel: OT.label(OT.CONTEXTS, c.context),
                feelingLabel: OT.label(OT.FEELINGS, c.feeling), choiceLabel: OT.label(OT.CHOICES, c.choice),
            })),
            reflection: OT.REFLECTIONS.map((q, i) => ({ question: q, answer: state.reflection['q' + (i + 1)] || '' })),
        };
    }

    // ---------- delivering a file ----------
    // iOS / iPadOS (also iPadOS reporting itself as a Mac): <a download> of a blob is unreliable,
    // above all in the installed (standalone) app, so files go through the share sheet there
    // ("Lưu vào Tệp", AirDrop…). Elsewhere a normal download is used: on desktop a share dialog
    // would be the wrong answer to "Tải xuống".
    const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    // Returns 'shared' | 'declined' | 'needs-gesture' | 'started' | 'failed'.
    async function deliver(filename, blob) {
        if (isIOS() && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
            let file = null;
            try { file = new File([blob], filename, { type: blob.type }); } catch (e) { /* very old WebKit */ }
            if (file && navigator.canShare({ files: [file] })) {
                try { await navigator.share({ files: [file] }); return 'shared'; }
                catch (e) {
                    if (e && e.name === 'AbortError') return 'declined';
                    // share() needs a recent tap; building a PDF can take longer than that
                    if (e && e.name === 'NotAllowedError') return 'needs-gesture';
                    // any other error: fall back to a normal download below
                }
            }
        }
        try {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = filename; a.rel = 'noopener';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
            // the browser gives no signal whether the download really happened
            return 'started';
        } catch (e) { return 'failed'; }
    }

    // wrap / ellipsize / clampLines are exported for the unit tests (they only need a measureText())
    OT.exporter = { summaryPNG, journalPDF, journalJSON, deliver, buildPDF, wrap, ellipsize, clampLines };
})();
