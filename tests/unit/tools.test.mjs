// Tests for the CLI scripts in tools/. Scripts that write files run on a temporary copy of the site.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { publicUrl, escXml, escHtml, jsonInScript } from '../../tools/url.mjs';
import { encode, toSVGPath } from '../../tools/qr.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const temps = [];
/** Copy of the site (no .git / node_modules / tests) in a temp folder. */
function siteCopy() {
    const dir = mkdtempSync(join(tmpdir(), 'ot-site-'));
    temps.push(dir);
    cpSync(ROOT, dir, { recursive: true, filter: (src) => !/[\\/](\.git|node_modules|tests|test-results|playwright-report)([\\/]|$)/.test(src.slice(ROOT.length - 1)) });
    return dir;
}
const run = (cwd, script, args = []) => spawnSync(process.execPath, [join(cwd, 'tools', script), ...args], { cwd, encoding: 'utf8' });
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('tools/url.mjs', () => {
    test('accepts public https URLs and normalises them', () => {
        assert.equal(publicUrl('https://Example.com'), 'https://example.com/');
        assert.equal(publicUrl('  https://a.b/x?y=1#z  '), 'https://a.b/x?y=1#z');
        assert.equal(publicUrl('https://a.b/sub', { base: true }), 'https://a.b/sub/');
    });
    test('rejects what cannot be a public site URL', () => {
        for (const bad of ['', 'abc', 'http://a.b/', 'ftp://a.b/', 'javascript:alert(1)', 'https://localhost/', 'https://app.localhost/', 'https://127.0.0.1/', 'https://0.0.0.0/', 'https://[::1]/', 'https://user:pw@a.b/']) {
            assert.throws(() => publicUrl(bad), Error, bad);
        }
        assert.throws(() => publicUrl('https://a.b/?q=1', { base: true }));
        assert.throws(() => publicUrl('https://a.b/#x', { base: true }));
    });
    test('escaping for XML, HTML and JSON-LD', () => {
        assert.equal(escXml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;');
        assert.equal(escHtml(`"'<>&`), '&quot;&#39;&lt;&gt;&amp;');
        const j = jsonInScript('</script><b>&');
        assert.ok(!/[<>&]/.test(j));
        assert.equal(JSON.parse(j), '</script><b>&');
    });
});

describe('tools/qr.mjs', () => {
    // Format information as in ISO/IEC 18004 (level M = 00), and where the two copies sit.
    function formatBits(mask) {
        const data = (0b00 << 3) | mask;
        let rem = data;
        for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
        return ((data << 10) | rem) ^ 0x5412;
    }
    const bit = (x, i) => ((x >>> i) & 1) === 1;

    test('version grows with the text; size = 17 + 4·version', () => {
        let last = 0;
        for (const len of [1, 14, 30, 60, 100, 150, 200]) {
            const q = encode('x'.repeat(len));
            assert.equal(q.size, 17 + 4 * q.version);
            assert.equal(q.modules.length, q.size);
            assert.ok(q.modules.every((r) => r.length === q.size && r.every((v) => typeof v === 'boolean')));
            assert.ok(q.version >= last); last = q.version;
        }
        assert.equal(encode('x'.repeat(14)).version, 1);
        assert.equal(encode('x'.repeat(15)).version, 2);
        assert.throws(() => encode('x'.repeat(300)));
    });

    for (const url of ['https://offline-tracker.netlify.app/', 'https://ví-dụ.vn/đường-dẫn?q=tiếng việt']) {
        test(`function patterns and format info are valid: ${url}`, () => {
            const { modules: g, size, mask } = encode(url);
            // finder patterns (7×7 rings) in three corners, separated by a light border
            for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
                for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
                    const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
                    assert.equal(g[r0 + r][c0 + c], ring !== 2, `finder at ${r0},${c0}`);
                }
            }
            for (let i = 8; i < size - 8; i++) {
                assert.equal(g[6][i], i % 2 === 0, 'horizontal timing');
                assert.equal(g[i][6], i % 2 === 0, 'vertical timing');
            }
            assert.equal(g[size - 8][8], true, 'dark module');
            assert.ok(mask >= 0 && mask < 8);
            const f = formatBits(mask);
            for (let i = 0; i <= 5; i++) assert.equal(g[i][8], bit(f, i));
            assert.equal(g[7][8], bit(f, 6)); assert.equal(g[8][8], bit(f, 7)); assert.equal(g[8][7], bit(f, 8));
            for (let i = 9; i < 15; i++) assert.equal(g[8][14 - i], bit(f, i));
            for (let i = 0; i < 8; i++) assert.equal(g[8][size - 1 - i], bit(f, i));
            for (let i = 8; i < 15; i++) assert.equal(g[size - 15 + i][8], bit(f, i));
        });
    }

    test('toSVGPath draws one 1×1 square per dark module, offset by the quiet zone', () => {
        const d = toSVGPath([[true, false], [false, true]], 4);
        assert.equal(d, 'M4 4h1v1h-1zM5 5h1v1h-1z');
    });
});

