'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { CONSENT_STORAGE_KEY } from '@/components/CookieConsent'

/**
 * Our own page-view counter (replaces PostHog). It writes to our database, so
 * nothing leaves AdminOS. It still waits for "Accept all" on the cookie banner,
 * and it sends only the page path: no ids, no query strings, no personal data.
 * The server attaches the signed-in user and business itself.
 */
export function OwnAnalytics() {
  const pathname = usePathname()
  useEffect(() => {
    try {
      if (localStorage.getItem(CONSENT_STORAGE_KEY) !== 'accepted') return
      void fetch('/api/observe/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ name: 'pageview', path: pathname }),
      }).catch(() => {})
    } catch { /* private mode */ }
  }, [pathname])
  return null
}
