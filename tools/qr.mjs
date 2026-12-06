// Minimal, dependency-free QR Code encoder (Model 2, byte mode, error correction level M, versions 1–10).
// Enough for any URL up to ~210 bytes. Returns a 2D array of booleans (true = dark module).

const ECC_M = { // version: [ecPerBlock, [[blocks, dataCw], ...]]
    1: [10, [[1, 16]]], 2: [16, [[1, 28]]], 3: [26, [[1, 44]]], 4: [18, [[2, 32]]], 5: [24, [[2, 43]]],
    6: [16, [[4, 27]]], 7: [18, [[4, 31]]], 8: [22, [[2, 38], [2, 39]]], 9: [22, [[3, 36], [2, 37]]], 10: [26, [[4, 43], [1, 44]]],
};
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };

// ---- Galois field GF(256) ----
const EXP = new Array(512), LOG = new Array(256);
{ let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function rsGenerator(deg) {
    let g = [1];
    for (let i = 0; i < deg; i++) {
        const n = new Array(g.length + 1).fill(0);
        for (let j = 0; j < g.length; j++) { n[j] ^= g[j]; n[j + 1] ^= gmul(g[j], EXP[i]); }
        g = n;
    }
    return g;
}
function rsRemainder(data, deg) {
    const gen = rsGenerator(deg);
    const res = data.concat(new Array(deg).fill(0));
    for (let i = 0; i < data.length; i++) {
        const c = res[i];
        if (c) for (let j = 0; j < gen.length; j++) res[i + j] ^= gmul(gen[j], c);
    }
    return res.slice(data.length);
}

function dataCapacity(v) { return ECC_M[v][1].reduce((s, [b, d]) => s + b * d, 0); }

export function encode(text) {
    const bytes = Array.from(new TextEncoder().encode(text));
    let version = 0;
    for (let v = 1; v <= 10; v++) {
        const cc = v < 10 ? 8 : 16;
        if (4 + cc + bytes.length * 8 <= dataCapacity(v) * 8) { version = v; break; }
    }
    if (!version) throw new Error('Text too long for this encoder (max version 10-M).');
    const cap = dataCapacity(version);

    // bit stream
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    put(0b0100, 4); put(bytes.length, version < 10 ? 8 : 16);
    bytes.forEach((b) => put(b, 8));
    put(0, Math.min(4, cap * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let pad = 0xec; data.length < cap; pad ^= 0xec ^ 0x11) data.push(pad);

    // split into blocks + ECC, then interleave
    const [ecLen, groups] = ECC_M[version];
    const blocks = []; let k = 0;
    for (const [n, d] of groups) for (let i = 0; i < n; i++) { const blk = data.slice(k, k + d); k += d; blocks.push({ d: blk, e: rsRemainder(blk, ecLen) }); }
    const final = [];
    const maxD = Math.max(...blocks.map((b) => b.d.length));
    for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) final.push(b.d[i]);
    for (let i = 0; i < ecLen; i++) for (const b of blocks) final.push(b.e[i]);

    // matrix
    const size = version * 4 + 17;
    const m = Array.from({ length: size }, () => new Array(size).fill(null));
    const fn = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (r, c, v) => { m[r][c] = v; fn[r][c] = true; };

    const finder = (r0, c0) => {
        for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
            const rr = r0 + r, cc = c0 + c;
            if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
            const on = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
            set(rr, cc, on);
        }
    };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    const al = ALIGN[version];
    for (const r of al) for (const c of al) {
        if ((r === 6 && c === 6) || (r === 6 && c === al[al.length - 1]) || (r === al[al.length - 1] && c === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
    set(size - 8, 8, true); // dark module
    // reserve format areas
    for (let i = 0; i < 9; i++) { if (!fn[8][i]) set(8, i, false); if (!fn[i][8]) set(i, 8, false); }
    for (let i = 0; i < 8; i++) { set(8, size - 1 - i, false); if (!fn[size - 1 - i][8]) set(size - 1 - i, 8, false); }
    // version info
    if (version >= 7) {
        let rem = version; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
        const vbits = (version << 12) | rem;
        for (let i = 0; i < 18; i++) {
            const b = ((vbits >> i) & 1) === 1, a = size - 11 + (i % 3), c = Math.floor(i / 3);
            set(a, c, b); set(c, a, b);
        }
    }

    // place data (zigzag)
    const allBits = [];
    for (const byte of final) for (let i = 7; i >= 0; i--) allBits.push((byte >> i) & 1);
    let idx = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let vert = 0; vert < size; vert++) {
            for (let j = 0; j < 2; j++) {
                const c = right - j;
                const upward = ((right + 1) & 2) === 0;
                const r = upward ? size - 1 - vert : vert;
                if (!fn[r][c]) { m[r][c] = idx < allBits.length ? allBits[idx] === 1 : false; idx++; }
            }
        }
    }

    const MASKS = [
        (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
        (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
        (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
    ];

    const withFormat = (grid, mask) => {
        const g = grid.map((row) => row.slice());
        const ecl = 0b00; // M
        const d = (ecl << 3) | mask;
        let rem = d; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
        const f = ((d << 10) | rem) ^ 0x5412;
        const bit = (i) => ((f >> i) & 1) === 1;
        // g[row][col]; first copy around the top-left finder
        for (let i = 0; i <= 5; i++) g[i][8] = bit(i);
        g[7][8] = bit(6); g[8][8] = bit(7); g[8][7] = bit(8);
        for (let i = 9; i < 15; i++) g[8][14 - i] = bit(i);
        // second copy split between top-right and bottom-left
        for (let i = 0; i < 8; i++) g[8][size - 1 - i] = bit(i);
        for (let i = 8; i < 15; i++) g[size - 15 + i][8] = bit(i);
        g[size - 8][8] = true;
        return g;
    };

    const penalty = (g) => {
        let p = 0;
        for (let pass = 0; pass < 2; pass++) for (let i = 0; i < size; i++) {
            let run = 1;
            for (let j = 1; j < size; j++) {
                const a = pass ? g[j][i] : g[i][j], b = pass ? g[j - 1][i] : g[i][j - 1];
                if (a === b) { run++; if (j === size - 1 && run >= 5) p += run - 2; }
                else { if (run >= 5) p += run - 2; run = 1; }
            }
        }
        for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) {
            const v = g[r][c]; if (v === g[r][c + 1] && v === g[r + 1][c] && v === g[r + 1][c + 1]) p += 3;
        }
        const pat = [true, false, true, true, true, false, true];
        for (let r = 0; r < size; r++) for (let c = 0; c + 7 <= size; c++) {
            for (const horiz of [true, false]) {
                let ok = true; for (let k = 0; k < 7; k++) { if ((horiz ? g[r][c + k] : g[c + k][r]) !== pat[k]) { ok = false; break; } }
                if (!ok) continue;
                const light = (a, b) => { for (let k = a; k < b; k++) { if (k < 0 || k >= size) continue; if (horiz ? g[r][k] : g[k][r]) return false; } return true; };
                if (light(c - 4, c) || light(c + 7, c + 11)) p += 40;
            }
        }
        let dark = 0; for (const row of g) for (const v of row) if (v) dark++;
        p += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
        return p;
    };

    let best = null, bestP = Infinity, bestMask = 0;
    for (let mask = 0; mask < 8; mask++) {
        const g = m.map((row, r) => row.map((v, c) => (fn[r][c] ? v : v !== MASKS[mask](r, c))));
        const gf = withFormat(g, mask);
        const p = penalty(gf);
        if (p < bestP) { bestP = p; best = gf; bestMask = mask; }
    }
    return { modules: best, size, version, mask: bestMask, ecc: 'M' };
}

export function toSVGPath(modules, quiet = 4) {
    let d = '';
    modules.forEach((row, r) => row.forEach((v, c) => { if (v) d += `M${c + quiet} ${r + quiet}h1v1h-1z`; }));
    return d;
}
