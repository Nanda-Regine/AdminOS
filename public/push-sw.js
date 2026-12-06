// AdminOS browser notifications. Registered on its own scope (/push-scope/) so it
// never competes with the caching worker. The push itself is empty: we ask our
// own server what to show, so notification text never crosses a push service.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let items = []
    try {
      const res = await fetch('/api/push/web/pending', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' }, body: '{}',
      })
      if (res.ok) items = (await res.json()).items || []
    } catch (e) { /* offline or signed out: fall through to the generic notice */ }
    if (!items.length) items = [{ title: 'AdminOS', body: 'You have something new.', url: '/dashboard' }]
    await Promise.all(items.slice(0, 3).map((i) => self.registration.showNotification(i.title, {
      body: i.body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: i.url }, tag: i.url,
    })))
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/dashboard'
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) {
      if ('focus' in c) { try { await c.navigate(url) } catch (e) { /* cross-scope: just focus */ } return c.focus() }
    }
    return self.clients.openWindow(url)
  })())
})
