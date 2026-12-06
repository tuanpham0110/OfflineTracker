/* OFFLINE TRACKER service worker — caches the app shell so it opens without a connection.
   Journal data never passes through here: it stays in the browser's localStorage.
   CACHE and the ?v= values below are written by `npm run sync` (tools/sync.mjs): do not edit them by hand. */
const CACHE = 'offline-tracker-92e08469db';
const SHELL = [
    './',
    './index.html',
    './css/styles.css?v=293263de',
    './js/store.js?v=c0a67a5d',
    './js/ui.js?v=4c046efd',
    './js/export.js?v=6f961001',
    './js/app.js?v=b0e15358',
    './manifest.webmanifest',
    './icons/icon.svg',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './404.html',
];
// After this long without an answer, a navigation is served from the cached shell (if any).
const NAV_TIMEOUT_MS = 4000;
const SCOPE_PATH = new URL('./', self.location).pathname;

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k.startsWith('offline-tracker-') && k !== CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

const isShellPath = (pathname) => pathname === SCOPE_PATH || pathname === SCOPE_PATH + 'index.html';
const isHTML = (res) => (res.headers.get('content-type') || '').toLowerCase().includes('text/html');

// Starts the network request and returns it together with the background cache write.
// The clone is taken in the first reaction to the response, before the page reads its body;
// the write promise never rejects, so it can be handed to e.waitUntil() straight away.
function fetchAndStore(req, cacheKey, shouldStore) {
    const network = fetch(req);
    const stored = network.then((res) => {
        if (!shouldStore(res)) return undefined;
        const copy = res.clone();
        return caches.open(CACHE).then((c) => c.put(cacheKey, copy));
    }).catch(() => undefined);
    return { network, stored };
}

const timeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    // Google Fonts: stale-while-revalidate (the CSS link has no crossorigin, so it may be opaque)
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
        const { network, stored } = fetchAndStore(req, req, (res) => res.ok || res.type === 'opaque');
        e.waitUntil(stored);
        e.respondWith(caches.match(req).then((hit) => hit || network));
        return;
    }
    if (url.origin !== self.location.origin) return;

    // Pages: network first. Only a successful HTML response for the app shell URL may replace
    // the cached shell, so opening /qr/….png or a 404 page can never overwrite it.
    if (req.mode === 'navigate') {
        const { network, stored } = fetchAndStore(req, './index.html', (res) => res.ok && !res.redirected && isShellPath(url.pathname) && isHTML(res));
        e.waitUntil(stored);
        e.respondWith((async () => {
            const cached = await caches.match('./index.html');
            try {
                if (!cached) return await network;
                // slow connection: fall back to the shell after NAV_TIMEOUT_MS (the update above still finishes)
                return await Promise.race([network, timeout(NAV_TIMEOUT_MS).then(() => cached)]);
            } catch (err) {
                return cached || Response.error();
            }
        })());
        return;
    }

    // Static files: cache first, refresh in the background
    const { network, stored } = fetchAndStore(req, req, (res) => res.ok && res.type === 'basic');
    e.waitUntil(stored);
    e.respondWith(caches.match(req).then((hit) => hit || network));
});
