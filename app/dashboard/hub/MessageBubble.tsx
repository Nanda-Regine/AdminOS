'use client'

import { useState } from 'react'
import { Copy, FileText, MoreHorizontal, Pencil, Pin, PinOff, Reply, SmilePlus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { REACTIONS } from '@/lib/hub/rules'
import { formatBytes } from '@/lib/hub/files'
import { parts } from '@/lib/hub/text'
import { clock, fileUrl, type Attachment, type Message } from './api'
import { EmojiPicker } from './EmojiPicker'

export interface BubbleActions {
  react: (m: Message, emoji: string) => void
  reply: (m: Message) => void
  edit: (m: Message) => void
  pin: (m: Message) => void
  remove: (m: Message) => void
  jump: (messageId: string) => void
}

export function MessageBubble({ message: m, showSender, names, accent, fontSize, canPost, canPin, highlight, receipt, actions }: {
  message: Message; showSender: boolean; names: string[]; accent: string; fontSize: number
  canPost: boolean; canPin: boolean; highlight: boolean; receipt: string | null; actions: BubbleActions
}) {
  const [open, setOpen] = useState<'menu' | 'emoji' | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [photo, setPhoto] = useState<Attachment | null>(null)
  const who = m.mine ? 'you' : m.sender
  const done = () => { setOpen(null); setConfirming(false) }
  const run = (fn: () => void) => () => { done(); fn() }

  return (
    <div id={`msg-${m.id}`} className={`flex flex-col rounded-xl transition-colors ${m.mine ? 'items-end' : 'items-start'}`}
      style={highlight ? { background: 'rgba(255,226,122,0.22)' } : undefined}>
      <div className="flex items-end gap-1 max-w-[92%] md:max-w-[72%]">
        <div className={`rounded-2xl px-3 py-2 min-w-0 ${m.mine ? 'order-2 rounded-br-md' : 'rounded-bl-md'}`}
          style={m.mine
            ? { background: accent, color: '#fff', fontSize }
            : { background: 'var(--navy-700)', color: 'var(--text-primary)', fontSize, boxShadow: m.mentionsMe ? `inset 3px 0 0 ${accent}` : undefined }}>
          {showSender && !m.mine && <p className="text-xs font-semibold mb-0.5" style={{ color: 'var(--indigo-light)' }}>{m.sender}</p>}
          {m.pinned && <p className="text-[10px] flex items-center gap-1 opacity-80"><Pin className="w-3 h-3" aria-hidden />Pinned</p>}
          {m.replyTo && (
            <button type="button" onClick={() => actions.jump(m.replyTo!.id)} className="block w-full text-left rounded-lg px-2 py-1 mb-1 border-l-4 text-xs"
              style={{ background: 'rgba(0,0,0,0.18)', borderColor: m.mine ? '#fff' : accent }}>
              <span className="font-semibold block truncate">{m.replyTo.sender}</span>
              <span className="block truncate opacity-85">{m.replyTo.body}</span>
            </button>
          )}
          {m.attachments.map((a) => <AttachmentView key={a.id} file={a} onPhoto={() => setPhoto(a)} />)}
          {m.deleted ? <p className="italic opacity-70">Message deleted</p> : m.body && (
            <p className="whitespace-pre-wrap break-words" style={{ overflowWrap: 'anywhere' }}>
              {parts(m.body, names).map((p, i) => p.type === 'link'
                ? <a key={i} href={p.value} target="_blank" rel="noopener noreferrer nofollow" className="underline">{p.value}</a>
                : p.type === 'mention' ? <strong key={i} className="rounded px-0.5" style={{ background: 'rgba(255,226,122,0.28)' }}>{p.value}</strong>
                : <span key={i}>{p.value}</span>)}
            </p>
          )}
          <p className="text-[10px] mt-0.5 opacity-75 text-right">{m.edited ? 'edited · ' : ''}{clock(m.createdAt)}</p>
        </div>
        {!m.deleted && (
          <button type="button" onClick={() => { setConfirming(false); setOpen(open ? null : 'menu') }}
            aria-label={`Options for the message from ${who}`} aria-expanded={open !== null}
            className={`w-11 h-11 shrink-0 flex items-center justify-center rounded-full opacity-55 hover:opacity-100 focus-visible:opacity-100 ${m.mine ? 'order-1' : ''}`}
            style={{ color: 'var(--text-secondary)' }}>
            <MoreHorizontal className="w-4 h-4" />
          </button>
        )}
      </div>

      {open === 'menu' && (
        <div className="mt-1 rounded-xl border p-1 max-w-full" style={{ background: 'var(--navy-800)', borderColor: 'var(--border-hover)' }}
          onKeyDown={(e) => { if (e.key === 'Escape') done() }}>
          <div className="flex flex-wrap">
            {REACTIONS.map((e) => (
              <button key={e} type="button" aria-label={`React ${e}`} onClick={run(() => actions.react(m, e))} className="w-11 h-11 rounded-lg text-lg hover:bg-[var(--surface-hover)]">{e}</button>
            ))}
            <IconButton label="More emoji" onClick={() => setOpen('emoji')}><SmilePlus className="w-4 h-4" /></IconButton>
          </div>
          <div className="flex flex-wrap border-t pt-1" style={{ borderColor: 'var(--border)' }}>
            {canPost && <IconButton label="Reply" onClick={run(() => actions.reply(m))}><Reply className="w-4 h-4" /></IconButton>}
            {m.body && <IconButton label="Copy text" onClick={run(() => void navigator.clipboard?.writeText(m.body))}><Copy className="w-4 h-4" /></IconButton>}
            {m.canEdit && <IconButton label="Edit" onClick={run(() => actions.edit(m))}><Pencil className="w-4 h-4" /></IconButton>}
            {canPin && <IconButton label={m.pinned ? 'Unpin' : 'Pin'} onClick={run(() => actions.pin(m))}>{m.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}</IconButton>}
            {m.canDelete && (confirming
              ? <Button size="sm" variant="danger" onClick={run(() => actions.remove(m))}>Delete for everyone</Button>
              : <IconButton label="Delete" onClick={() => setConfirming(true)}><Trash2 className="w-4 h-4" style={{ color: 'var(--chip-red-fg)' }} /></IconButton>)}
          </div>
        </div>
      )}
      {open === 'emoji' && <div className="mt-1 w-full flex" style={{ justifyContent: m.mine ? 'flex-end' : 'flex-start' }}><EmojiPicker onClose={done} onPick={(e) => run(() => actions.react(m, e))()} /></div>}

      {m.reactions.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1">
          {m.reactions.map((r) => (
            <button key={r.emoji} type="button" aria-pressed={r.mine} aria-label={`${r.emoji} ${r.count}${r.mine ? ', including yours' : ''}`}
              onClick={() => actions.react(m, r.emoji)} className="min-h-8 px-2 rounded-full text-xs border pointer-coarse:min-h-11"
              style={{ borderColor: r.mine ? accent : 'var(--border-hover)', background: 'var(--navy-800)', color: 'var(--text-primary)', borderWidth: r.mine ? 2 : 1 }}>
              {r.emoji} {r.count}
            </button>
          ))}
        </div>
      )}
      {receipt && <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{receipt}</p>}

      {photo && (
        <Modal open onClose={() => setPhoto(null)} title={photo.name} size="lg">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fileUrl(photo.id)} alt={photo.name} className="w-full max-h-[65vh] object-contain" />
          <a href={fileUrl(photo.id)} target="_blank" rel="noopener noreferrer" className="inline-block mt-3 underline text-sm" style={{ color: 'var(--text-primary)' }}>Open full size</a>
        </Modal>
      )}
    </div>
  )
}

