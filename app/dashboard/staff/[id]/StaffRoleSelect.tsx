'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

const OPTIONS: { value: string; label: string }[] = [
  { value: 'staff', label: 'Staff: own tasks, leave and payslips' },
  { value: 'field_agent', label: 'Field agent: own jobs and customers' },
  { value: 'manager', label: 'Manager: approvals, invoices, reports' },
  { value: 'admin', label: 'Admin: everything except billing' },
  { value: 'accountant', label: 'Accountant (outside): money, payroll, reports; no seat' },
]

// Change what this person can do in AdminOS (PATCH /api/staff/[id]/role).
export function StaffRoleSelect({ staffId, role }: { staffId: string; role: string }) {
  const router = useRouter()
  const [value, setValue] = useState(OPTIONS.some((o) => o.value === role) ? role : 'staff')
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [error, setError] = useState('')
  async function save(next: string) {
    const prev = value
    setValue(next); setState('saving'); setError('')
    try {
      const r = await fetch(`/api/staff/${staffId}/role`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: next }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'Could not change access.')
      setState('saved'); router.refresh(); setTimeout(() => setState('idle'), 2000)
    } catch (e) {
      setValue(prev); setState('idle'); setError((e as Error).message)
    }
  }
  return (
    <div>
      <label htmlFor="staff-role" className="block text-sm font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Access in AdminOS</label>
      <select id="staff-role" value={value} disabled={state === 'saving'} onChange={(e) => save(e.target.value)}
        className="w-full min-h-[44px] text-sm rounded-lg px-3 py-2"
        style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}>
        {OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <p className="text-xs mt-1" role={error ? 'alert' : undefined} style={{ color: error ? '#F87171' : 'var(--text-dim)' }}>
        {error || (state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved. It applies the next time they open the app.' : 'Takes effect on their next sign-in or app refresh.')}
      </p>
    </div>
  )
}
