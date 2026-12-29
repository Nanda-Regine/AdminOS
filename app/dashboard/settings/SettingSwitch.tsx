'use client'

import { useState } from 'react'

// One owner switch saved to tenants.settings via /api/settings/website-chat.
export function SettingSwitch({ field, initial, title, description }: {
  field: 'aiReply' | 'wellnessCheckins'; initial: boolean; title: string; description: string
}) {
  const [on, setOn] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function toggle() {
    const next = !on
    setSaving(true); setError('')
    try {
      const r = await fetch('/api/settings/website-chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [field]: next }) })
      if (!r.ok) throw new Error()
      setOn(next)
    } catch { setError('Could not save. Please try again.') } finally { setSaving(false) }
  }
  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[var(--text-primary)]">{title}</p>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">{description}</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label={title} onClick={toggle} disabled={saving}
          className="min-h-[44px] min-w-[64px] px-3 rounded-full text-sm font-semibold"
          style={{ background: on ? 'var(--indigo)' : 'var(--surface-2)', color: on ? '#fff' : 'var(--text-secondary)', border: '1px solid var(--border)' }}>
          {on ? 'On' : 'Off'}
        </button>
      </div>
      {error && <p className="text-xs text-red-500 mt-2" role="alert">{error}</p>}
    </div>
  )
}
