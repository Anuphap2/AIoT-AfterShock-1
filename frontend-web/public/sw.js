// Shows earthquake alerts while the site is closed, and keeps the page itself available offline.
// The page registers this file as /sw.js?api=<API address> (src/lib/push.ts).
const API = (new URL(self.location.href).searchParams.get('api') || '').replace(/\/$/, '');
const CACHE = 'quake-shell-v1';
const MAX_ASSETS = 60;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

// ---------- Alerts ----------

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // An unreadable message still has to show something: browsers cancel silent pushes.
  }
  event.waitUntil(self.registration.showNotification(data.title || 'แผ่นดินไหวใกล้ฉัน', {
    body: data.body || 'มีข้อมูลแผ่นดินไหวใหม่ แตะเพื่อดูรายละเอียด',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: data.tag || 'quake',
    renotify: true,
    requireInteraction: Boolean(data.strong),
    vibrate: data.strong ? [400, 150, 400, 150, 800] : [250, 120, 250],
    data: { url: data.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // The privacy page and the slides cannot show an event; only the app listens for this message.
    const app = pages.find((page) => /^\/(simulation|sim|forecast|iot|accuracy|backtest)?\/?$/.test(new URL(page.url).pathname));
    if (!app) return self.clients.openWindow(url.href);
    app.postMessage({ type: 'open-event', id: url.searchParams.get('event') });
    return app.focus();
  })());
});

const keyBytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// The browser may replace a subscription by itself; tell the server or alerts stop without a sign.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const oldEndpoint = event.oldSubscription?.endpoint;
    if (!oldEndpoint) return; // The page registers again on its next visit.
    let next = event.newSubscription;
    if (!next) {
      const { publicKey } = await (await fetch(`${API}/api/push/config`)).json();
      if (!publicKey) return;
      next = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    }
    await fetch(`${API}/api/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: next, oldEndpoint }),
    });
  })());
});

// ---------- Offline ----------
// Only the page and its versioned files. Earthquake data is never cached here: old data must not look current.

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    if (/\.html$|^\/presentation/.test(url.pathname)) return;
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const fresh = await fetch(request);
        if (fresh.ok) event.waitUntil(cache.put('/', fresh.clone()));
        return fresh;
      } catch (err) {
        const saved = await cache.match('/');
        if (saved) return saved;
        throw err;
      }
    })());
    return;
  }

  // Vite puts a content hash in these names, so a saved copy is never out of date.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const saved = await cache.match(request);
      if (saved) return saved;
      const fresh = await fetch(request);
      // A missing file is answered with the page itself (single-page app), which must not be saved as an asset.
      if (fresh.ok && !fresh.headers.get('content-type')?.includes('text/html')) {
        const copy = fresh.clone();
        event.waitUntil((async () => {
          await cache.put(request, copy);
          const assets = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith('/assets/'));
          await Promise.all(assets.slice(0, Math.max(0, assets.length - MAX_ASSETS)).map((r) => cache.delete(r)));
        })());
      }
      return fresh;
    })());
  }
});
