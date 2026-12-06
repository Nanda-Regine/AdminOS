/* AdminOS service worker — hand-written, replaces the stale generated workbox file
 * whose precache list pointed at build files that no longer exist (it could not install).
 *
 * Design:
 *  - Static build assets and icons: cache-first (content-hashed, safe).
 *  - Dashboard page loads: network-first; if the network fails, serve the last saved copy
 *    (max 24h old) so owners can still read today's numbers during load-shedding.
 *  - NEVER caches /api/ or anything off-origin. Writes always need the network.
 *  - Saved pages are wiped on sign-out (message 'clear-pages') so a shared phone never
 *    shows the previous person's data.
 */
const VERSION = 'v2'
const STATIC = `adminos-static-${VERSION}`
const PAGES = `adminos-pages-${VERSION}`
const MAX_PAGES = 20
const MAX_AGE_MS = 24 * 60 * 60 * 1000

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [STATIC, PAGES]
    for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k)
    await self.clients.claim()
  })())
})

self.addEventListener('message', (event) => {
  if (event.data === 'clear-pages') event.waitUntil(caches.delete(PAGES))
})

const OFFLINE_HTML = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><body style="font-family:system-ui;background:#0A0F2C;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px"><div><h1 style="font-size:20px">You are offline</h1><p style="opacity:.7">This page has not been saved on this phone yet. Reconnect and open it once, and it will be available next time.</p></div></body>'

async function trimPages(cache) {
  const keys = await cache.keys()
  for (let i = 0; i < keys.length - MAX_PAGES; i++) await cache.delete(keys[i])
}

async function networkFirstPage(request) {
  const cache = await caches.open(PAGES)
  try {
    const res = await Promise.race([
      fetch(request),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000)),
    ])
    if (res.ok && !res.redirected) {
      const body = await res.clone().blob()
      const headers = new Headers(res.headers)
      headers.set('x-sw-cached-at', String(Date.now()))
      await cache.put(request, new Response(body, { status: res.status, statusText: res.statusText, headers }))
      await trimPages(cache)
    }
    return res
  } catch (err) {
    const saved = await cache.match(request)
    const at = saved ? Number(saved.headers.get('x-sw-cached-at')) : 0
    if (saved && at && Date.now() - at < MAX_AGE_MS) return saved
    if (saved) await cache.delete(request)
    return new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC)
  const hit = await cache.match(request)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok) cache.put(request, res.clone())
  return res
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return

  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(cacheFirst(request))
    return
  }
  if (request.mode === 'navigate' && url.pathname.startsWith('/dashboard')) {
    event.respondWith(networkFirstPage(request))
  }
})
