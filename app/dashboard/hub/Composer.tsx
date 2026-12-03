'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Mic, Paperclip, Send, Smile, Square, X, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MAX_BODY } from '@/lib/hub/rules'
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES } from '@/lib/hub/files'
import { mentionQuery, mentionedIds } from '@/lib/hub/text'
import { hubApi, type Attachment, type Message } from './api'
import { EmojiPicker } from './EmojiPicker'
import { MAX_VOICE_SECONDS, shrinkImage, startRecording, type Recording } from './attach'

export interface Outgoing {
  body: string; replyTo?: string; mentions: string[]; attachmentIds: string[]
}

interface Upload { key: string; name: string; done: Attachment | null; error: string | null; file: File; duration?: number }

export function Composer({ channelId, placeholder, accent, mentionable, replyTo, editing, restore, onCancelReply, onCancelEdit, onSend, onSaveEdit }: {
  channelId: string; placeholder: string; accent: string
  mentionable: { userId: string; name: string }[]
  replyTo: Message | null; editing: Message | null
  /** Text handed back from a message that failed to send. */
  restore: { text: string; n: number } | null
  onCancelReply: () => void; onCancelEdit: () => void
  onSend: (m: Outgoing) => void
  onSaveEdit: (id: string, body: string) => Promise<boolean>
}) {
  const base = `/api/hub/channels/${channelId}`
  const [draft, setDraft] = useState('')
  const [cursor, setCursor] = useState(0)
  const [uploads, setUploads] = useState<Upload[]>([])
  const [emoji, setEmoji] = useState(false)
  const [recording, setRecording] = useState<Recording | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const pinged = useRef(0)
  const saved = useRef('')

  // Editing borrows the box; whatever was being written comes back afterwards.
  const editingId = editing?.id ?? null
  useEffect(() => {
    if (!editing) return
    setDraft((d) => { saved.current = d; return editing.body })
    input.current?.focus()
    return () => setDraft(saved.current)
    // Only when a different message is being edited, not when polling refreshes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId])
  useEffect(() => { if (replyTo) input.current?.focus() }, [replyTo])
  useEffect(() => { if (restore) setDraft((d) => d || restore.text) }, [restore])

  const ping = useCallback((typing: boolean) => {
    if (typing && Date.now() - pinged.current < 4_000) return
    if (!typing && pinged.current === 0) return
    pinged.current = typing ? Date.now() : 0
    void hubApi(base, 'PATCH', { typing }).catch(() => undefined)
  }, [base])
  useEffect(() => () => ping(false), [ping])

  const recorder = useRef<Recording | null>(null)
  recorder.current = recording
  useEffect(() => () => recorder.current?.cancel(), [])

  async function upload(item: Upload) {
    setUploads((u) => [...u.filter((x) => x.key !== item.key), { ...item, error: null }])
    try {
      const form = new FormData()
      form.append('file', item.file)
      form.append('name', item.file.name)
      if (item.duration !== undefined) form.append('duration', String(item.duration))
      const done = await hubApi<Attachment>(`${base}/attachments`, 'POST', form)
      setUploads((u) => u.map((x) => (x.key === item.key ? { ...x, done } : x)))
    } catch (e) {
      setUploads((u) => u.map((x) => (x.key === item.key ? { ...x, error: e instanceof Error ? e.message : 'Upload failed.' } : x)))
    }
  }

  async function add(files: File[], duration?: number) {
    setError(null)
    const room = MAX_ATTACHMENTS - uploads.length
    if (files.length > room) setError(`Send up to ${MAX_ATTACHMENTS} files at a time.`)
    for (const original of files.slice(0, Math.max(0, room))) {
      const file = await shrinkImage(original)
      if (file.size > MAX_ATTACHMENT_BYTES) { setError(`${original.name} is over 8 MB.`); continue }
      void upload({ key: crypto.randomUUID(), name: original.name, file, done: null, error: null, duration })
    }
  }

  async function record() {
    setError(null)
    try { setSeconds(0); setRecording(await startRecording()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not record.') }
  }

  const finishRecording = useCallback(async () => {
    const active = recorder.current
    if (!active) return
    recorder.current = null
    setRecording(null)
    const file = await active.stop()
    if (file.size > 0) void upload({ key: crypto.randomUUID(), name: 'Voice note', file, done: null, error: null, duration: seconds })
    // upload() is recreated each render but only depends on the channel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seconds])

  useEffect(() => {
    if (!recording) return
    const t = setTimeout(() => { if (seconds >= MAX_VOICE_SECONDS) void finishRecording(); else setSeconds(seconds + 1) }, 1000)
    return () => clearTimeout(t)
  }, [recording, seconds, finishRecording])

  const busy = uploads.some((u) => !u.done)
  const ready = editing ? draft.trim().length > 0 : (draft.trim().length > 0 || uploads.length > 0) && !busy

  async function submit() {
    if (!ready || recording) return
    const body = draft.trim()
    if (editing) {
      if (await onSaveEdit(editing.id, body)) onCancelEdit()
      return
    }
    onSend({ body, replyTo: replyTo?.id, mentions: mentionedIds(body, mentionable), attachmentIds: uploads.map((u) => u.done!.id) })
    setDraft('')
    setUploads([])
    setEmoji(false)
    pinged.current = 0
    onCancelReply()
  }

  function insert(text: string, from = input.current?.selectionStart ?? draft.length, to = input.current?.selectionEnd ?? from) {
    const next = (draft.slice(0, from) + text + draft.slice(to)).slice(0, MAX_BODY)
    setDraft(next)
    const at = from + text.length
    setCursor(at)
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(at, at) })
  }

  const asking = editing ? null : mentionQuery(draft, cursor)
  const suggestions = asking ? mentionable.filter((p) => p.name.toLowerCase().includes(asking.query)).slice(0, 5) : []
  const quote = editing ?? replyTo

  return (
    <div className="border-t shrink-0 p-2 space-y-2" style={{ borderColor: 'var(--border)', background: 'var(--navy-800)' }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); if (!editing) void add([...e.dataTransfer.files]) }}>
      {error && <p role="alert" className="text-xs px-1" style={{ color: 'var(--chip-red-fg)' }}>{error}</p>}
      {quote && (
        <div className="flex items-center gap-2 rounded-lg border-l-4 pl-2" style={{ borderColor: accent, background: 'var(--surface-1)' }}>
          <div className="min-w-0 flex-1 py-1">
            <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{editing ? 'Editing your message' : `Replying to ${quote.mine ? 'yourself' : quote.sender}`}</p>
            <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{quote.body || quote.attachments[0]?.name}</p>
          </div>
          <button type="button" onClick={editing ? onCancelEdit : onCancelReply} aria-label="Cancel" className="w-11 h-11 flex items-center justify-center" style={{ color: 'var(--text-secondary)' }}><X className="w-4 h-4" /></button>
        </div>
      )}
      {uploads.length > 0 && !editing && (
        <ul className="flex flex-wrap gap-2">
          {uploads.map((u) => (
            <li key={u.key} className="flex items-center gap-1 rounded-lg pl-3 max-w-full text-xs" style={{ background: 'var(--surface-2)', color: 'var(--text-primary)' }}>
              <span className="truncate max-w-40">{u.name}</span>
              {u.error ? (
                <button type="button" onClick={() => void upload(u)} className="min-h-11 px-1 underline" style={{ color: 'var(--chip-red-fg)' }} title={u.error}>Retry</button>
              ) : <span style={{ color: 'var(--text-muted)' }}>{u.done ? 'ready' : 'uploading…'}</span>}
              <button type="button" onClick={() => setUploads((x) => x.filter((y) => y.key !== u.key))} aria-label={`Remove ${u.name}`} className="w-11 h-11 flex items-center justify-center"><X className="w-3.5 h-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
      {uploads.find((u) => u.error) && <p role="alert" className="text-xs px-1" style={{ color: 'var(--chip-red-fg)' }}>{uploads.find((u) => u.error)!.error}</p>}
      {suggestions.length > 0 && (
        <ul aria-label="Mention someone" className="rounded-lg border" style={{ borderColor: 'var(--border-hover)' }}>
          {suggestions.map((p) => (
            <li key={p.userId}>
              <button type="button" onClick={() => insert(`@${p.name} `, asking!.start, cursor)} className="w-full text-left px-3 min-h-11 text-sm hover:bg-[var(--surface-hover)]" style={{ color: 'var(--text-primary)' }}>@{p.name}</button>
            </li>
          ))}
        </ul>
      )}
      {emoji && <EmojiPicker onClose={() => setEmoji(false)} onPick={(e) => insert(e)} />}

      {recording ? (
        <div className="flex items-center gap-3 min-h-12">
          <span className="w-3 h-3 rounded-full animate-pulse" style={{ background: 'var(--danger)' }} aria-hidden />
          <span className="flex-1 text-sm" role="timer" style={{ color: 'var(--text-primary)' }}>Recording {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
          <Button variant="ghost" onClick={() => { recording.cancel(); setRecording(null) }}>Cancel</Button>
          <Button onClick={() => void finishRecording()}><Square className="w-4 h-4" aria-hidden /> Done</Button>
        </div>
      ) : (
        <form className="flex items-end gap-1" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <Tool label="Emoji" onClick={() => setEmoji((v) => !v)} pressed={emoji}><Smile className="w-5 h-5" /></Tool>
          {!editing && (
            <>
              <input ref={picker} type="file" multiple hidden
                accept="image/jpeg,image/png,image/webp,image/gif,.pdf,.docx,.xlsx,.pptx,.txt,.csv"
                onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = '' }} />
              <Tool label="Attach photos or files" onClick={() => picker.current?.click()}><Paperclip className="w-5 h-5" /></Tool>
            </>
          )}
          <textarea ref={input} value={draft} maxLength={MAX_BODY} rows={Math.min(5, draft.split('\n').length)} aria-label="Message" placeholder={placeholder}
            onChange={(e) => { setDraft(e.target.value); setCursor(e.target.selectionStart); if (!editing) ping(e.target.value.trim().length > 0) }}
            onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
            onPaste={(e) => { const files = [...e.clipboardData.files]; if (files.length && !editing) { e.preventDefault(); void add(files) } }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { if (editing) onCancelEdit(); else onCancelReply(); setEmoji(false) }
              // Enter sends on a keyboard; on a phone it makes a new line.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); void submit() }
            }}
            className="flex-1 min-w-0 resize-none rounded-2xl px-3 py-3 text-base md:text-sm border focus:outline-none focus-visible:ring-2"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--border)', color: 'var(--text-primary)' }} />
          {!editing && !draft.trim() && uploads.length === 0
            ? <Tool label="Record a voice note" onClick={() => void record()}><Mic className="w-5 h-5" /></Tool>
            : (
              <button type="submit" disabled={!ready} aria-label={editing ? 'Save changes' : 'Send'} className="w-12 h-12 shrink-0 rounded-full flex items-center justify-center text-white disabled:opacity-50" style={{ background: accent }}>
                {editing ? <Check className="w-5 h-5" /> : <Send className="w-4 h-4" />}
              </button>
            )}
        </form>
      )}
    </div>
  )
}

function Tool({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={pressed}
      className="w-11 h-12 shrink-0 flex items-center justify-center rounded-lg hover:bg-[var(--surface-hover)]" style={{ color: 'var(--text-secondary)' }}>
      {children}
    </button>
  )
}
