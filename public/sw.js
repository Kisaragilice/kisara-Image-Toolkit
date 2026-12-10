/* global self, caches, fetch, URL */

const CACHE_NAME = 'kisara-shell-v5'
const CORE_ASSETS = ['./', './index.html', './logo.svg', './favicon.svg', './manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.location.origin)) return

  // API responses contain temporary job data and must never be cached.
  const url = new URL(event.request.url)
  if (url.pathname.startsWith('/api/')) return

  if (event.request.mode === 'navigate' || event.request.destination === 'document') {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' }).then((response) => {
        if (response.ok && response.type === 'basic') {
          return caches.open(CACHE_NAME).then((cache) => {
            void cache.put('./index.html', response.clone())
            return response
          })
        }
        return response
      }).catch(() => caches.match(event.request).then((cached) => cached ?? caches.match('./index.html'))),
    )
    return
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached
      return fetch(event.request).then((response) => {
        if (!response || response.status !== 200 || response.type !== 'basic') return response
        const copy = response.clone()
        void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy))
        return response
      }).catch(() => caches.match('./index.html'))
    }),
  )
})
