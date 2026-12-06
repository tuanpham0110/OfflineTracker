// Shared helpers for the CLI tools: validate a public URL and escape text for HTML/XML/JSON-LD.

const LOCAL_HOST = /^(localhost|.*\.localhost|0\.0\.0\.0|127(?:\.\d{1,3}){3}|\[::1?\])$/i;

/**
 * Parses `raw` as a public https URL and returns its normalised href.
 * Throws an Error with a Vietnamese message when it is not usable.
 * @param {string} raw
 * @param {{ base?: boolean }} [opts] base: the URL is a site root (no query or fragment, ends with "/")
 */
export function publicUrl(raw, opts = {}) {
    let u;
    try { u = new URL(String(raw || '').trim()); } catch { throw new Error('URL không hợp lệ.'); }
    if (u.protocol !== 'https:') throw new Error('URL phải bắt đầu bằng https://');
    if (LOCAL_HOST.test(u.hostname)) throw new Error('Không dùng localhost hay địa chỉ nội bộ, hãy dùng URL công khai.');
    if (u.username || u.password) throw new Error('URL không được chứa tên đăng nhập hay mật khẩu.');
    if (opts.base) {
        if (u.search || u.hash) throw new Error('URL gốc của site không được có ?query hay #fragment.');
        if (!u.pathname.endsWith('/')) u.pathname += '/';
    }
    return u.href;
}

const XML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const HTML = { ...XML, "'": '&#39;' };
/** Escapes text for XML/SVG content and attributes. */
export const escXml = (s) => String(s).replace(/[&<>"']/g, (c) => XML[c]);
/** Escapes text for HTML content and quoted attributes. */
export const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => HTML[c]);
/** JSON string literal that is safe inside <script type="application/ld+json">. */
export const jsonInScript = (s) => JSON.stringify(String(s)).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
