'use client'

import { useState } from 'react'
import { EMOJI_GROUPS } from '@/lib/hub/emoji'

export function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const [group, setGroup] = useState(0)
  return (
    <div role="dialog" aria-label="Emoji" className="rounded-xl border p-2 w-full max-w-sm shadow-xl"
      style={{ background: 'var(--navy-800)', borderColor: 'var(--border-hover)' }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className="flex justify-between gap-1 mb-1" role="tablist">
        {EMOJI_GROUPS.map((g, i) => (
          <button key={g.label} type="button" role="tab" aria-selected={i === group} aria-label={g.label} onClick={() => setGroup(i)}
            className="flex-1 h-11 rounded-lg text-lg" style={i === group ? { background: 'var(--surface-2)' } : undefined}>{g.icon}</button>
        ))}
      </div>
      <div className="grid grid-cols-7 max-h-48 overflow-y-auto">
        {EMOJI_GROUPS[group].emoji.map((e) => (
          <button key={e} type="button" onClick={() => onPick(e)} aria-label={e} className="h-11 rounded-lg text-xl hover:bg-[var(--surface-hover)]">{e}</button>
        ))}
      </div>
    </div>
  )
}
