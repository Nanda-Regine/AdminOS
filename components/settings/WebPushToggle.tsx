'use client'

import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'

type State = 'loading' | 'unsupported' | 'not-set-up' | 'blocked' | 'off' | 'on'

const toKey = (b64u: string) => {
  const pad = '='.repeat((4 - (b64u.length % 4)) % 4)
  const raw = atob((b64u + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

/** Turn browser notifications on or off for this device. Our own push; no third-party SDK. */
export function WebPushToggle() {
  const [state, setState] = useState<State>('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return setState('unsupported')
      if (Notification.permission === 'denied') return setState('blocked')
      const reg = await navigator.serviceWorker.getRegistration('/push-scope/')
      const sub = await reg?.pushManager.getSubscription()
      setState(sub ? 'on' : 'off')
    })().catch(() => setState('unsupported'))
  }, [])

  async function turnOn() {
    setBusy(true); setError(null)
    try {
      const { publicKey } = await fetch('/api/push/web/key').then((r) => r.json())
      if (!publicKey) { setState('not-set-up'); return }
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') { setState(permission === 'denied' ? 'blocked' : 'off'); return }
      const reg = await navigator.serviceWorker.register('/push-sw.js', { scope: '/push-scope/' })
      await navigator.serviceWorker.ready
      const sub = (await reg.pushManager.getSubscription())
        ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) })
      const res = await fetch('/api/push/web/subscribe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: sub.endpoint, subscribed: true }),
      })
      if (!res.ok) throw new Error('save failed')
      setState('on')
    } catch {
      setError('We could not turn notifications on. Please try again.')
    } finally { setBusy(false) }
  }

  async function turnOff() {
    setBusy(true); setError(null)
    try {
      const reg = await navigator.serviceWorker.getRegistration('/push-scope/')
      const sub = await reg?.pushManager.getSubscription()
      if (sub) {
        await fetch('/api/push/web/subscribe', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint, subscribed: false }),
        })
        await sub.unsubscribe()
      }
      setState('off')
    } catch {
      setError('We could not turn notifications off. Please try again.')
    } finally { setBusy(false) }
  }

  if (state === 'loading') return null
  const note: Record<Exclude<State, 'loading' | 'off' | 'on'>, string> = {
    unsupported: 'This browser cannot show notifications. On an iPhone, add AdminOS to your Home Screen first.',
    'not-set-up': 'Browser notifications are not switched on for AdminOS yet.',
    blocked: 'Notifications are blocked for this site. Allow them in your browser settings, then come back.',
  }
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border p-4" style={{ borderColor: 'var(--border)' }}>
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-medium">
          {state === 'on' ? <Bell className="h-4 w-4" aria-hidden /> : <BellOff className="h-4 w-4" aria-hidden />}
          Notifications on this device
        </p>
        <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
          {state === 'on' ? 'On. You will be told when something needs you.' : state === 'off' ? 'Get a notification when something needs you, even when AdminOS is closed.' : note[state]}
        </p>
        {error && <p role="alert" className="mt-1 text-xs text-red-500">{error}</p>}
      </div>
      {(state === 'on' || state === 'off') && (
        <button
          type="button" onClick={state === 'on' ? turnOff : turnOn} disabled={busy}
          className="min-h-[44px] shrink-0 rounded-lg px-4 text-sm font-medium disabled:opacity-60"
          style={{ background: state === 'on' ? 'transparent' : 'var(--accent, #D6362B)', color: state === 'on' ? 'inherit' : '#fff', border: '1px solid var(--border)' }}
        >
          {busy ? 'Please wait…' : state === 'on' ? 'Turn off' : 'Turn on'}
        </button>
      )}
    </div>
  )
}
