'use client'

import { useEffect, useState } from 'react'
import { WifiOff } from 'lucide-react'

/**
 * Shows an "offline" pill when the browser loses connectivity — important in the
 * SA load-shedding context. Pure client (navigator.onLine + online/offline
 * events); no service-worker interaction, so zero caching risk. Cached pages
 * still render offline via the PWA; this just tells the owner what's happening.
 */
export function OfflineIndicator() {
  const [offline, setOffline] = useState(false)
  const [synced, setSynced] = useState<string | null>(null)

  useEffect(() => {
    const update = () => {
      setOffline(!navigator.onLine)
      // Remember when we last had a connection, so an offline screen can say how fresh it is.
      try {
        if (navigator.onLine) localStorage.setItem('adminos:lastSync', String(Date.now()))
        const t = Number(localStorage.getItem('adminos:lastSync'))
        setSynced(t ? new Date(t).toLocaleTimeString('en-ZA', { timeZone: 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit' }) : null)
      } catch { /* private mode */ }
    }
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  if (!offline) return null

  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium"
      style={{ background: 'rgba(245,158,11,0.15)', color: '#FBBF24', border: '1px solid rgba(245,158,11,0.3)' }}
      title={`You're offline. Saved pages still open (last synced ${synced ?? 'earlier'}); changes need a connection.`}
    >
      <WifiOff className="w-3.5 h-3.5" />
      <span className="hidden sm:inline">Offline{synced ? ` · synced ${synced}` : ''}</span>
    </span>
  )
}
