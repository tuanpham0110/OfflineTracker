/* OFFLINE TRACKER service worker — caches the app shell so it opens without a connection.
   Journal data never passes through here: it stays in the browser's localStorage. */
const CACHE = 'offline-tracker-v2';
const SHELL = [
    './',
    './index.html',
    './css/styles.css?v=2',
    './js/store.js?v=2',
    './js/ui.js?v=2',
    './js/export.js?v=2',
    './js/app.js?v=2',
    './manifest.webmanifest',
    './icons/icon.svg',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './404.html',
];

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    // Google Fonts: stale-while-revalidate
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
        e.respondWith(
            caches.open(CACHE).then(async (c) => {
                const hit = await c.match(req);
                const net = fetch(req).then((res) => { if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res; }).catch(() => hit);
                // (clone above is synchronous, before the response is handed back)
                return hit || net;
            })
        );
        return;
    }
    if (url.origin !== self.location.origin) return;

    // Pages: network first, fall back to cached shell when offline
    if (req.mode === 'navigate') {
        e.respondWith(
            fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', copy)); return res; })
                .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
        );
        return;
    }
    // Static files: cache first, refresh in background
    e.respondWith(
        caches.match(req, { ignoreSearch: false }).then((hit) => {
            const net = fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; }).catch(() => hit);
            return hit || net;
        })
    );
});
