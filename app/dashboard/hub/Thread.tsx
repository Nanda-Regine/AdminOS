'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Send, Settings2, SmilePlus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MAX_BODY, REACTIONS, mergeMessages } from '@/lib/hub/rules'
import { hubApi, usePoll, clock, day, type ChannelDetail, type Message, type MessagePage } from './api'
import { ChatSettings } from './ChatSettings'

/** A message still on its way (or stuck): the clientId makes retrying safe. */
interface Pending { clientId: string; body: string; failed: string | null }

export function Thread({ channelId, onBack, onChanged, onLeft }: {
  channelId: string; onBack: () => void; onChanged: () => Promise<void>; onLeft: () => void
}) {
  const base = `/api/hub/channels/${channelId}`
  const [detail, setDetail] = useState<ChannelDetail | null>(null)
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [hasOlder, setHasOlder] = useState(false)
  const [pending, setPending] = useState<Pending[]>([])
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [settings, setSettings] = useState(false)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const cursor = useRef<string | null>(null)
  const unseen = useRef(true)
  const scroller = useRef<HTMLDivElement>(null)
  const atBottom = useRef(true)

  const loadDetail = useCallback(async () => {
    setDetail(await hubApi<ChannelDetail>(base))
  }, [base])

  const sync = useCallback(async () => {
    try {
      if (!detail) await loadDetail()
      let more = true
      while (more) {
        const since = cursor.current
        const page: MessagePage = await hubApi<MessagePage>(`${base}/messages${since ? `?since=${encodeURIComponent(since)}` : ''}`)
        cursor.current = page.cursor
        more = page.more
        if (!since) setHasOlder(page.hasOlder)
        setMessages((now) => {
          // The poll overlaps by a few seconds, so only a message not yet on screen counts as news.
          if (page.messages.some((m) => !m.mine && !now?.some((x) => x.id === m.id))) unseen.current = true
          return mergeMessages(now ?? [], page.messages)
        })
        setPending((now) => now.filter((p) => !page.messages.some((m) => m.clientId === p.clientId)))
      }
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this chat.')
    }
  }, [base, detail, loadDetail])
  usePoll(sync, 4_000)

  // Mark read once the new messages are on screen and the tab is being looked at.
  useEffect(() => {
    if (!messages || !unseen.current || document.hidden) return
    unseen.current = false
    hubApi(base, 'PATCH', { read: true }).then(onChanged).catch(() => { unseen.current = true })
  }, [messages, base, onChanged])

  useEffect(() => {
    const el = scroller.current
    if (el && atBottom.current) el.scrollTop = el.scrollHeight
  }, [messages, pending])

  async function transmit(p: Pending) {
    setPending((now) => [...now.filter((x) => x.clientId !== p.clientId), { ...p, failed: null }])
    try {
      const sent = await hubApi<Message>(`${base}/messages`, 'POST', { body: p.body, clientId: p.clientId })
      setMessages((now) => mergeMessages(now ?? [], [sent]))
      setPending((now) => now.filter((x) => x.clientId !== p.clientId))
      void onChanged()
    } catch (e) {
      const failed = e instanceof Error ? e.message : 'Not sent.'
      setPending((now) => now.map((x) => (x.clientId === p.clientId ? { ...x, failed } : x)))
    }
  }

  function submit() {
    const body = draft.trim()
    if (!body) return
    setDraft('')
    atBottom.current = true
    void transmit({ clientId: crypto.randomUUID(), body, failed: null })
  }

  async function loadOlder() {
    const first = messages?.[0]
    if (!first) return
    try {
      const page = await hubApi<MessagePage>(`${base}/messages?before=${encodeURIComponent(first.createdAt)}`)
      atBottom.current = false
      setMessages((now) => mergeMessages(now ?? [], page.messages))
      setHasOlder(page.hasOlder)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load earlier messages.')
    }
  }

  async function act(run: () => Promise<unknown>) {
    setMenuFor(null)
    setConfirming(null)
    try { await run(); await sync() } catch (e) { setError(e instanceof Error ? e.message : 'That did not work.') }
  }

  return (
    <>
      <header className="flex items-center gap-2 px-2 py-2 border-b shrink-0" style={{ borderColor: 'var(--border)' }}>
        <button type="button" onClick={onBack} aria-label="Back to chats" className="md:hidden w-11 h-11 flex items-center justify-center rounded-lg" style={{ color: 'var(--text-secondary)' }}>
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1 md:pl-2">
          <h2 className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{detail?.title ?? 'Chat'}</h2>
          <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
            {detail?.kind === 'direct' && 'Only the two of you can read this'}
            {detail?.kind === 'team' && `${detail.members.length} people`}
            {detail?.kind === 'announcement' && 'Everyone in the business'}
          </p>
        </div>
        {detail && (
          <button type="button" onClick={() => setSettings(true)} aria-label="Chat settings" className="w-11 h-11 flex items-center justify-center rounded-lg hover:bg-[var(--surface-hover)]" style={{ color: 'var(--text-secondary)' }}>
            <Settings2 className="w-5 h-5" />
          </button>
        )}
      </header>

      {error && <p role="alert" className="px-4 py-2 text-sm" style={{ background: 'var(--chip-red-bg)', color: 'var(--chip-red-fg)' }}>{error}</p>}

      <div ref={scroller} role="log" aria-label="Messages" className="flex-1 overflow-y-auto px-3 py-3 space-y-2 min-h-0"
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80 }}>
        {messages === null && !error && <p className="text-sm text-center py-8" style={{ color: 'var(--text-muted)' }}>Loading messages…</p>}
        {hasOlder && <div className="text-center"><Button size="sm" variant="ghost" onClick={() => void loadOlder()}>Show earlier messages</Button></div>}
        {messages?.length === 0 && pending.length === 0 && (
          <p className="text-sm text-center py-8" style={{ color: 'var(--text-muted)' }}>
            {detail?.canPost === false ? 'No announcements yet.' : 'No messages yet. Say hello.'}
          </p>
        )}
        {messages?.map((m, i) => {
          const newDay = i === 0 || day(messages[i - 1].createdAt) !== day(m.createdAt)
          return (
            <div key={m.id}>
              {newDay && <p className="text-[11px] text-center my-3" style={{ color: 'var(--text-muted)' }}>{day(m.createdAt)}</p>}
              <div className={`flex flex-col ${m.mine ? 'items-end' : 'items-start'}`}>
                <div className="flex items-end gap-1 max-w-[88%] md:max-w-[70%]">
                  <div className={`rounded-2xl px-3.5 py-2 min-w-0 ${m.mine ? 'order-2' : ''}`}
                    style={m.mine ? { background: 'var(--indigo)', color: '#fff' } : { background: 'var(--surface-2)', color: 'var(--text-primary)' }}>
                    {!m.mine && detail?.kind !== 'direct' && <p className="text-xs font-semibold" style={{ color: 'var(--indigo-light)' }}>{m.sender}</p>}
                    <p className={`text-sm whitespace-pre-wrap break-words ${m.deleted ? 'italic opacity-70' : ''}`}>{m.deleted ? 'Message deleted' : m.body}</p>
                    <p className="text-[10px] mt-0.5 opacity-70 text-right">{clock(m.createdAt)}</p>
                  </div>
                  {!m.deleted && (
                    <button type="button" onClick={() => { setConfirming(null); setMenuFor(menuFor === m.id ? null : m.id) }}
                      aria-label={`React to or manage the message from ${m.mine ? 'you' : m.sender}`} aria-expanded={menuFor === m.id}
                      className={`w-11 h-11 shrink-0 flex items-center justify-center rounded-full opacity-60 hover:opacity-100 focus-visible:opacity-100 ${m.mine ? 'order-1' : ''}`}
                      style={{ color: 'var(--text-muted)' }}>
                      <SmilePlus className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {menuFor === m.id && (
                  <div className="flex flex-wrap items-center gap-1 mt-1 rounded-xl p-1" style={{ background: 'var(--surface-2)' }}>
                    {REACTIONS.map((emoji) => {
                      const mine = m.reactions.some((r) => r.emoji === emoji && r.mine)
                      return (
                        <button key={emoji} type="button" aria-label={`${mine ? 'Remove' : 'Add'} reaction ${emoji}`} aria-pressed={mine}
                          onClick={() => void act(() => hubApi(`/api/hub/messages/${m.id}`, 'PATCH', { emoji, on: !mine }))}
                          className="w-11 h-11 rounded-lg text-lg hover:bg-[var(--surface-hover)]">{emoji}</button>
                      )
                    })}
                    {m.canDelete && (confirming === m.id ? (
                      <Button size="sm" variant="danger" onClick={() => void act(() => hubApi(`/api/hub/messages/${m.id}`, 'DELETE'))}>Delete for everyone</Button>
                    ) : (
                      <button type="button" onClick={() => setConfirming(m.id)} aria-label="Delete message" className="w-11 h-11 flex items-center justify-center rounded-lg hover:bg-[var(--surface-hover)]" style={{ color: 'var(--chip-red-fg)' }}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ))}
                  </div>
                )}
                {m.reactions.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {m.reactions.map((r) => (
                      <button key={r.emoji} type="button" aria-pressed={r.mine} aria-label={`${r.emoji} ${r.count}${r.mine ? ', including yours' : ''}`}
                        onClick={() => void act(() => hubApi(`/api/hub/messages/${m.id}`, 'PATCH', { emoji: r.emoji, on: !r.mine }))}
                        className="min-h-8 px-2 rounded-full text-xs border pointer-coarse:min-h-11"
                        style={{ borderColor: r.mine ? 'var(--indigo)' : 'var(--border-hover)', background: r.mine ? 'var(--indigo-muted)' : 'var(--surface-1)', color: 'var(--text-primary)' }}>
                        {r.emoji} {r.count}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        })}
        {pending.map((p) => (
          <div key={p.clientId} className="flex flex-col items-end">
            <p className="max-w-[88%] md:max-w-[70%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words text-white opacity-60" style={{ background: 'var(--indigo)' }}>{p.body}</p>
            {p.failed ? (
              <div className="flex items-center gap-2 mt-1">
                <span role="alert" className="text-xs" style={{ color: 'var(--chip-red-fg)' }}>{p.failed}</span>
                <Button size="sm" variant="secondary" onClick={() => void transmit(p)}>Retry</Button>
                <Button size="sm" variant="ghost" onClick={() => { setDraft((d) => d || p.body); setPending((now) => now.filter((x) => x.clientId !== p.clientId)) }}>Edit</Button>
              </div>
            ) : <span className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Sending…</span>}
          </div>
        ))}
      </div>

      {detail?.canPost && (
        <form className="flex items-end gap-2 p-3 border-t shrink-0" style={{ borderColor: 'var(--border)' }} onSubmit={(e) => { e.preventDefault(); submit() }}>
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_BODY} rows={Math.min(5, draft.split('\n').length)}
            aria-label="Message" placeholder={detail.kind === 'announcement' ? 'Write an announcement…' : 'Write a message…'}
            onKeyDown={(e) => {
              // Enter sends on a keyboard; on a phone it makes a new line.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); submit() }
            }}
            className="flex-1 min-w-0 resize-none rounded-2xl px-4 py-3 text-base md:text-sm border focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--indigo)]"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--border)', color: 'var(--text-primary)' }} />
          <Button type="submit" disabled={!draft.trim()} aria-label="Send" className="w-12 h-12 !px-0 rounded-full"><Send className="w-4 h-4" /></Button>
        </form>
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
