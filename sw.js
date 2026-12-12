// MedBoard Prep v6.3 — offline service worker (deploy build, app served as index.html).
// Strategy: network-first for same-origin files (so app updates arrive when
// online, cached copy serves when offline); cache-first for CDN libraries
// (Chart.js / JSZip / pdf.js / Firebase SDK are versioned URLs, safe to cache
// forever). Everything else — Firebase sign-in and Firestore traffic in
// particular — goes straight to the network, untouched.
const CACHE = 'medboard-v6.3.0';
// index.html now carries the manifest and both icons inline, so the shell is
// just the page itself. This file is optional: without it the app still runs,
// it simply loses offline caching.
const SHELL = [
  './',
  './index.html'
];
// Versioned library hosts worth keeping offline.
const CDN_HOSTS = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'www.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.allSettled(SHELL.map(u => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const sameOrigin = url.origin === location.origin;

  if (sameOrigin) {
    // Firebase Hosting's reserved /__/ URLs (project config, auth helpers)
    // must never be served from a cache.
    if (url.pathname.startsWith('/__/')) return;
    // Network-first: fresh app when online, cached app when offline.
    e.respondWith(
      fetch(e.request).then(r => {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return r;
      }).catch(() =>
        caches.match(e.request).then(m => m || caches.match('./index.html'))
      )
    );
  } else if (CDN_HOSTS.includes(url.hostname)) {
    // Cache-first for CDN libs. <script src> loads without CORS, so those
    // responses are opaque (status 0) — keep them too, or the app's charts,
    // .apkg import and PDF parsing don't work offline.
    e.respondWith(
      caches.match(e.request).then(m => m || fetch(e.request).then(r => {
        if (r.ok || r.type === 'opaque') {
          const copy = r.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return r;
      }))
    );
  }
  // Anything else cross-origin (Firestore, Firebase Auth, …) is not intercepted.
});
