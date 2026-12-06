#!/usr/bin/env node
// Usage: node tools/set-domain.mjs https://offline-tracker.netlify.app/
// Writes the real public URL into the SEO tags (canonical, og:url, og:image),
// creates sitemap.xml and adds the Sitemap line to robots.txt.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raw = process.argv[2];
if (!raw || !/^https:\/\//.test(raw) || /localhost|127\.0\.0\.1/.test(raw)) {
    console.error('Cần URL công khai dạng https://… (không dùng localhost).');
    process.exit(1);
}
const base = raw.endsWith('/') ? raw : raw + '/';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const indexPath = join(root, 'index.html');
let html = readFileSync(indexPath, 'utf8');
const block = `<!--canonical--><link rel="canonical" href="${base}">\n<meta property="og:url" content="${base}"><!--/canonical-->`;
html = html.replace(/<!--canonical-->[\s\S]*?(<!--\/canonical-->|$)/m, (m) => (m.includes('<!--/canonical-->') ? block : block + m.replace('<!--canonical-->', '')));
html = html.replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${base}og-image.jpg">`);
html = html.replace(/"@type": "WebApplication",\n(\s*)("url": "[^"]*",\n\s*)?/, (m, sp) => `"@type": "WebApplication",\n${sp}"url": "${base}",\n${sp}`);
writeFileSync(indexPath, html);

const today = new Date().toISOString().slice(0, 10);
writeFileSync(join(root, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
    <url><loc>${base}</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>1.0</priority></url>
</urlset>
`);
writeFileSync(join(root, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${base}sitemap.xml\n`);
console.log(`Đã cập nhật canonical, og:url, og:image, sitemap.xml, robots.txt cho ${base}`);