describe('tools/serve.mjs', () => {
    let proc, port;
    before(async () => {
        // <tmp>/site is served; <tmp>/secret.txt and <tmp>/site-old/secret.txt sit just outside it
        const box = mkdtempSync(join(tmpdir(), 'ot-serve-')); temps.push(box);
        const site = join(box, 'site');
        cpSync(siteCopy(), site, { recursive: true });
        writeFileSync(join(box, 'secret.txt'), 'SECRET-OUTSIDE');
        cpSync(join(site, 'js'), join(box, 'site-old'), { recursive: true });
        writeFileSync(join(box, 'site-old', 'secret.txt'), 'SECRET-SIBLING');
        writeFileSync(join(site, '.env'), 'SECRET-DOTFILE');
        port = 20000 + Math.floor(Math.random() * 20000);
        proc = spawn(process.execPath, [join(site, 'tools', 'serve.mjs'), String(port)], { cwd: site });
        await new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error('server did not start')), 5000);
            proc.stdout.on('data', () => { clearTimeout(t); resolve(); });
            proc.on('exit', (c) => reject(new Error('server exited ' + c)));
        });
    });
    after(() => proc && proc.kill());
    // raw request: the path is sent exactly as written (fetch would normalise "../")
    const get = (path, method = 'GET') => new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, path, method }, (res) => {
            const chunks = []; res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
        });
        req.on('error', reject); req.end();
    });

    test('serves the app with the security headers (minus HSTS / upgrade-insecure-requests)', async () => {
        const r = await get('/');
        assert.equal(r.status, 200);
        assert.match(r.headers['content-type'], /text\/html/);
        assert.match(r.body, /id="page-journey"/);
        const csp = r.headers['content-security-policy'];
        assert.match(csp, /default-src 'self'/);
        assert.match(csp, /style-src 'self';/);
        assert.ok(!csp.includes('unsafe-inline'));
        assert.ok(!csp.includes('upgrade-insecure-requests'));
        assert.equal(r.headers['strict-transport-security'], undefined);
        assert.equal(r.headers['x-content-type-options'], 'nosniff');
    });
    test('content types', async () => {
        assert.match((await get('/js/app.js')).headers['content-type'], /text\/javascript/);
        assert.equal((await get('/fonts/open-sans-latin-wght.woff2')).headers['content-type'], 'font/woff2');
        assert.match((await get('/manifest.webmanifest')).headers['content-type'], /manifest\+json/);
    });
    test('never serves files outside the site or dot files', async () => {
        for (const p of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/js/..%2f..%2fsecret.txt', '/..%5csecret.txt',
            '/../site-old/secret.txt', '/..%2fsite-old%2fsecret.txt', '/.env', '/%2eenv', '/a%00b']) {
            const r = await get(p);
            assert.ok(r.status === 403 || r.status === 404, `${p} → ${r.status}`);
            assert.ok(!r.body.includes('SECRET'), p);
        }
    });
    test('bad percent-encoding is 400, missing file is the 404 page, POST is 405', async () => {
        assert.equal((await get('/%E0%A4%A')).status, 400);
        const r = await get('/khong-ton-tai');
        assert.equal(r.status, 404); assert.match(r.body, /Không tìm thấy trang/);
        assert.equal((await get('/', 'POST')).status, 405);
        const h = await get('/', 'HEAD'); assert.equal(h.status, 200); assert.equal(h.body, '');
    });
});

