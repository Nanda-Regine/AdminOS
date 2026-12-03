import { useEffect, useRef } from 'react'
import type { ChannelKind, MemberRole, ReactionSummary } from '@/lib/hub/rules'

export interface ChannelSummary {
  id: string; kind: ChannelKind; title: string; muted: boolean; unread: number; lastAt: string; preview: string | null
}
export interface ChannelList { channels: ChannelSummary[]; unreadTotal: number }
export interface ChannelDetail {
  id: string; kind: ChannelKind; title: string; muted: boolean
  canPost: boolean; canAddMembers: boolean; canRemoveOthers: boolean; canLeave: boolean; canRename: boolean
  members: { userId: string; name: string; role: MemberRole; me: boolean }[]
  pinned: Message[]; canPin: boolean; mentionable: { userId: string; name: string }[]
}
export interface Message {
  id: string; clientId: string; mine: boolean; sender: string; body: string; deleted: boolean
  createdAt: string; reactions: ReactionSummary[]; canDelete: boolean; canEdit: boolean
  edited: boolean; pinned: boolean; mentionsMe: boolean
  replyTo: { id: string; sender: string; body: string } | null
  attachments: Attachment[]
}
export interface Attachment { id: string; name: string; mime: string; kind: 'image' | 'audio' | 'file'; size: number; duration: number | null }
export interface Read { name: string; readAt: string }
export interface MessagePage { messages: Message[]; cursor: string; more: boolean; hasOlder: boolean; typing: string[]; reads: Read[] }
export interface SearchHit { id: string; channelId: string; chat: string; sender: string; body: string; createdAt: string }
export const fileUrl = (attachmentId: string) => `/api/hub/attachments/${attachmentId}`
export interface Person { userId: string; name: string; jobTitle: string | null }

export async function hubApi<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  const form = body instanceof FormData
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined || form ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    })
  } catch {
    throw new Error('You appear to be offline. Check your connection and try again.')
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const field = json.fields ? (Object.values(json.fields)[0] as string) : undefined
    throw new Error(field ?? json.error ?? 'Something went wrong. Please try again.')
  }
  return json as T
}

/**
 * Run `fn` now and then every `ms`, one call at a time, pausing while the tab
 * is hidden — a chat left open must not burn prepaid data in the background.
 */
export function usePoll(fn: () => Promise<void>, ms: number) {
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let running = false
    async function tick() {
      clearTimeout(timer)
      if (running || stopped) return
      running = true
      try { if (!document.hidden) await latest.current() } catch { /* fn reports its own errors */ }
      running = false
      if (!stopped) timer = setTimeout(tick, ms)
    }
    const wake = () => { if (!document.hidden) void tick() }
    document.addEventListener('visibilitychange', wake)
    void tick()
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake) }
  }, [ms])
}

const ZONE = 'Africa/Johannesburg'
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-ZA', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' })
export const day = (iso: string) => new Date(iso).toLocaleDateString('en-ZA', { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'short' })

/** Tell the sidebar badge without waiting for its next poll. */
export const UNREAD_EVENT = 'adminos:hub-unread'
