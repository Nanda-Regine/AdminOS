import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import * as ImagePicker from 'expo-image-picker'
import * as DocumentPicker from 'expo-document-picker'
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio'
import { Ionicons } from '@expo/vector-icons'
import { api, errorMessage } from '@/lib/api'
import {
  EMOJI, MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, MAX_BODY, MAX_VOICE_SECONDS,
  mentionQuery, mentionedIds, newClientId, type Attachment, type Message,
} from '@/lib/hub'
import { useColours } from '@/store/chatLook'
import { C } from '@/components/ui'
import { clockText } from './Attachments'

export interface Outgoing { body: string; replyTo?: string; mentions: string[]; attachmentIds: string[] }

interface PickedFile { uri: string; name: string; type: string; size?: number; duration?: number }
interface Upload { key: string; file: PickedFile; done: Attachment | null; error: string | null }

export function Composer({ channelId, placeholder, mentionable, replyTo, editing, restore, onCancelReply, onCancelEdit, onSend, onSaveEdit }: {
  channelId: string; placeholder: string; mentionable: { userId: string; name: string }[]
  replyTo: Message | null; editing: Message | null
  restore: { text: string; n: number } | null
  onCancelReply: () => void; onCancelEdit: () => void
  onSend: (m: Outgoing) => void
  onSaveEdit: (id: string, body: string) => Promise<boolean>
}) {
  const base = `/api/hub/channels/${channelId}`
  const c = useColours()
  const [text, setText] = useState('')
  const [uploads, setUploads] = useState<Upload[]>([])
  const [panel, setPanel] = useState<'emoji' | 'attach' | null>(null)
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY)
  const pinged = useRef(0)
  const saved = useRef('')

  const editingId = editing?.id ?? null
  useEffect(() => {
    if (!editing) return
    setText((t) => { saved.current = t; return editing.body })
    return () => setText(saved.current)
    // Only when a different message is being edited, not when polling refreshes it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId])
  useEffect(() => { if (restore) setText((t) => t || restore.text) }, [restore])

  const ping = useCallback((typing: boolean) => {
    if (typing && Date.now() - pinged.current < 4_000) return
    if (!typing && pinged.current === 0) return
    pinged.current = typing ? Date.now() : 0
    void api.patch(base, { typing }).catch(() => undefined)
  }, [base])
  useEffect(() => () => ping(false), [ping])

  async function upload(item: Upload) {
    setUploads((u) => [...u.filter((x) => x.key !== item.key), { ...item, error: null }])
    try {
      const form = new FormData()
      // React Native's FormData accepts a { uri, name, type } file descriptor.
      form.append('file', { uri: item.file.uri, name: item.file.name, type: item.file.type } as unknown as Blob)
      form.append('name', item.file.name)
      if (item.file.duration !== undefined) form.append('duration', String(item.file.duration))
      const done = await api.upload<Attachment>(`${base}/attachments`, form)
      setUploads((u) => u.map((x) => (x.key === item.key ? { ...x, done } : x)))
    } catch (e) {
      setUploads((u) => u.map((x) => (x.key === item.key ? { ...x, error: errorMessage(e) } : x)))
    }
  }

  function add(files: PickedFile[]) {
    setPanel(null)
    const room = MAX_ATTACHMENTS - uploads.length
    if (files.length > room) Alert.alert('Too many files', `Send up to ${MAX_ATTACHMENTS} files at a time.`)
    for (const file of files.slice(0, Math.max(0, room))) {
      if (file.size && file.size > MAX_ATTACHMENT_BYTES) { Alert.alert('Too large', `${file.name} is over 8 MB.`); continue }
      void upload({ key: newClientId(), file, done: null, error: null })
    }
  }

  const fromImage = (a: ImagePicker.ImagePickerAsset, i: number): PickedFile => ({
    uri: a.uri, name: a.fileName ?? `photo-${Date.now()}-${i}.jpg`, type: a.mimeType ?? 'image/jpeg', size: a.fileSize,
  })

  async function pickPhotos() {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: MAX_ATTACHMENTS, quality: 0.6, exif: false })
    if (!r.canceled) add(r.assets.map(fromImage))
  }
  async function takePhoto() {
    const perm = await ImagePicker.requestCameraPermissionsAsync()
    if (!perm.granted) return Alert.alert('Camera not allowed', 'Allow camera access in your phone’s settings to send a photo.')
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.5, exif: false })
    if (!r.canceled) add(r.assets.map(fromImage))
  }
  async function pickDocuments() {
    const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true })
    if (!r.canceled) add(r.assets.map((a) => ({ uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream', size: a.size })))
  }
  const guard = (fn: () => Promise<unknown>) => () => { fn().catch((e) => Alert.alert('That did not work', errorMessage(e))) }

  async function startVoice() {
    const perm = await requestRecordingPermissionsAsync()
    if (!perm.granted) return Alert.alert('Microphone not allowed', 'Allow the microphone in your phone’s settings to record voice notes.')
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
    await recorder.prepareToRecordAsync()
    recorder.record()
    setSeconds(0)
    setPanel(null)
    setRecording(true)
  }

  async function stopVoice(keep: boolean) {
    setRecording(false)
    await recorder.stop()
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
    if (keep && recorder.uri) {
      void upload({ key: newClientId(), file: { uri: recorder.uri, name: 'voice-note.m4a', type: 'audio/mp4', duration: seconds }, done: null, error: null })
    }
  }

  useEffect(() => {
    if (!recording) return
    const t = setTimeout(() => {
      if (seconds >= MAX_VOICE_SECONDS) guard(() => stopVoice(true))()
      else setSeconds(seconds + 1)
    }, 1000)
    return () => clearTimeout(t)
    // stopVoice is recreated every render; the timer only follows the clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, seconds])

  const busy = uploads.some((u) => !u.done)
  const ready = editing ? text.trim().length > 0 : (text.trim().length > 0 || uploads.length > 0) && !busy

  async function submit() {
    if (!ready) return
    const body = text.trim()
    if (editing) {
      if (await onSaveEdit(editing.id, body)) onCancelEdit()
      return
    }
    onSend({ body, replyTo: replyTo?.id, mentions: mentionedIds(body, mentionable), attachmentIds: uploads.map((u) => u.done!.id) })
    setText('')
    setUploads([])
    setPanel(null)
    pinged.current = 0
    onCancelReply()
  }

  const asking = editing ? null : mentionQuery(text)
  const suggestions = asking ? mentionable.filter((p) => p.name.toLowerCase().includes(asking.query)).slice(0, 4) : []
  const quote = editing ?? replyTo

  return (
    <View className="border-t border-white/10 px-2 py-2 gap-2 bg-navy-900">
      {quote ? (
        <View className="flex-row items-center bg-white/5 rounded-lg pl-3 border-l-4" style={{ borderColor: c.accent }}>
          <View className="flex-1 py-1.5">
            <Text className="text-white text-xs font-semibold">{editing ? 'Editing your message' : `Replying to ${quote.mine ? 'yourself' : quote.sender}`}</Text>
            <Text className="text-slate-400 text-xs" numberOfLines={1}>{quote.body || quote.attachments[0]?.name}</Text>
          </View>
          <Round icon="close" label="Cancel" onPress={editing ? onCancelEdit : onCancelReply} />
        </View>
      ) : null}

      {uploads.length > 0 && !editing ? (
        <View className="flex-row flex-wrap gap-2">
          {uploads.map((u) => (
            <View key={u.key} className="flex-row items-center bg-white/10 rounded-lg pl-3 max-w-full">
              <Text className="text-white text-xs max-w-36" numberOfLines={1}>{u.file.duration !== undefined ? `Voice note ${clockText(u.file.duration)}` : u.file.name}</Text>
              {u.error ? (
                <Pressable onPress={() => { Alert.alert('Upload failed', u.error!, [{ text: 'Cancel', style: 'cancel' }, { text: 'Retry', onPress: () => void upload(u) }]) }} accessibilityRole="button" hitSlop={8}><Text className="text-red-300 text-xs ml-2">Failed</Text></Pressable>
              ) : <Text className="text-slate-400 text-xs ml-2">{u.done ? '✓' : '…'}</Text>}
              <Round icon="close" label={`Remove ${u.file.name}`} onPress={() => setUploads((x) => x.filter((y) => y.key !== u.key))} />
            </View>
          ))}
        </View>
      ) : null}

      {suggestions.map((p) => (
        <Pressable key={p.userId} onPress={() => setText(`${text.slice(0, asking!.start)}@${p.name} `)} accessibilityRole="button" className="bg-white/5 rounded-lg px-3 py-3">
          <Text className="text-white">@{p.name}</Text>
        </Pressable>
      ))}

      {panel === 'attach' ? (
        <View className="flex-row justify-around bg-white/5 rounded-xl py-2">
          <Choice icon="images-outline" label="Photos" onPress={guard(pickPhotos)} />
          <Choice icon="camera-outline" label="Camera" onPress={guard(takePhoto)} />
          <Choice icon="document-attach-outline" label="File" onPress={guard(pickDocuments)} />
        </View>
      ) : null}
      {panel === 'emoji' ? (
        <ScrollView className="max-h-44 bg-white/5 rounded-xl" keyboardShouldPersistTaps="handled" nestedScrollEnabled contentContainerClassName="flex-row flex-wrap p-1">
          {EMOJI.map((e) => (
            <Pressable key={e} onPress={() => setText((t) => (t + e).slice(0, MAX_BODY))} accessibilityRole="button" accessibilityLabel={e} className="w-11 h-11 items-center justify-center">
              <Text className="text-2xl">{e}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {recording ? (
        <View className="flex-row items-center gap-3">
          <View className="w-3 h-3 rounded-full bg-red-500" />
          <Text className="text-white flex-1" accessibilityLiveRegion="polite">Recording {clockText(seconds)}</Text>
          <Round icon="trash-outline" label="Discard recording" onPress={guard(() => stopVoice(false))} />
          <Pressable onPress={guard(() => stopVoice(true))} accessibilityRole="button" accessibilityLabel="Finish recording" className="w-11 h-11 rounded-full items-center justify-center" style={{ backgroundColor: c.accent }}>
            <Ionicons name="checkmark" size={22} color="#fff" />
          </Pressable>
        </View>
      ) : (
        <View className="flex-row items-end gap-1">
          <Round icon="happy-outline" label="Emoji" onPress={() => setPanel(panel === 'emoji' ? null : 'emoji')} />
          {!editing ? <Round icon="attach" label="Attach" onPress={() => setPanel(panel === 'attach' ? null : 'attach')} /> : null}
          <TextInput
            value={text}
            onChangeText={(t) => { setText(t); if (!editing) ping(t.trim().length > 0) }}
            onFocus={() => setPanel(null)}
            placeholder={placeholder}
            placeholderTextColor={C.dim}
            multiline
            maxLength={MAX_BODY}
            accessibilityLabel="Message"
            className="flex-1 bg-white/10 rounded-2xl px-4 py-3 text-white max-h-32"
          />
          {!editing && !text.trim() && uploads.length === 0 ? (
            <Round icon="mic-outline" label="Record a voice note" onPress={guard(startVoice)} />
          ) : (
            <Pressable onPress={() => void submit()} disabled={!ready} accessibilityRole="button" accessibilityLabel={editing ? 'Save changes' : 'Send'}
              className={`w-11 h-11 rounded-full items-center justify-center ${ready ? '' : 'opacity-50'}`} style={{ backgroundColor: c.accent }}>
              <Ionicons name={editing ? 'checkmark' : 'send'} size={18} color="#fff" />
            </Pressable>
          )}
        </View>
      )}
    </View>
  )
}

function Round({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} className="w-11 h-11 items-center justify-center">
      <Ionicons name={icon} size={23} color={C.muted} />
    </Pressable>
  )
}

function Choice({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" className="items-center px-4 py-1">
      <Ionicons name={icon} size={26} color="#fff" />
      <Text className="text-slate-300 text-xs mt-1">{label}</Text>
    </Pressable>
  )
}