function AttachmentView({ file, onPhoto }: { file: Attachment; onPhoto: () => void }) {
  if (file.kind === 'image') {
    return (
      <button type="button" onClick={onPhoto} aria-label={`Open photo ${file.name}`} className="block mb-1">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={fileUrl(file.id)} alt={file.name} loading="lazy" className="rounded-lg max-h-64 w-56 max-w-full object-cover" style={{ background: 'rgba(0,0,0,0.2)', minHeight: 96 }} />
      </button>
    )
  }
  if (file.kind === 'audio') {
    return <audio controls preload="none" src={fileUrl(file.id)} aria-label="Voice note" className="block mb-1 w-60 max-w-full" />
  }
  return (
    <a href={fileUrl(file.id)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-lg px-2 py-2 mb-1 min-h-11" style={{ background: 'rgba(0,0,0,0.18)' }}>
      <FileText className="w-5 h-5 shrink-0" aria-hidden />
      <span className="min-w-0">
        <span className="block text-sm truncate">{file.name}</span>
        <span className="block text-[11px] opacity-75">{formatBytes(file.size)}</span>
      </span>
    </a>
  )
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="w-11 h-11 flex items-center justify-center rounded-lg hover:bg-[var(--surface-hover)]" style={{ color: 'var(--text-primary)' }}>
      {children}
    </button>
  )
}
