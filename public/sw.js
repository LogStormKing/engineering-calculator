// Offline support for the PWA. Everything the app needs is local (no CDN), so:
// - the page itself: network first, so a new version is picked up when online;
// - hashed build assets (/assets/…): cache first, they never change under the same name.
const CACHE = 'calc-v3';

const assetsIn = (html) => [...html.matchAll(/(?:src|href)="(\.?\/?assets\/[^"]+)"/g)].map((m) => m[1]);

// On install, cache the page and every file it links (the hashed JS/CSS names are read from the
// page itself), so the app works offline right after the first visit.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const html = await fetch('./', { cache: 'no-store' }).then((r) => r.text());
    await cache.addAll(['./', './manifest.webmanifest', './icon-192.png', './icon-512.png', ...assetsIn(html)]);
  })());
  self.skipWaiting();
});

/** Keep the newest page for offline use, together with the assets it links. */
async function refresh(res) {
  const cache = await caches.open(CACHE);
  const missing = [];
  for (const url of assetsIn(await res.clone().text())) if (!(await cache.match(url))) missing.push(url);
  await cache.addAll(missing); // assets first, so the cached page never links files that are not there
  await cache.put('./', res);
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Copy before handing the page over: after that its body is already being read.
          if (res.ok) event.waitUntil(refresh(res.clone()));
          return res;
        })
        .catch(() => caches.match('./')),
    );
    return;
  }
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })),
  );
});
