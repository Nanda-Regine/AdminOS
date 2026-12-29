'use client'

import { useState } from 'react'

// Settings → Website chat: the one line to paste into the business's website, and
// whether the AI answers first (it stops once someone from the business replies).
export function WebsiteChatCard({ snippet, aiReply }: { snippet: string; aiReply: boolean }) {
  const [on, setOn] = useState(aiReply)
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function toggle() {
    const next = !on
    setSaving(true); setError('')
    try {
      const r = await fetch('/api/settings/website-chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aiReply: next }),
      })
      if (!r.ok) throw new Error()
      setOn(next)
    } catch {
      setError('Could not save. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(snippet); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* select the text instead */ }
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-[var(--text-secondary)] mb-2">Paste this line into your website, just before <code>&lt;/body&gt;</code>. Messages arrive in your Inbox.</p>
        <pre className="text-xs p-3 rounded-xl overflow-x-auto whitespace-pre-wrap break-all" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>{snippet}</pre>
        <button type="button" onClick={copy} className="mt-2 min-h-[44px] px-4 rounded-xl text-sm font-medium" style={{ border: '1px solid var(--border)' }}>
          {copied ? 'Copied' : 'Copy code'}
        </button>
      </div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[var(--text-primary)]">AI answers first</p>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Answers from your services, hours, FAQs and policies, in English, Afrikaans, isiXhosa or isiZulu. It never quotes prices or bookings
            it was not given, and stops as soon as you reply in Inbox or the visitor asks for a person.
          </p>
        </div>
        <button type="button" role="switch" aria-checked={on} onClick={toggle} disabled={saving}
          className="min-h-[44px] min-w-[64px] px-3 rounded-full text-sm font-semibold"
          style={{ background: on ? 'var(--indigo)' : 'var(--surface-2)', color: on ? '#fff' : 'var(--text-secondary)', border: '1px solid var(--border)' }}>
          {on ? 'On' : 'Off'}
        </button>
      </div>
      {error && <p className="text-xs text-red-500" role="alert">{error}</p>}
    </div>
  )
}
