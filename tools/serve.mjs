#!/usr/bin/env node
// Local static server: node tools/serve.mjs [port] [--host <address>]
// Listens on 127.0.0.1 only unless --host is given (e.g. --host 0.0.0.0 to test from a phone on the LAN).
// Sends the same security headers as production (minus HSTS) and gzip-compresses text files.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, extname, dirname, resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
let port = 5173, host = '127.0.0.1';
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--host') host = args[++i] || host;
    else if (/^\d+$/.test(args[i])) port = Number(args[i]);
}
const security = { ...JSON.parse(readFileSync(join(root, 'tools', 'headers.json'), 'utf8')).security };
delete security['Strict-Transport-Security'];
security['Content-Security-Policy'] = security['Content-Security-Policy'].replace('; upgrade-insecure-requests', '');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };
const TEXT = /^(text|application\/(json|manifest|xml)|image\/svg)/;

// Maps a URL path to a file inside root, or returns null when it must not be served:
// anything outside root (including sibling folders such as ../offline-tracker-old), and
// dot files/folders (.git, .vscode, .env…).
function toFile(pathname) {
    if (pathname.includes('\0')) return null;
    const file = resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname));
    const rel = relative(root, file);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return null;
    if (rel.split(sep).some((part) => part.startsWith('.'))) return null;
    return file;
}

function send(req, res, status, body, type) {
    const headers = { ...security, 'Content-Type': type, 'Cache-Control': 'no-cache' };
    if (TEXT.test(type) && /gzip/.test(req.headers['accept-encoding'] || '')) { body = gzipSync(body); headers['Content-Encoding'] = 'gzip'; headers['Vary'] = 'Accept-Encoding'; }
    res.writeHead(status, headers).end(req.method === 'HEAD' ? undefined : body);
}

createServer(async (req, res) => {
    try {
        if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
        let pathname;
        try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
        catch { send(req, res, 400, Buffer.from('400 Bad Request'), TYPES['.txt']); return; }
        const file = toFile(pathname);
        if (!file) { send(req, res, 403, Buffer.from('403 Forbidden'), TYPES['.txt']); return; }
        try {
            send(req, res, 200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream');
        } catch {
            send(req, res, 404, await readFile(join(root, '404.html')), TYPES['.html']);
        }
    } catch (err) {
        console.error(err);
        if (!res.headersSent) res.writeHead(500).end();
        else res.destroy();
    }
}).listen(port, host, () => {
    const shown = host === '0.0.0.0' || host === '::' ? 'localhost' : host.includes(':') ? `[${host}]` : host;
    console.log(`OFFLINE TRACKER: http://${shown}:${port}/${host === '127.0.0.1' ? '' : `  (đang mở trên ${host})`}`);
});
