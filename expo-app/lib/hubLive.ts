import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { api } from '@/lib/api'

// Live chat delivery for the phone app (server: lib/hub/liveObject). One socket
// shared by every chat screen while the app is in the foreground. A ping only
// says "chat X changed"; screens then sync through the normal API. If live is
// off or the socket drops, screens keep polling (slower when connected).
type Conn = (connected: boolean) => void
type Changed = (channelId: string) => void
const live = {
  ws: null as WebSocket | null, users: 0, connected: false, retry: 0, stopped: true,
  timer: undefined as ReturnType<typeof setTimeout> | undefined,
  conn: new Set<Conn>(), changed: new Set<Changed>(),
}

function setConnected(v: boolean) { live.connected = v; for (const l of live.conn) l(v) }

function close() {
  clearTimeout(live.timer)
  try { live.ws?.close() } catch { /* already closed */ }
  live.ws = null
}

async function open() {
  if (live.stopped || live.ws) return
  try {
    const { url } = await api.get<{ url: string | null }>('/api/hub/live')
    if (!url || live.stopped) return
    const ws = new WebSocket(url)
    live.ws = ws
    let ping: ReturnType<typeof setInterval> | undefined
    ws.onopen = () => { live.retry = 0; setConnected(true); ping = setInterval(() => { try { ws.send('ping') } catch { /* closing */ } }, 30_000) }
    ws.onmessage = (e) => {
      if (e.data === 'pong') return
      try {
        const m = JSON.parse(String(e.data)) as { t?: string; c?: string }
        if (m.t === 'changed') for (const fn of live.changed) fn(m.c ?? '')
      } catch { /* not ours */ }
    }
    ws.onclose = () => {
      clearInterval(ping); if (live.ws === ws) live.ws = null; setConnected(false)
      if (live.stopped) return
      live.retry = Math.min(live.retry + 1, 5)
      live.timer = setTimeout(() => { void open() }, Math.min(60_000, 1000 * 2 ** live.retry))
    }
  } catch {
    live.retry = Math.min(live.retry + 1, 5)
    if (!live.stopped) live.timer = setTimeout(() => { void open() }, Math.min(60_000, 1000 * 2 ** live.retry))
  }
}

// Background: drop the socket (push notifications cover it). Foreground: reopen.
AppState.addEventListener('change', (s) => {
  if (live.users === 0) return
  if (s === 'active') { live.stopped = false; void open() }
  else { live.stopped = true; close(); setConnected(false) }
})

/** Keeps the live socket open while mounted; returns whether it is connected. */
export function useHubLive(): boolean {
  const [connected, setC] = useState(live.connected)
  useEffect(() => {
    live.users++
    live.conn.add(setC)
    if (live.stopped) { live.stopped = false; void open() }
    return () => {
      live.conn.delete(setC)
      live.users--
      if (live.users === 0) { live.stopped = true; close(); setConnected(false) }
    }
  }, [])
  return connected
}

/** Run `fn` when the socket says this chat (or, with no id, any chat) changed. */
export function useLiveRefresh(fn: () => void | Promise<void>, channelId?: string) {
  const latest = useRef(fn)
  latest.current = fn
  useEffect(() => {
    const on: Changed = (c) => { if (!channelId || !c || c === channelId) void latest.current() }
    live.changed.add(on)
    return () => { live.changed.delete(on) }
  }, [channelId])
}