describe('tools/sync.mjs', () => {
    test('the repository is in sync', () => {
        const r = run(ROOT, 'sync.mjs', ['--check']);
        assert.equal(r.status, 0, r.stderr);
    });
    test('a changed file is detected, then fixed; a second run changes nothing', () => {
        const dir = siteCopy();
        writeFileSync(join(dir, 'css/styles.css'), readFileSync(join(dir, 'css/styles.css'), 'utf8') + '\n/* changed */\n');
        const check = run(dir, 'sync.mjs', ['--check']);
        assert.equal(check.status, 1);
        assert.match(check.stderr, /index\.html/);
        const before = readFileSync(join(dir, 'sw.js'), 'utf8').match(/const CACHE = '([^']+)'/)[1];
        assert.equal(run(dir, 'sync.mjs').status, 0);
        const sw = readFileSync(join(dir, 'sw.js'), 'utf8');
        assert.notEqual(sw.match(/const CACHE = '([^']+)'/)[1], before, 'CACHE changes');
        const v = readFileSync(join(dir, 'index.html'), 'utf8').match(/css\/styles\.css\?v=([0-9a-f]{8})/)[1];
        assert.ok(sw.includes(`css/styles.css?v=${v}`), 'sw.js and index.html agree');
        assert.ok(readFileSync(join(dir, '404.html'), 'utf8').includes(`css/styles.css?v=${v}`));
        assert.equal(run(dir, 'sync.mjs', ['--check']).status, 0);
        assert.match(run(dir, 'sync.mjs').stdout, /Không có gì thay đổi/);
    });
    test('CRLF and LF checkouts give the same versions', () => {
        const dir = siteCopy();
        for (const f of ['css/styles.css', 'js/app.js', 'index.html', 'sw.js']) {
            const p = join(dir, f); writeFileSync(p, readFileSync(p, 'utf8').replace(/\r?\n/g, '\r\n'));
        }
        assert.equal(run(dir, 'sync.mjs', ['--check']).status, 0);
    });
    test('headers are generated from tools/headers.json', () => {
        const dir = siteCopy();
        const p = join(dir, 'tools/headers.json');
        const h = JSON.parse(readFileSync(p, 'utf8')); h.security['X-Test'] = 'yes';
        writeFileSync(p, JSON.stringify(h, null, 4));
        assert.equal(run(dir, 'sync.mjs', ['--check']).status, 1);
        run(dir, 'sync.mjs');
        assert.match(readFileSync(join(dir, '_headers'), 'utf8'), /X-Test: yes/);
        const vercel = JSON.parse(readFileSync(join(dir, 'vercel.json'), 'utf8'));
        assert.ok(JSON.stringify(vercel).includes('"X-Test"'));
    });
});

describe('tools/set-domain.mjs', () => {
    /** Site copy whose index.html has the given line endings (Windows checkouts have CRLF). */
    const copyWithEOL = (eol) => {
        const dir = siteCopy(), p = join(dir, 'index.html');
        writeFileSync(p, readFileSync(p, 'utf8').replace(/\r?\n/g, eol));
        return dir;
    };

    for (const [name, eol] of [['LF', '\n'], ['CRLF', '\r\n']]) test(`${name}: writes canonical, og tags, JSON-LD, sitemap and robots; a second run does not duplicate`, () => {
        const dir = copyWithEOL(eol);
        const r1 = run(dir, 'set-domain.mjs', ['https://example.com/tracker']);
        assert.equal(r1.status, 0, r1.stderr);
        const r2 = run(dir, 'set-domain.mjs', ['https://example.org/']);
        assert.equal(r2.status, 0, r2.stderr);
        const html = readFileSync(join(dir, 'index.html'), 'utf8');
        if (eol === '\r\n') assert.ok(!/[^\r]\n/.test(html), 'CRLF file keeps CRLF everywhere');
        else assert.ok(!html.includes('\r'), 'LF file gets no CR');
        assert.equal((html.match(/rel="canonical"/g) || []).length, 1);
        assert.match(html, /<link rel="canonical" href="https:\/\/example\.org\/">/);
        assert.match(html, /<meta property="og:url" content="https:\/\/example\.org\/">/);
        assert.match(html, /<meta property="og:image" content="https:\/\/example\.org\/og-image\.jpg">/);
        assert.equal((html.match(/"url": "https:\/\/example\.org\/"/g) || []).length, 1);
        assert.match(readFileSync(join(dir, 'sitemap.xml'), 'utf8'), /<loc>https:\/\/example\.org\/<\/loc>/);
        const robots = readFileSync(join(dir, 'robots.txt'), 'utf8');
        assert.equal((robots.match(/Sitemap:/g) || []).length, 1);
        assert.match(robots, /Sitemap: https:\/\/example\.org\/sitemap\.xml\n$/);
    });
    test('without the JSON-LD block it fails loudly and writes nothing', () => {
        const dir = siteCopy(), p = join(dir, 'index.html');
        const html = readFileSync(p, 'utf8').replace('"@type": "WebApplication"', '"@type": "WebSite"');
        writeFileSync(p, html);
        const r = run(dir, 'set-domain.mjs', ['https://example.com/']);
        assert.equal(r.status, 1);
        assert.match(r.stderr, /JSON-LD/);
        assert.equal(readFileSync(p, 'utf8'), html);
    });
    test('special characters in the URL are escaped, not interpreted', () => {
        const dir = siteCopy();
        const r = run(dir, 'set-domain.mjs', ['https://example.com/a"b<c>$&/']);
        assert.equal(r.status, 0, r.stderr);
        const html = readFileSync(join(dir, 'index.html'), 'utf8');
        const canon = html.match(/<link rel="canonical" href="([^"]*)">/)[1];
        assert.ok(!/[<>"]/.test(canon), canon);
        assert.ok(canon.includes('$&amp;'), `"$&" is written literally and escaped: ${canon}`);
        assert.ok(!html.includes('a"b<c>'), 'raw quote / angle brackets never reach the HTML');
        const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
        assert.doesNotThrow(() => JSON.parse(ld), 'JSON-LD stays valid');
    });
    test('refuses a bad URL and changes nothing', () => {
        const dir = siteCopy();
        const before = readFileSync(join(dir, 'index.html'), 'utf8');
        for (const bad of ['http://example.com/', 'https://localhost/', 'https://a.b/?x=1', 'nonsense']) {
            const r = run(dir, 'set-domain.mjs', [bad]);
            assert.equal(r.status, 1, bad);
        }
        assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), before);
        assert.ok(!existsSync(join(dir, 'sitemap.xml')) || readFileSync(join(ROOT, 'sitemap.xml'), 'utf8') === readFileSync(join(dir, 'sitemap.xml'), 'utf8'));
    });
});

