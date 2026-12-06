#!/usr/bin/env node
// Local static server: node tools/serve.mjs [port]
// Sends the same security headers as production (minus HSTS) and gzip-compresses text files.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2]) || 5173;
const security = JSON.parse(readFileSync(join(root, 'tools', 'headers.json'), 'utf8'));
delete security['Strict-Transport-Security'];
security['Content-Security-Policy'] = security['Content-Security-Policy'].replace('; upgrade-insecure-requests', '');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };
const TEXT = /^(text|application\/(json|manifest|xml)|image\/svg)/;

createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(root, p));
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    let body, status = 200, type;
    try { body = await readFile(file); type = TYPES[extname(file)] || 'application/octet-stream'; }
    catch { status = 404; body = await readFile(join(root, '404.html')); type = TYPES['.html']; }
    const headers = { ...security, 'Content-Type': type, 'Cache-Control': 'no-cache' };
    if (TEXT.test(type) && /gzip/.test(req.headers['accept-encoding'] || '')) { body = gzipSync(body); headers['Content-Encoding'] = 'gzip'; headers['Vary'] = 'Accept-Encoding'; }
    res.writeHead(status, headers).end(body);
}).listen(port, () => console.log(`OFFLINE TRACKER: http://localhost:${port}/`));
