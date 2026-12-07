// Structural checks for exported files, shared by the unit and browser tests.
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';

/** Checks a PDF made by buildPDF(): header, xref offsets, stream lengths. Returns { pages }. */
export function inspectPDF(buf) {
    const text = Buffer.from(buf).toString('latin1');
    assert.ok(text.startsWith('%PDF-1.4\n'), 'PDF header');
    assert.ok(text.endsWith('%%EOF\n'), 'PDF ends with %%EOF');
    const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
    assert.equal(text.slice(startxref, startxref + 5), 'xref\n', 'startxref points at the xref table');
    const count = Number(text.slice(startxref).match(/^xref\n0 (\d+)\n/)[1]);
    const rows = text.slice(startxref).split('\n').slice(2, 2 + count);
    for (let i = 1; i < count; i++) {
        const off = Number(rows[i].slice(0, 10));
        assert.equal(text.slice(off, off + `${i} 0 obj`.length), `${i} 0 obj`, `object ${i} at its xref offset`);
    }
    const re = /\/Length (\d+) >>\nstream\n/g; let m;
    while ((m = re.exec(text))) {
        const start = m.index + m[0].length;
        assert.equal(text.slice(start + Number(m[1]), start + Number(m[1]) + 10), '\nendstream', 'stream /Length');
    }
    const pages = Number(text.match(/\/Type \/Pages \/Count (\d+)/)[1]);
    assert.equal((text.match(/\/Type \/Page /g) || []).length, pages);
    assert.equal((text.match(/\/Filter \/DCTDecode/g) || []).length, pages, 'one JPEG per page');
    return { pages };
}

/** Checks a PNG: signature and every chunk CRC. Returns { width, height }. */
export function inspectPNG(buf) {
    buf = Buffer.from(buf);
    assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'PNG signature');
    const table = Array.from({ length: 256 }, (_, k) => { let c = k; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    let o = 8, ihdr = null, end = false; const idat = [];
    while (o < buf.length) {
        const len = buf.readUInt32BE(o), type = buf.toString('latin1', o + 4, o + 8);
        assert.equal(buf.readUInt32BE(o + 8 + len), crc(buf.subarray(o + 4, o + 8 + len)), `CRC of ${type}`);
        if (type === 'IHDR') ihdr = buf.subarray(o + 8, o + 8 + len);
        if (type === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len));
        if (type === 'IEND') end = true;
        o += 12 + len;
    }
    assert.ok(ihdr && end && idat.length, 'IHDR, IDAT and IEND present');
    assert.doesNotThrow(() => inflateSync(Buffer.concat(idat)), 'image data inflates');
    return { width: ihdr.readUInt32BE(0), height: ihdr.readUInt32BE(4) };
}
