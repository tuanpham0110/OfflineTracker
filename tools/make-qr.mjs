#!/usr/bin/env node
// Usage:  node tools/make-qr.mjs https://your-site.netlify.app/  [outputDir]
// Writes: offline-tracker-qr.svg, offline-tracker-qr.png, offline-tracker-qr-poster.svg, qr-url.txt
// No dependencies (Node 18+).
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode, toSVGPath } from './qr.mjs';
import { publicUrl, escXml } from './url.mjs';

let url;
try { url = publicUrl(process.argv[2]); }
catch (e) {
    console.error(`${e.message}\nCần một URL công khai bắt đầu bằng https://\nVí dụ: node tools/make-qr.mjs https://offline-tracker.netlify.app/`);
    process.exit(1);
}
const out = process.argv[3] || join(dirname(fileURLToPath(import.meta.url)), '..', 'qr');
mkdirSync(out, { recursive: true });

const BLUE = '#2563EB', DEEP = '#1E3A8A', WHITE = '#FFFFFF', SLATE = '#334155';
const QUIET = 4;
const qr = encode(url);
const n = qr.size + QUIET * 2;
const path = toSVGPath(qr.modules, QUIET);

// 1) QR SVG
const qrSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="1024" height="1024" shape-rendering="crispEdges">
    <title>OFFLINE TRACKER – SCAN TO START</title>
    <desc>${escXml(url)}</desc>
    <rect width="${n}" height="${n}" fill="${WHITE}"/>
    <path d="${path}" fill="${BLUE}"/>
</svg>\n`;
writeFileSync(join(out, 'offline-tracker-qr.svg'), qrSvg);

// 2) QR PNG (about 2000 px, exact integer module size)
const scale = Math.max(1, Math.floor(2048 / n));
const px = n * scale;
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const fg = hex(BLUE), bg = hex(WHITE);
const raw = Buffer.alloc((px * 3 + 1) * px);
for (let y = 0; y < px; y++) {
    const row = y * (px * 3 + 1); raw[row] = 0;
    const my = Math.floor(y / scale) - QUIET;
    for (let x = 0; x < px; x++) {
        const mx = Math.floor(x / scale) - QUIET;
        const dark = my >= 0 && mx >= 0 && my < qr.size && mx < qr.size && qr.modules[my][mx];
        const c = dark ? fg : bg; const o = row + 1 + x * 3;
        raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2];
    }
}
const crcTable = Array.from({ length: 256 }, (_, k) => { let c = k; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(px, 0); ihdr.writeUInt32BE(px, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const phys = Buffer.alloc(9); phys.writeUInt32BE(11811, 0); phys.writeUInt32BE(11811, 4); phys[8] = 1; // 300 dpi
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('pHYs', phys), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
writeFileSync(join(out, 'offline-tracker-qr.png'), png);

// 3) Magazine poster (A5 proportions, 1480 × 2100 units)
const W = 1480, H = 2100, M = 120;
const qrBox = 820, qx = (W - qrBox) / 2, qy = 760;
const shortUrl = url.replace(/^https:\/\//, '').replace(/\/$/, '');
const ticks = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2 - Math.PI / 2, major = i % 6 === 0;
    const cx = W - M - 130, cy = 330, r1 = major ? 92 : 104, r2 = 120;
    return `<line x1="${(cx + Math.cos(a) * r1).toFixed(1)}" y1="${(cy + Math.sin(a) * r1).toFixed(1)}" x2="${(cx + Math.cos(a) * r2).toFixed(1)}" y2="${(cy + Math.sin(a) * r2).toFixed(1)}" stroke="${major ? DEEP : '#BFDBFE'}" stroke-width="${major ? 8 : 5}" stroke-linecap="round"/>`;
}).join('');
const poster = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
    <title>OFFLINE TRACKER – SCAN TO START YOUR 24H JOURNEY</title>
    <desc>QR encodes: ${escXml(url)}</desc>
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Open+Sans:wght@500;700;800&amp;display=swap');
        text { font-family: 'Open Sans', 'Segoe UI', Arial, sans-serif; }
    </style>
    <rect width="${W}" height="${H}" fill="${WHITE}"/>
    <text x="${M}" y="${M + 40}" font-size="40" font-weight="800" fill="${BLUE}" letter-spacing="8">OFFLINE TRACKER</text>
    <rect x="${M}" y="${M + 74}" width="${W - 2 * M}" height="4" fill="${BLUE}"/>
    <text x="${M - 8}" y="${M + 420}" font-size="300" font-weight="800" fill="${DEEP}" letter-spacing="-14">24<tspan fill="${BLUE}">H</tspan></text>
    ${ticks}
    <text x="${M}" y="${M + 520}" font-size="64" font-weight="800" fill="${DEEP}" letter-spacing="-1">24 HOURS, YOUR STORY.</text>
    <rect x="${qx - 24}" y="${qy - 24}" width="${qrBox + 48}" height="${qrBox + 48}" fill="none" stroke="#BFDBFE" stroke-width="4" rx="28"/>
    <svg x="${qx}" y="${qy}" width="${qrBox}" height="${qrBox}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges">
        <rect width="${n}" height="${n}" fill="${WHITE}"/>
        <path d="${path}" fill="${BLUE}"/>
    </svg>
    <text x="${W / 2}" y="${qy + qrBox + 130}" text-anchor="middle" font-size="46" font-weight="800" fill="${BLUE}" letter-spacing="6">SCAN TO START YOUR 24H JOURNEY</text>
    <text x="${W / 2}" y="${qy + qrBox + 220}" text-anchor="middle" font-size="38" font-weight="500" fill="${DEEP}">“Thử tạm rời xa mạng xã hội trong 24 giờ</text>
    <text x="${W / 2}" y="${qy + qrBox + 272}" text-anchor="middle" font-size="38" font-weight="500" fill="${DEEP}">và ghi lại câu chuyện của bạn.”</text>
    <rect x="${M}" y="${H - M - 70}" width="${W - 2 * M}" height="2" fill="#BFDBFE"/>
    <text x="${M}" y="${H - M - 18}" font-size="26" font-weight="500" fill="${SLATE}">${escXml(shortUrl.length > 60 ? shortUrl.slice(0, 57) + '…' : shortUrl)}</text>
    <text x="${W - M}" y="${H - M - 18}" text-anchor="end" font-size="26" font-weight="700" fill="${BLUE}">Không cần tài khoản · Dữ liệu ở trên máy bạn</text>
</svg>\n`;
writeFileSync(join(out, 'offline-tracker-qr-poster.svg'), poster);
writeFileSync(join(out, 'qr-url.txt'), `OFFLINE TRACKER – SCAN TO START\nURL được mã hóa trong QR: ${url}\nQR version ${qr.version}, mức sửa lỗi ${qr.ecc}, mask ${qr.mask}, ${qr.size}×${qr.size} module + vùng trắng ${QUIET} module mỗi cạnh.\nMàu: ${BLUE} trên nền ${WHITE}.\n`);
console.log(`QR v${qr.version}-${qr.ecc} (${qr.size}×${qr.size}) → ${out}\nURL: ${url}\nPNG: ${px}×${px}px`);
