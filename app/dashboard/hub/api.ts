import { useEffect, useRef, useState } from 'react'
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

// ─── Live delivery (lib/hub/liveObject) ────────────────────────────────────
// One socket per page, shared by every chat screen. A ping only says "chat X
// changed"; screens then sync through the normal API. If live is off or the
// socket drops, screens fall back to polling.
export const LIVE_EVENT = 'hub:changed'
type LiveListener = (connected: boolean) => void
const live = { ws: null as WebSocket | null, users: 0, connected: false, retry: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined, listeners: new Set<LiveListener>(), stopped: true }

function setConnected(v: boolean) {
  live.connected = v
  for (const l of live.listeners) l(v)
}

async function openLive() {
  if (live.stopped || live.ws || typeof WebSocket === 'undefined') return
  try {
    const { url } = await hubApi<{ url: string | null }>('/api/hub/live')
    if (!url || live.stopped) return            // live delivery is off: polling only
    const ws = new WebSocket(url)
    live.ws = ws
    let ping: ReturnType<typeof setInterval> | undefined
    ws.onopen = () => { live.retry = 0; setConnected(true); ping = setInterval(() => { try { ws.send('ping') } catch { /* closing */ } }, 30_000) }
    ws.onmessage = (e) => {
      if (e.data === 'pong') return
      try {
        const m = JSON.parse(String(e.data)) as { t?: string; c?: string }
        if (m.t === 'changed') window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: { channelId: m.c ?? '' } }))
      } catch { /* not ours */ }
    }
    ws.onclose = () => {
      clearInterval(ping); live.ws = null; setConnected(false)
      if (live.stopped) return
      // Back off 2s, 4s ... 60s; a fresh ticket each time.
      live.retry = Math.min(live.retry + 1, 5)
      live.timer = setTimeout(() => { void openLive() }, Math.min(60_000, 1000 * 2 ** live.retry))
    }
  } catch {
    live.retry = Math.min(live.retry + 1, 5)
    if (!live.stopped) live.timer = setTimeout(() => { void openLive() }, Math.min(60_000, 1000 * 2 ** live.retry))
  }
}

/** Keeps the live socket open while mounted; returns whether it is connected now. */
export function useHubLive(): boolean {
  const [connected, setC] = useState(live.connected)
  useEffect(() => {
    live.users++
    live.listeners.add(setC)
    if (live.stopped) { live.stopped = false; void openLive() }
    return () => {
      live.listeners.delete(setC)
      live.users--
      if (live.users === 0) {
        live.stopped = true
        clearTimeout(live.timer)
        try { live.ws?.close() } catch { /* already closed */ }
        live.ws = null
      }
    }
  }, [])
  return connected
}

/** Run `fn` when the live socket says this chat (or, with no id, any chat) changed. */
export function useLiveRefresh(fn: () => void | Promise<void>, channelId?: string) {
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => {
    const on = (e: Event) => {
      const c = (e as CustomEvent<{ channelId: string }>).detail?.channelId
      if (!channelId || !c || c === channelId) void latest.current()
    }
    window.addEventListener(LIVE_EVENT, on)
    return () => window.removeEventListener(LIVE_EVENT, on)
  }, [channelId])
}
