#!/usr/bin/env node
// Usage: node tools/set-domain.mjs https://offline-tracker.netlify.app/
// Writes the real public URL into the SEO tags (canonical, og:url, og:image, JSON-LD url),
// creates sitemap.xml and adds the Sitemap line to robots.txt.
// The URL is validated with new URL() and escaped for each place it is written to.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicUrl, escHtml, escXml, jsonInScript } from './url.mjs';

let base;
try { base = publicUrl(process.argv[2], { base: true }); }
catch (e) {
    console.error(`${e.message}\nCần URL công khai dạng https://ten-mien/ (không dùng localhost).`);
    process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const attr = escHtml(base);

const indexPath = join(root, 'index.html');
let html = readFileSync(indexPath, 'utf8');
// keep the file's own line endings (a Windows checkout has CRLF: git core.autocrlf)
const EOL = html.includes('\r\n') ? '\r\n' : '\n';
// replacement callbacks (not strings), so "$&" or "$1" in a URL is never treated as a pattern
const block = `<!--canonical--><link rel="canonical" href="${attr}">${EOL}<meta property="og:url" content="${attr}"><!--/canonical-->`;
// first run: replace the bare marker; later runs: replace the whole block written before
html = html.includes('<!--/canonical-->')
    ? html.replace(/<!--canonical-->[\s\S]*?<!--\/canonical-->/, () => block)
    : html.replace('<!--canonical-->', () => block);
html = html.replace(/<meta property="og:image" content="[^"]*">/, () => `<meta property="og:image" content="${escHtml(base + 'og-image.jpg')}">`);
const ld = /"@type": "WebApplication",\r?\n([ \t]*)("url": "(?:[^"\\]|\\.)*",\r?\n[ \t]*)?/;
if (!ld.test(html)) {
    console.error('Không tìm thấy khối JSON-LD "@type": "WebApplication" trong index.html; chưa ghi gì.');
    process.exit(1);
}
html = html.replace(ld, (m, sp) => `"@type": "WebApplication",${EOL}${sp}"url": ${jsonInScript(base)},${EOL}${sp}`);
writeFileSync(indexPath, html);

const today = new Date().toISOString().slice(0, 10);
writeFileSync(join(root, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    <url><loc>${escXml(base)}</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>1.0</priority></url>
</urlset>
`);
// keep any rules already in robots.txt; only (re)write the Sitemap line
const robotsPath = join(root, 'robots.txt');
let robots = 'User-agent: *\nAllow: /\n';
try { robots = readFileSync(robotsPath, 'utf8'); } catch { /* no robots.txt yet */ }
robots = robots.split(/\r?\n/).filter((l) => !/^\s*#?\s*Sitemap:/i.test(l)).join('\n').replace(/\n*$/, '\n');
writeFileSync(robotsPath, `${robots}Sitemap: ${base}sitemap.xml\n`);
console.log(`Đã cập nhật canonical, og:url, og:image, JSON-LD, sitemap.xml, robots.txt cho ${base}`);
console.log('Nhớ chạy `npm run sync` rồi deploy lại (index.html đã đổi).');
