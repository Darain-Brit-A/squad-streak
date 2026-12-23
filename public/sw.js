// Keeps the app shell available offline. Data always comes from the server.
const CACHE = 'squad-v5'
const PHOTOS = 'squad-photos' // filled by src/lib/photos.ts

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== PHOTOS).map((k) => caches.delete(k))))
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

self.addEventListener('push', (event) => {
  const data = event.data?.json() ?? {}
  event.waitUntil(self.registration.showNotification(data.title || 'Squad Streak', {
    body: data.body, tag: data.tag, icon: './icon-192.png', badge: './icon-192.png', data: { url: data.url },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(`./${event.notification.data?.url ?? ''}`, self.registration.scope).href
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
    const app = open.find((c) => c.url.startsWith(self.registration.scope))
    return app ? app.focus().then((c) => c.navigate(target)) : self.clients.openWindow(target)
  }))
})
