'use client'

import { useEffect, useState } from 'react'
import { UNREAD_EVENT, usePoll } from '@/app/dashboard/hub/api'

/** Unread chat messages for the sidebar. Silent on failure: a badge is not worth an error. */
export function useHubUnread(): number {
  const [count, setCount] = useState(0)
  usePoll(async () => {
    const res = await fetch('/api/hub/channels')
    if (res.ok) setCount((await res.json()).unreadTotal ?? 0)
  }, 60_000)
  useEffect(() => {
    const on = (e: Event) => setCount((e as CustomEvent<number>).detail)
    window.addEventListener(UNREAD_EVENT, on)
    return () => window.removeEventListener(UNREAD_EVENT, on)
  }, [])
  return count
}
