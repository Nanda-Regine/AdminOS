'use client'

import { useEffect, useState } from 'react'
import { Modal, inputCls, inputSty } from '@/components/ui/modal'
import { hubApi, day, clock, type SearchHit } from './api'

export function SearchPanel({ channelId, onClose, onOpen }: {
  /** Limit to one chat, or search all of them. */
  channelId: string | null; onClose: () => void; onOpen: (hit: SearchHit) => void
}) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const query = q.trim()
    if (query.length < 2) { setHits(null); return }
    let current = true
    const t = setTimeout(() => {
      hubApi<SearchHit[]>(`/api/hub/search?q=${encodeURIComponent(query)}${channelId ? `&channel=${channelId}` : ''}`)
        .then((r) => { if (current) { setHits(r); setError(null) } })
        .catch((e: Error) => { if (current) setError(e.message) })
    }, 350)
    return () => { current = false; clearTimeout(t) }
  }, [q, channelId])

  return (
    <Modal open onClose={onClose} title={channelId ? 'Search this chat' : 'Search all chats'} size="md">
      <div className="space-y-3">
        <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type at least two letters" aria-label="Search messages" className={inputCls} style={inputSty} />
        {error && <p role="alert" className="text-sm" style={{ color: 'var(--chip-red-fg)' }}>{error}</p>}
        {hits?.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nothing found.</p>}
        <ul className="max-h-[50vh] overflow-y-auto">
          {hits?.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => onOpen(h)} className="w-full text-left py-2 px-2 min-h-11 rounded-lg hover:bg-[var(--surface-hover)]">
                <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{h.chat} · {h.sender} · {day(h.createdAt)} {clock(h.createdAt)}</span>
                <span className="block text-sm line-clamp-2" style={{ color: 'var(--text-primary)' }}>{h.body}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  )
}
