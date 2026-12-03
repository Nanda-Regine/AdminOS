'use client'

import { useEffect, useState } from 'react'
import { inputCls, inputSty } from '@/components/ui/modal'
import { hubApi, type Person } from './api'

/** Searchable colleague list. `picked` present = tick several; absent = tap one. */
export function PeoplePicker({ exclude = [], picked, onPick }: {
  exclude?: string[]; picked?: string[]; onPick: (userId: string) => void
}) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => {
    hubApi<Person[]>('/api/hub/people').then(setPeople).catch((e: Error) => setError(e.message))
  }, [])

  if (error) return <p role="alert" className="text-sm" style={{ color: 'var(--chip-red-fg)' }}>{error}</p>
  if (!people) return <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading colleagues…</p>
  const options = people.filter((p) => !exclude.includes(p.userId))
  const shown = options.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))

  return (
    <div className="space-y-2">
      {options.length > 6 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" aria-label="Search colleagues" className={inputCls} style={inputSty} />}
      {options.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No one else to add yet. Colleagues appear once they have an AdminOS login — invite them from their staff profile.</p>}
      {options.length > 0 && shown.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No one by that name.</p>}
      <ul className="max-h-64 overflow-y-auto">
        {shown.map((p) => (
          <li key={p.userId}>
            <button type="button" onClick={() => onPick(p.userId)} aria-pressed={picked ? picked.includes(p.userId) : undefined}
              className="w-full flex items-center gap-3 min-h-11 px-2 py-2 rounded-lg text-left hover:bg-[var(--surface-hover)]">
              {picked && <span aria-hidden className="w-5 h-5 rounded border flex items-center justify-center text-xs text-white shrink-0" style={{ borderColor: 'var(--border-hover)', background: picked.includes(p.userId) ? 'var(--indigo)' : 'transparent' }}>{picked.includes(p.userId) ? '✓' : ''}</span>}
              <span className="min-w-0">
                <span className="block text-sm truncate" style={{ color: 'var(--text-primary)' }}>{p.name}</span>
                {p.jobTitle && <span className="block text-xs truncate" style={{ color: 'var(--text-muted)' }}>{p.jobTitle}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
