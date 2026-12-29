'use client'

import { useState } from 'react'

// One open invoice on the client portal: the EFT reference with a copy button,
// and "I've paid", which tells the business and pauses reminders (never marks paid).
export function InvoicePayActions({ token, invoiceId, reference, reported }: {
  token: string
  invoiceId: string
  reference: string
  reported: boolean
}) {
  const [copied, setCopied] = useState(false)
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>(reported ? 'done' : 'idle')
  const [msg, setMsg] = useState('')

  async function copy() {
    try { await navigator.clipboard.writeText(reference); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* no clipboard: the text is on screen */ }
  }

  async function paid() {
    setState('sending'); setMsg('')
    try {
      const r = await fetch(`/api/portal/${token}/paid`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceId }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setState('error'); setMsg(j.error || 'Could not send, please try again.'); return }
      setState('done')
    } catch {
      setState('error'); setMsg('No connection. Please try again.')
    }
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" onClick={copy}
        className="min-h-[44px] px-3 rounded-xl text-xs font-medium border border-white/15 bg-white/5 hover:bg-white/10"
        aria-label={`Copy payment reference ${reference}`}>
        Reference: <span className="font-mono font-semibold">{reference}</span> · {copied ? 'Copied' : 'Copy'}
      </button>
      {state === 'done' ? (
        <span className="min-h-[44px] inline-flex items-center px-3 rounded-xl text-xs font-medium bg-green-500/15 text-green-400">
          Thanks, we&apos;ve told them you paid
        </span>
      ) : (
        <button type="button" onClick={paid} disabled={state === 'sending'}
          className="min-h-[44px] px-3 rounded-xl text-xs font-semibold bg-amber-400 text-black disabled:opacity-60">
          {state === 'sending' ? 'Sending…' : "I've paid"}
        </button>
      )}
      {state === 'error' && <p className="w-full text-xs text-red-400" role="alert">{msg}</p>}
    </div>
  )
}
