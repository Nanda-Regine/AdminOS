'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Modal, FormField, inputCls, inputSty } from '@/components/ui/modal'
import { hubApi } from './api'
import { PeoplePicker, toggle } from './PeoplePicker'

export function NewChat({ onClose, onOpened }: { onClose: () => void; onOpened: (channelId: string) => void }) {
  const [group, setGroup] = useState(false)
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create(body: unknown) {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const { id } = await hubApi<{ id: string }>('/api/hub/channels', 'POST', body)
      onOpened(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the chat.')
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="New chat" size="sm">
      <div className="space-y-3">
        <div className="flex gap-2" role="group" aria-label="Kind of chat">
          <Button size="sm" className="flex-1" variant={group ? 'secondary' : 'primary'} aria-pressed={!group} onClick={() => setGroup(false)}>One person</Button>
          <Button size="sm" className="flex-1" variant={group ? 'primary' : 'secondary'} aria-pressed={group} onClick={() => setGroup(true)}>Team chat</Button>
        </div>
        {group && (
          <FormField label="Name">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Drivers" className={inputCls} style={inputSty} />
          </FormField>
        )}
        {group
          ? <PeoplePicker picked={picked} onPick={(id) => setPicked((p) => toggle(p, id))} />
          : <PeoplePicker onPick={(userId) => void create({ kind: 'direct', userId })} />}
        {error && <p role="alert" className="text-sm" style={{ color: 'var(--chip-red-fg)' }}>{error}</p>}
        {group && (
          <Button className="w-full" loading={busy} disabled={!name.trim() || picked.length === 0}
            onClick={() => void create({ kind: 'team', name: name.trim(), memberIds: picked })}>
            Start team chat
          </Button>
        )}
      </div>
    </Modal>
  )
}
