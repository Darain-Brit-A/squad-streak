// Keeps the app shell available offline. Data always comes from the server.
const CACHE = 'squad-v1'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return

  const save = (response) => {
    if (response.ok) {
      const copy = response.clone()
      caches.open(CACHE).then((c) => c.put(request, copy))
    }
    return response
  }
  // Built files have hashed names and never change; everything else is fetched fresh when online.
  if (url.pathname.includes('/assets/')) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then(save)))
  } else {
    event.respondWith(fetch(request).then(save).catch(() => caches.match(request)))
  }
})
