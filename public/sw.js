// 好球帶 Service Worker：一律「網路優先、斷網才用快取」，改版後重開 App 就是最新版
const VERSION = 'v3'
const SHELL = `shell-${VERSION}`
const DATA = `data-${VERSION}`

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['./', './manifest.webmanifest', './icons/icon-192.png'])).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL, DATA].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== location.origin) return
  const isData = url.pathname.includes('/data/')
  if (isData) {
    e.respondWith(
      fetch(req, { cache: 'no-cache' }).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(DATA).then((c) => c.put(req, copy)) } return res })
        .catch(() => caches.match(req)),
    )
    return
  }
  e.respondWith(
    fetch(req, { cache: 'no-cache' }).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)) } return res })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./'))),
  )
})
