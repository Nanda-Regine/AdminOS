'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Modal, FormField, inputCls, inputSty } from '@/components/ui/modal'
import { hubApi, type ChannelDetail } from './api'
import { PeoplePicker, toggle } from './PeoplePicker'

export function ChatSettings({ detail, onClose, onChanged, onLeft }: {
  detail: ChannelDetail; onClose: () => void; onChanged: () => Promise<void>; onLeft: () => void
}) {
  const base = `/api/hub/channels/${detail.id}`
  const me = detail.members.find((m) => m.me)
  const [name, setName] = useState(detail.title)
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<unknown>, after: () => unknown = onChanged) {
    setBusy(true)
    setError(null)
    try { await action(); await after() }
    catch (e) { setError(e instanceof Error ? e.message : 'That did not work.') }
    setBusy(false)
    setConfirm(null)
  }

  const remove = (userId: string) => hubApi(`${base}/members`, 'DELETE', { userId })

  return (
    <Modal open onClose={onClose} title="Chat settings" size="sm">
      <div className="space-y-4">
        <label className="flex items-center justify-between gap-3 min-h-11">
          <span className="text-sm" style={{ color: 'var(--text-primary)' }}>Mute phone notifications</span>
          <input type="checkbox" className="w-5 h-5" checked={detail.muted} disabled={busy}
            onChange={(e) => void run(() => hubApi(base, 'PATCH', { muted: e.target.checked }))} />
        </label>

        {detail.canRename && (
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => hubApi(base, 'PATCH', { name: name.trim() })) }}>
            <div className="flex-1 min-w-0">
              <FormField label="Name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={inputCls} style={inputSty} /></FormField>
            </div>
            <Button type="submit" variant="secondary" disabled={busy || !name.trim() || name.trim() === detail.title}>Save</Button>
          </form>
        )}

        {detail.kind !== 'announcement' && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: 'var(--text-muted)' }}>People</p>
            <ul>
              {detail.members.map((m) => (
                <li key={m.userId} className="flex items-center justify-between gap-2 min-h-11">
                  <span className="text-sm truncate" style={{ color: 'var(--text-primary)' }}>
                    {m.name}{m.me ? ' (you)' : ''}{detail.kind === 'team' && m.role === 'owner' ? ' · runs this chat' : ''}
                  </span>
                  {detail.canRemoveOthers && !m.me && (
                    confirm === m.userId
                      ? <Button size="sm" variant="danger" loading={busy} onClick={() => void run(() => remove(m.userId))}>Confirm remove</Button>
                      : <Button size="sm" variant="ghost" onClick={() => setConfirm(m.userId)}>Remove</Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {detail.canAddMembers && (adding ? (
          <div className="space-y-2">
            <PeoplePicker exclude={detail.members.map((m) => m.userId)} picked={picked} onPick={(id) => setPicked((p) => toggle(p, id))} />
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>New people see messages from the moment they join.</p>
            <Button className="w-full" loading={busy} disabled={picked.length === 0}
              onClick={() => void run(() => hubApi(`${base}/members`, 'POST', { userIds: picked }), async () => { setAdding(false); setPicked([]); await onChanged() })}>
              Add to chat
            </Button>
          </div>
        ) : <Button variant="secondary" className="w-full" onClick={() => setAdding(true)}>Add people</Button>)}

        {error && <p role="alert" className="text-sm" style={{ color: 'var(--chip-red-fg)' }}>{error}</p>}

        {detail.canLeave && me && (
          confirm === 'leave'
            ? <Button variant="danger" className="w-full" loading={busy} onClick={() => void run(() => remove(me.userId), onLeft)}>Yes, leave this chat</Button>
            : <Button variant="ghost" className="w-full" onClick={() => setConfirm('leave')}>Leave chat</Button>
        )}
      </div>
    </Modal>
  )
}
