// Loads the app's browser scripts (plain IIFEs that write to window.OT) into a fake window,
// so their pure logic can be unit-tested in Node without a DOM.
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

export const ROOT = new URL('../../', import.meta.url);

/** In-memory Storage with the parts of the Web Storage API that store.js uses. */
export function memoryStorage(initial = {}, { failOn = () => false } = {}) {
    const d = { ...initial };
    return {
        data: d,
        getItem: (k) => (k in d ? d[k] : null),
        setItem: (k, v) => { if (failOn(k)) throw new Error('QuotaExceededError'); d[k] = String(v); },
        removeItem: (k) => { delete d[k]; },
        key: (i) => Object.keys(d)[i] ?? null,
        get length() { return Object.keys(d).length; },
    };
}

/**
 * Runs js/<name>.js files in order against one fake window and returns window.OT.
 * @param {string[]} files e.g. ['store', 'export']
 * @param {object} [window] extra globals, e.g. { localStorage }
 */
export function loadOT(files, window = {}) {
    window.crypto ??= webcrypto;
    window.localStorage ??= memoryStorage();
    for (const f of files) {
        const src = readFileSync(new URL(`js/${f}.js`, ROOT), 'utf8');
        new Function('window', src)(window);
    }
    return window.OT;
}

/** A canvas-like context whose text is 10 px per character (enough to test line breaking). */
export const monoCtx = (px = 10) => ({ measureText: (t) => ({ width: String(t).length * px }) });