describe('tools/make-qr.mjs', () => {
    // minimal PNG reader: checks the signature, every chunk CRC and the image size
    const CRC = Array.from({ length: 256 }, (_, k) => { let c = k; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    function readPNG(buf) {
        assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
        let o = 8; const chunks = {}; const idat = [];
        while (o < buf.length) {
            const len = buf.readUInt32BE(o), type = buf.toString('latin1', o + 4, o + 8), data = buf.subarray(o + 8, o + 8 + len);
            assert.equal(buf.readUInt32BE(o + 8 + len), crc(buf.subarray(o + 4, o + 8 + len)), `CRC of ${type}`);
            if (type === 'IDAT') idat.push(data); else chunks[type] = data;
            o += 12 + len;
        }
        const w = chunks.IHDR.readUInt32BE(0), h = chunks.IHDR.readUInt32BE(4);
        return { w, h, depth: chunks.IHDR[8], color: chunks.IHDR[9], raw: inflateSync(Buffer.concat(idat)), end: 'IEND' in chunks };
    }

    test('writes the QR in SVG and PNG, the poster and the URL note', () => {
        const out = mkdtempSync(join(tmpdir(), 'ot-qr-')); temps.push(out);
        const url = 'https://offline-tracker.netlify.app/';
        const r = run(ROOT, 'make-qr.mjs', [url, out]);
        assert.equal(r.status, 0, r.stderr);
        assert.deepEqual(readdirSync(out).sort(), ['offline-tracker-qr-poster.svg', 'offline-tracker-qr.png', 'offline-tracker-qr.svg', 'qr-url.txt']);
        const q = encode(url), n = q.size + 8;
        const png = readPNG(readFileSync(join(out, 'offline-tracker-qr.png')));
        assert.ok(png.end);
        assert.equal(png.w, png.h); assert.equal(png.w % n, 0, 'whole pixels per module');
        assert.equal(png.depth, 8); assert.equal(png.color, 2);
        assert.equal(png.raw.length, png.h * (1 + png.w * 3));
        // the top-left module of the finder pattern is dark (blue), the quiet zone is white
        const scale = png.w / n, px = (x, y) => [...png.raw.subarray(y * (1 + png.w * 3) + 1 + x * 3, y * (1 + png.w * 3) + 4 + x * 3)];
        assert.deepEqual(px(4 * scale + 1, 4 * scale + 1), [0x25, 0x63, 0xeb]);
        assert.deepEqual(px(1, 1), [255, 255, 255]);
        const svg = readFileSync(join(out, 'offline-tracker-qr.svg'), 'utf8');
        assert.ok(svg.includes(`viewBox="0 0 ${n} ${n}"`));
        assert.ok(svg.includes(`<desc>${url}</desc>`));
        assert.match(readFileSync(join(out, 'qr-url.txt'), 'utf8'), new RegExp(url.replace(/[./]/g, '\\$&')));
        const poster = readFileSync(join(out, 'offline-tracker-qr-poster.svg'), 'utf8');
        assert.ok(!/@import|googleapis|url\(\s*['"]?https?:/.test(poster), 'the poster loads nothing from a CDN');
    });
    test('escapes the URL inside the SVG files', () => {
        const out = mkdtempSync(join(tmpdir(), 'ot-qr-')); temps.push(out);
        assert.equal(run(ROOT, 'make-qr.mjs', ['https://a.b/?x=<y>&z="1"', out]).status, 0);
        for (const f of ['offline-tracker-qr.svg', 'offline-tracker-qr-poster.svg']) {
            const svg = readFileSync(join(out, f), 'utf8');
            assert.ok(!svg.includes('<y>'), f);
        }
    });
    test('refuses a non-public URL and writes nothing', () => {
        const out = join(mkdtempSync(join(tmpdir(), 'ot-qr-')), 'qr'); temps.push(out);
        for (const bad of ['http://a.b/', 'https://127.0.0.1/', '']) assert.equal(run(ROOT, 'make-qr.mjs', [bad, out]).status, 1, bad);
        assert.ok(!existsSync(out));
    });
});
