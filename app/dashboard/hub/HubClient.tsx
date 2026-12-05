'use client'

import { useCallback, useState } from 'react'
import { BellOff, Megaphone, MessagesSquare, Plus, Users, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/EmptyState'
import { hubApi, usePoll, day, clock, UNREAD_EVENT, type ChannelList, type ChannelSummary } from './api'
import { Thread } from './Thread'
import { NewChat } from './NewChat'

const ICON = { direct: User, team: Users, announcement: Megaphone } as const

function when(iso: string) {
  return day(iso) === day(new Date().toISOString()) ? clock(iso) : day(iso)
}

export function HubClient({ initialChannelId }: { initialChannelId: string | null }) {
  const [list, setList] = useState<ChannelList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(initialChannelId)
  const [creating, setCreating] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const data = await hubApi<ChannelList>('/api/hub/channels')
      setList(data)
      setError(null)
      window.dispatchEvent(new CustomEvent(UNREAD_EVENT, { detail: data.unreadTotal }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your chats.')
    }
  }, [])
  usePoll(refresh, 15_000)

  function select(id: string | null) {
    setSelected(id)
    window.history.replaceState(null, '', id ? `/dashboard/hub?c=${id}` : '/dashboard/hub')
  }

  return (
    <div className="flex min-h-0" style={{ height: 'calc(100dvh - var(--topbar-h))' }}>
      <section aria-label="Chats" className={`${selected ? 'hidden md:flex' : 'flex'} flex-col w-full md:w-80 shrink-0 border-r min-h-0`} style={{ borderColor: 'var(--border)' }}>
        <div className="p-3 border-b" style={{ borderColor: 'var(--border)' }}>
          <Button className="w-full" onClick={() => setCreating(true)}><Plus className="w-4 h-4" aria-hidden /> New chat</Button>
        </div>
        {error && (
          <div role="alert" className="m-3 rounded-lg p-3 text-sm space-y-2" style={{ background: 'var(--chip-red-bg)', color: 'var(--chip-red-fg)' }}>
            <p>{error}</p>
            <Button size="sm" variant="secondary" onClick={() => void refresh()}>Try again</Button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          {!list && !error && <p className="p-4 text-sm" style={{ color: 'var(--text-muted)' }} aria-live="polite">Loading your chats…</p>}
          <ul>
            {list?.channels.map((c) => <ChatRow key={c.id} chat={c} active={c.id === selected} onOpen={() => select(c.id)} />)}
          </ul>
          {list && list.channels.length <= 1 && (
            <p className="p-4 text-sm" style={{ color: 'var(--text-muted)' }}>
              No conversations yet. Start one with <strong>New chat</strong>. Colleagues appear once they have an AdminOS login — invite them from their staff profile.
            </p>
          )}
        </div>
      </section>

      <section aria-label="Conversation" className={`${selected ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0 min-h-0`}>
        {selected ? (
          <Thread key={selected} channelId={selected} onBack={() => select(null)} onChanged={refresh} onLeft={() => { select(null); void refresh() }} />
        ) : (
          <div className="m-auto p-6">
            <EmptyState icon={MessagesSquare} title="Pick a chat" body="Message a colleague, start a team chat, or read the latest announcement." />
          </div>
        )}
      </section>

      {creating && <NewChat onClose={() => setCreating(false)} onOpened={(id) => { setCreating(false); select(id); void refresh() }} />}
    </div>
  )
}

function ChatRow({ chat, active, onOpen }: { chat: ChannelSummary; active: boolean; onOpen: () => void }) {
  const Icon = ICON[chat.kind]
  const unread = chat.unread > 99 ? '99+' : chat.unread
  return (
    <li>
      <button type="button" onClick={onOpen} aria-current={active ? 'true' : undefined}
        className="w-full flex items-center gap-3 px-3 py-3 min-h-14 text-left hover:bg-[var(--surface-hover)]"
        style={active ? { background: 'var(--indigo-muted)' } : undefined}>
        <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ background: 'var(--surface-2)', color: 'var(--text-secondary)' }}>
          <Icon className="w-4 h-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className={`truncate text-sm ${chat.unread ? 'font-bold' : 'font-medium'}`} style={{ color: 'var(--text-primary)' }}>{chat.title}</span>
            <span className="text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>{chat.preview ? when(chat.lastAt) : ''}</span>
          </span>
          <span className="flex items-center justify-between gap-2">
            <span className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{chat.preview ?? 'No messages yet'}</span>
            <span className="flex items-center gap-1.5 shrink-0">
              {chat.muted && <BellOff className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} aria-label="Muted" />}
              {chat.unread > 0 && (
                <span className="min-w-5 h-5 px-1.5 rounded-full text-[11px] font-semibold text-white flex items-center justify-center" style={{ background: 'var(--indigo)' }}>
                  {unread}<span className="sr-only"> unread</span>
                </span>
              )}
            </span>
          </span>
        </span>
      </button>
    </li>
  )
}
