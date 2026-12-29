'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, Pin, Search, Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { mergeMessages, typingLabel } from '@/lib/hub/rules'
import { useHubLive, useLiveRefresh, hubApi, usePoll, day, type ChannelDetail, type Message, type MessagePage, type Read } from './api'
import { ChatSettings } from './ChatSettings'
import { Composer, type Outgoing } from './Composer'
import { MessageBubble, type BubbleActions } from './MessageBubble'
import { chime, type Appearance } from './usePrefs'

/** A message still on its way (or stuck): the clientId makes retrying safe. */
interface Pending extends Outgoing { clientId: string; failed: string | null }

export function Thread({ channelId, focusId, look, onBack, onChanged, onLeft, onSearch }: {
  channelId: string; focusId: string | null; look: Appearance
  onBack: () => void; onChanged: () => Promise<void>; onLeft: () => void; onSearch: () => void
}) {
  const base = `/api/hub/channels/${channelId}`
  const [detail, setDetail] = useState<ChannelDetail | null>(null)
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [hasOlder, setHasOlder] = useState(false)
  const [pending, setPending] = useState<Pending[]>([])
  const [typing, setTyping] = useState<string[]>([])
  const [reads, setReads] = useState<Read[]>([])
  const [error, setError] = useState<string | null>(null)
  const [settings, setSettings] = useState(false)
  const [pinsOpen, setPinsOpen] = useState(false)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [restore, setRestore] = useState<{ text: string; n: number } | null>(null)
  const [highlight, setHighlight] = useState<string | null>(focusId)
  const [away, setAway] = useState(false)
  const cursor = useRef<string | null>(null)
  const unseen = useRef(true)
  const known = useRef<Set<string> | null>(null)
  const sounds = useRef(false)
  sounds.current = look.prefs.sounds
  const scroller = useRef<HTMLDivElement>(null)
  const atBottom = useRef(!focusId)

  const loadDetail = useCallback(async () => {
    try { setDetail(await hubApi<ChannelDetail>(base)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load this chat.') }
  }, [base])
  // Pins, names and your rights change less often than messages.
  usePoll(loadDetail, 30_000)

  /** Folds server messages in, and notices which of them are news from someone else. */
  const absorb = useCallback((incoming: Message[], live: boolean) => {
    if (known.current === null) known.current = new Set()
    else if (live && incoming.some((m) => !m.mine && !known.current!.has(m.id))) {
      unseen.current = true
      if (sounds.current) chime()
    }
    for (const m of incoming) known.current.add(m.id)
    setMessages((now) => mergeMessages(now ?? [], incoming))
  }, [])

  const sync = useCallback(async () => {
    try {
      let more = true
      while (more) {
        const since = cursor.current
        const page: MessagePage = await hubApi<MessagePage>(`${base}/messages${since ? `?since=${encodeURIComponent(since)}` : ''}`)
        cursor.current = page.cursor
        more = page.more
        if (!since) setHasOlder(page.hasOlder)
        absorb(page.messages, since !== null)
        setTyping(page.typing)
        setReads(page.reads)
        setPending((now) => now.filter((p) => !page.messages.some((m) => m.clientId === p.clientId)))
      }
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this chat.')
    }
  }, [base, absorb])
  // A live ping syncs at once; without live delivery, poll every 3 seconds.
  const live = useHubLive()
  useLiveRefresh(sync, channelId)
  usePoll(sync, live ? 20_000 : 3_000)

  // Mark read once the new messages are on screen and the tab is being looked at.
  useEffect(() => {
    if (!messages || !unseen.current || document.hidden) return
    unseen.current = false
    hubApi(base, 'PATCH', { read: true }).then(onChanged).catch(() => { unseen.current = true })
  }, [messages, base, onChanged])

  useEffect(() => {
    const el = scroller.current
    if (el && atBottom.current) el.scrollTop = el.scrollHeight
  }, [messages, pending, typing.length])

  const loadOlder = useCallback(async (before: string) => {
    const page = await hubApi<MessagePage>(`${base}/messages?before=${encodeURIComponent(before)}`)
    atBottom.current = false
    absorb(page.messages, false)
    setHasOlder(page.hasOlder)
  }, [base, absorb])

  // Opening a search result or a quote: page back until it is on screen.
  const seek = useRef<{ id: string; tries: number } | null>(focusId ? { id: focusId, tries: 0 } : null)
  const jump = useCallback((id: string) => { seek.current = { id, tries: 0 }; atBottom.current = false; setHighlight(id); setMessages((m) => (m ? [...m] : m)) }, [])
  useEffect(() => {
    const target = seek.current
    if (!target || !messages) return
    const el = document.getElementById(`msg-${target.id}`)
    if (el) {
      seek.current = null
      el.scrollIntoView({ block: 'center' })
      setTimeout(() => setHighlight(null), 2500)
    } else if (hasOlder && target.tries < 20 && messages[0]) {
      target.tries++
      void loadOlder(messages[0].createdAt).catch(() => { seek.current = null })
    } else {
      seek.current = null
    }
  }, [messages, hasOlder, loadOlder])

  async function transmit(p: Pending) {
    setPending((now) => [...now.filter((x) => x.clientId !== p.clientId), { ...p, failed: null }])
    try {
      const sent = await hubApi<Message>(`${base}/messages`, 'POST', {
        body: p.body, clientId: p.clientId, replyTo: p.replyTo, mentions: p.mentions, attachmentIds: p.attachmentIds,
      })
      absorb([sent], false)
      setPending((now) => now.filter((x) => x.clientId !== p.clientId))
      void onChanged()
    } catch (e) {
      const failed = e instanceof Error ? e.message : 'Not sent.'
      setPending((now) => now.map((x) => (x.clientId === p.clientId ? { ...x, failed } : x)))
    }
  }

  async function act(run: () => Promise<unknown>): Promise<boolean> {
    try { await run(); await Promise.all([sync(), loadDetail()]); return true }
    catch (e) { setError(e instanceof Error ? e.message : 'That did not work.'); return false }
  }

  const patch = (m: Message, body: unknown) => hubApi(`/api/hub/messages/${m.id}`, 'PATCH', body)
  const actions: BubbleActions = {
    react: (m, emoji) => void act(() => patch(m, { emoji, on: !m.reactions.some((r) => r.emoji === emoji && r.mine) })),
    reply: (m) => { setEditing(null); setReplyTo(m) },
    edit: (m) => { setReplyTo(null); setEditing(m) },
    pin: (m) => void act(() => patch(m, { pinned: !m.pinned })),
    remove: (m) => void act(() => hubApi(`/api/hub/messages/${m.id}`, 'DELETE')),
    jump,
  }

  const names = [...(detail?.mentionable ?? []).map((p) => p.name), ...(detail?.members ?? []).filter((m) => m.me).map((m) => m.name)]
  const lastMine = [...(messages ?? [])].reverse().find((m) => m.mine && !m.deleted)
  function receiptFor(m: Message): string | null {
    if (m.id !== lastMine?.id || !detail || detail.kind === 'announcement') return null
    const seen = reads.filter((r) => Date.parse(r.readAt) >= Date.parse(m.createdAt))
    if (seen.length === 0) return 'Sent'
    return detail.kind === 'direct' ? 'Seen' : `Seen by ${seen.length}`
  }

  const iconButton = 'w-11 h-11 flex items-center justify-center rounded-lg hover:bg-[var(--surface-hover)]'
  const pins = detail?.pinned ?? []

  return (
    <>
      <header className="flex items-center gap-1 px-2 py-2 border-b shrink-0" style={{ borderColor: 'var(--border)', background: 'var(--navy-800)' }}>
        <button type="button" onClick={onBack} aria-label="Back to chats" className={`md:hidden ${iconButton}`} style={{ color: 'var(--text-secondary)' }}><ArrowLeft className="w-5 h-5" /></button>
        <div className="min-w-0 flex-1 md:pl-2">
          <h2 className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{detail?.title ?? 'Chat'}</h2>
          <p className="text-xs truncate" aria-live="polite" style={{ color: typing.length ? 'var(--chip-green-fg)' : 'var(--text-muted)' }}>
            {typingLabel(typing) || (detail?.kind === 'direct' ? 'Only the two of you can read this'
              : detail?.kind === 'team' ? `${detail.members.length} people`
              : detail ? 'Everyone in the business' : '')}
          </p>
        </div>
        <button type="button" onClick={onSearch} aria-label="Search this chat" className={iconButton} style={{ color: 'var(--text-secondary)' }}><Search className="w-5 h-5" /></button>
        {detail && <button type="button" onClick={() => setSettings(true)} aria-label="Chat settings" className={iconButton} style={{ color: 'var(--text-secondary)' }}><Settings2 className="w-5 h-5" /></button>}
      </header>

      {pins.length > 0 && (
        <div className="border-b shrink-0" style={{ borderColor: 'var(--border)', background: 'var(--surface-1)' }}>
          <button type="button" onClick={() => setPinsOpen((v) => !v)} aria-expanded={pinsOpen} className="w-full flex items-center gap-2 px-4 min-h-11 text-left text-xs" style={{ color: 'var(--text-primary)' }}>
            <Pin className="w-3.5 h-3.5 shrink-0" aria-hidden />
            <span className="truncate flex-1">{pins[0].body || pins[0].attachments[0]?.name}</span>
            <span style={{ color: 'var(--text-muted)' }}>{pins.length} pinned</span>
          </button>
          {pinsOpen && (
            <ul className="max-h-40 overflow-y-auto">
              {pins.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => { setPinsOpen(false); jump(p.id) }} className="w-full text-left px-4 min-h-11 text-xs truncate hover:bg-[var(--surface-hover)]" style={{ color: 'var(--text-secondary)' }}>
                    <strong>{p.sender}:</strong> {p.body || p.attachments[0]?.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {error && <p role="alert" className="px-4 py-2 text-sm" style={{ background: 'var(--chip-red-bg)', color: 'var(--chip-red-fg)' }}>{error}</p>}

      <div className="flex-1 min-h-0 relative">
        <div ref={scroller} role="log" aria-label="Messages" className="absolute inset-0 overflow-y-auto px-3 py-3 space-y-2"
          style={{ backgroundImage: look.wallpaper.css, backgroundSize: look.wallpaper.size }}
          onScroll={(e) => { const el = e.currentTarget; const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80; atBottom.current = near; setAway(!near) }}>
          {messages === null && !error && <p className="text-sm text-center py-8" style={{ color: 'var(--text-muted)' }}>Loading messages…</p>}
          {hasOlder && <div className="text-center"><Button size="sm" variant="secondary" onClick={() => messages?.[0] && void loadOlder(messages[0].createdAt).catch((e: Error) => setError(e.message))}>Show earlier messages</Button></div>}
          {messages?.length === 0 && pending.length === 0 && (
            <p className="text-sm text-center py-8" style={{ color: 'var(--text-muted)' }}>{detail?.canPost === false ? 'No announcements yet.' : 'No messages yet. Say hello 👋'}</p>
          )}
          {messages?.map((m, i) => (
            <div key={m.id}>
              {(i === 0 || day(messages[i - 1].createdAt) !== day(m.createdAt)) && (
                <p className="text-[11px] w-fit mx-auto my-3 rounded-full px-3 py-0.5" style={{ color: 'var(--text-secondary)', background: 'var(--navy-800)' }}>{day(m.createdAt)}</p>
              )}
              <MessageBubble message={m} showSender={detail?.kind !== 'direct'} names={names} accent={look.accent} fontSize={look.fontSize}
                canPost={detail?.canPost ?? false} canPin={detail?.canPin ?? false} highlight={highlight === m.id} receipt={receiptFor(m)} actions={actions} />
            </div>
          ))}
          {pending.map((p) => (
            <div key={p.clientId} className="flex flex-col items-end">
              <p className="max-w-[88%] md:max-w-[70%] rounded-2xl px-3 py-2 whitespace-pre-wrap break-words text-white opacity-60" style={{ background: look.accent, fontSize: look.fontSize }}>
                {p.body}{p.attachmentIds.length ? `${p.body ? '\n' : ''}📎 ${p.attachmentIds.length} file${p.attachmentIds.length > 1 ? 's' : ''}` : ''}
              </p>
              {p.failed ? (
                <div className="flex items-center gap-2 mt-1 flex-wrap justify-end">
                  <span role="alert" className="text-xs" style={{ color: 'var(--chip-red-fg)' }}>{p.failed}</span>
                  <Button size="sm" variant="secondary" onClick={() => void transmit(p)}>Retry</Button>
                  <Button size="sm" variant="ghost" onClick={() => { if (p.body) setRestore({ text: p.body, n: Date.now() }); setPending((now) => now.filter((x) => x.clientId !== p.clientId)) }}>{p.body ? 'Edit' : 'Discard'}</Button>
                </div>
              ) : <span className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Sending…</span>}
            </div>
          ))}
        </div>
        {away && (
          <button type="button" aria-label="Jump to latest" onClick={() => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight }}
            className="absolute bottom-3 right-3 w-11 h-11 rounded-full flex items-center justify-center text-white shadow-lg" style={{ background: look.accent }}>
            <ArrowDown className="w-5 h-5" />
          </button>
        )}
      </div>

      {detail?.canPost && (
        <Composer channelId={channelId} accent={look.accent} mentionable={detail.mentionable}
          placeholder={detail.kind === 'announcement' ? 'Write an announcement…' : 'Write a message…'}
          replyTo={replyTo} editing={editing} restore={restore} onCancelReply={() => setReplyTo(null)} onCancelEdit={() => setEditing(null)}
          onSend={(m) => { atBottom.current = true; void transmit({ ...m, clientId: crypto.randomUUID(), failed: null }) }}
          onSaveEdit={(id, body) => act(() => hubApi(`/api/hub/messages/${id}`, 'PATCH', { body }))} />
      )}
      {detail && !detail.canPost && (
        <p className="p-3 text-xs text-center border-t" style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}>Only people who publish announcements can post here. You can react.</p>
      )}

      {settings && detail && (
        <ChatSettings detail={detail} onClose={() => setSettings(false)} onLeft={onLeft}
          onChanged={async () => { await loadDetail(); await onChanged() }} />
      )}
    </>
  )
}
