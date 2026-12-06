'use client'

import { useEffect, useState } from 'react'
import { Download, X } from 'lucide-react'

const DISMISS_KEY = 'adminos:install-dismissed'
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000
const PLAY_URL = process.env.NEXT_PUBLIC_PLAY_STORE_URL

type InstallEvent = Event & { prompt: () => Promise<void> }

/**
 * Phones only, once. Prefers the store app when its link is configured; until then offers
 * the browser's own "install" prompt (Android Chrome). Renders nothing where neither exists
 * (iOS Safari, desktop, already installed), so it never points at a dead link.
 */
export function InstallBanner() {
  const [evt, setEvt] = useState<InstallEvent | null>(null)
  const [hidden, setHidden] = useState(true)

  useEffect(() => {
    try {
      const t = Number(localStorage.getItem(DISMISS_KEY))
      if (t && Date.now() - t < SNOOZE_MS) return
    } catch { /* private mode */ }
    if (window.matchMedia('(display-mode: standalone)').matches) return
    setHidden(false)
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as InstallEvent) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())) } catch { /* ignore */ }
    setHidden(true)
  }

  if (hidden || (!PLAY_URL && !evt)) return null

  const action = PLAY_URL
    ? <a href={PLAY_URL} className="font-semibold underline" style={{ color: 'var(--indigo-light)' }}>Get the app</a>
    : <button type="button" className="font-semibold underline" style={{ color: 'var(--indigo-light)' }}
        onClick={async () => { await evt?.prompt(); dismiss() }}>Install</button>

  return (
    <div className="md:hidden flex items-center gap-3 px-4 py-2 text-sm border-b" role="region" aria-label="Install the app"
      style={{ background: 'var(--surface-1)', borderColor: 'var(--border)', color: 'var(--text-secondary)' }}>
      <Download className="w-4 h-4 shrink-0" aria-hidden />
      <span className="flex-1 min-w-0">Faster on your phone: clock in, approve and chat in the app. {action}</span>
      <button type="button" onClick={dismiss} aria-label="Dismiss" className="min-w-11 min-h-11 -mr-2 flex items-center justify-center" style={{ color: 'var(--text-muted)' }}>
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}
