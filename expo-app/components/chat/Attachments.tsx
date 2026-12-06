import { useState } from 'react'
import { ActivityIndicator, Alert, Image, Linking, Modal, Pressable, Text, View } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio'
import { Ionicons } from '@expo/vector-icons'
import { api, errorMessage } from '@/lib/api'
import { formatBytes, type Attachment } from '@/lib/hub'

const signed = (id: string) => api.get<{ url: string }>(`/api/hub/attachments/${id}?json=1`).then((r) => r.url)

/** Signed links last five minutes; fetch a fresh one a little before that. Never written to disk. */
const useSignedUrl = (id: string, enabled = true) =>
  useQuery({ queryKey: ['hub-file', id], queryFn: () => signed(id), staleTime: 4 * 60_000, gcTime: 4 * 60_000, enabled })

export function AttachmentView({ file }: { file: Attachment }) {
  if (file.kind === 'image') return <Photo file={file} />
  if (file.kind === 'audio') return <Voice file={file} />
  return <Document file={file} />
}

function Photo({ file }: { file: Attachment }) {
  const q = useSignedUrl(file.id)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Pressable onPress={() => (q.data ? setOpen(true) : void q.refetch())} accessibilityRole="imagebutton" accessibilityLabel={`Photo ${file.name}`}
        className="w-56 h-44 rounded-xl overflow-hidden bg-black/30 items-center justify-center mb-1">
        {q.data ? <Image source={{ uri: q.data }} style={{ width: '100%', height: '100%' }} resizeMode="cover" onError={() => void q.refetch()} />
          : q.error ? <Text className="text-white text-xs">Tap to load</Text> : <ActivityIndicator color="#fff" />}
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View className="flex-1 bg-black">
          {q.data ? <Image source={{ uri: q.data }} style={{ flex: 1 }} resizeMode="contain" /> : null}
          <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close photo" className="absolute top-12 right-4 w-11 h-11 rounded-full bg-white/20 items-center justify-center">
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
        </View>
      </Modal>
    </>
  )
}

function Voice({ file }: { file: Attachment }) {
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  // The player is only created once the note is first played, to save data.
  if (url) return <Player url={url} seconds={file.duration} />
  return (
    <PlayRow
      loading={loading}
      playing={false}
      label={clockText(file.duration ?? 0)}
      onPress={() => {
        setLoading(true)
        signed(file.id).then(setUrl).catch((e) => Alert.alert('Could not play', errorMessage(e))).finally(() => setLoading(false))
      }}
    />
  )
}

function Player({ url, seconds }: { url: string; seconds: number | null }) {
  const player = useAudioPlayer(url)
  const status = useAudioPlayerStatus(player)
  const [started, setStarted] = useState(false)
  if (!started && status.isLoaded) {
    setStarted(true)
    void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => undefined)
    player.play()
  }
  const total = status.duration || seconds || 0
  return (
    <PlayRow
      loading={!status.isLoaded}
      playing={status.playing}
      label={`${clockText(status.currentTime)} / ${clockText(total)}`}
      onPress={() => {
        if (status.playing) return player.pause()
        if (total && status.currentTime >= total - 0.2) void player.seekTo(0)
        player.play()
      }}
    />
  )
}

function PlayRow({ loading, playing, label, onPress }: { loading: boolean; playing: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={playing ? 'Pause voice note' : 'Play voice note'} className="flex-row items-center gap-3 bg-black/20 rounded-xl px-3 py-2 mb-1 w-52">
      {loading ? <ActivityIndicator color="#fff" /> : <Ionicons name={playing ? 'pause' : 'play'} size={22} color="#fff" />}
      <Text className="text-white text-sm">🎤 {label}</Text>
    </Pressable>
  )
}

function Document({ file }: { file: Attachment }) {
  const [busy, setBusy] = useState(false)
  async function open() {
    setBusy(true)
    try { await Linking.openURL(await signed(file.id)) }
    catch (e) { Alert.alert('Could not open', errorMessage(e)) }
    finally { setBusy(false) }
  }
  return (
    <Pressable onPress={() => void open()} accessibilityRole="button" accessibilityLabel={`Open ${file.name}`} className="flex-row items-center gap-2 bg-black/20 rounded-xl px-3 py-2.5 mb-1 max-w-64">
      {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="document-text-outline" size={22} color="#fff" />}
      <View className="flex-shrink">
        <Text className="text-white text-sm" numberOfLines={1}>{file.name}</Text>
        <Text className="text-white/70 text-[11px]">{formatBytes(file.size)}</Text>
      </View>
    </Pressable>
  )
}

export const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
