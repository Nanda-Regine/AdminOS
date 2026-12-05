import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import * as Haptics from 'expo-haptics'
import { api, errorMessage } from '@/lib/api'
import { time, shortDate } from '@/lib/format'
import { useScreenActive } from '@/hooks/useScreenActive'
import { MAX_BODY, REACTIONS, mergeMessages, newClientId, type ChannelDetail, type Message, type MessagePage } from '@/lib/hub'
import { Screen, ErrorState, Loading, C } from '@/components/ui'

const POLL_MS = 5_000

/** A message still on its way (or stuck): the clientId makes retrying safe. */
interface Pending { clientId: string; body: string; failed: string | null }

export default function ChatThreadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  // Keyed so that opening another chat from a notification starts clean.
  return <Thread key={id} id={id} />
}

function Thread({ id }: { id: string }) {
  const base = `/api/hub/channels/${id}`
  const qc = useQueryClient()
  const active = useScreenActive()
  const detail = useQuery({ queryKey: ['hub-detail', id], queryFn: () => api.get<ChannelDetail>(base), enabled: active })
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [hasOlder, setHasOlder] = useState(false)
  const [pending, setPending] = useState<Pending[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const cursor = useRef<string | null>(null)
  const unseen = useRef(true)
  const syncing = useRef(false)
  const loadingOlder = useRef(false)

  const sync = useCallback(async () => {
    if (syncing.current) return
    syncing.current = true
    try {
      let more = true
      while (more) {
        const since = cursor.current
        const page = await api.get<MessagePage>(`${base}/messages${since ? `?since=${encodeURIComponent(since)}` : ''}`)
        cursor.current = page.cursor
        more = page.more
        if (!since) setHasOlder(page.hasOlder)
        setMessages((now) => {
          // The poll overlaps by a few seconds, so only a message not yet on screen counts as news.
          if (page.messages.some((m) => !m.mine && !now?.some((x) => x.id === m.id))) unseen.current = true
          return mergeMessages(now ?? [], page.messages)
        })
        setPending((now) => now.filter((p) => !page.messages.some((m) => m.clientId === p.clientId)))
      }
      setError(null)
    } catch (e) {
      setError(e)
    } finally {
      syncing.current = false
    }
  }, [base])

  useEffect(() => {
    if (!active) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      await sync()
      if (!stopped) timer = setTimeout(tick, POLL_MS)
    }
    void tick()
    return () => { stopped = true; clearTimeout(timer) }
  }, [active, sync])

  useEffect(() => {
    if (!active || !messages || !unseen.current) return
    unseen.current = false
    api.patch(base, { read: true })
      .then(() => qc.invalidateQueries({ queryKey: ['hub'] }))
      .catch(() => { unseen.current = true })
  }, [active, messages, base, qc])

  async function transmit(p: Pending) {
    setPending((now) => [...now.filter((x) => x.clientId !== p.clientId), { ...p, failed: null }])
    try {
      const sent = await api.post<Message>(`${base}/messages`, { body: p.body, clientId: p.clientId })
      setMessages((now) => mergeMessages(now ?? [], [sent]))
      setPending((now) => now.filter((x) => x.clientId !== p.clientId))
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined)
      void qc.invalidateQueries({ queryKey: ['hub'] })
    } catch (e) {
      setPending((now) => now.map((x) => (x.clientId === p.clientId ? { ...x, failed: errorMessage(e) } : x)))
    }
  }

  function submit() {
    const body = text.trim()
    if (!body) return
    setText('')
    void transmit({ clientId: newClientId(), body, failed: null })
  }

  async function loadOlder() {
    const first = messages?.[0]
    if (!hasOlder || !first || loadingOlder.current) return
    loadingOlder.current = true
    try {
      const page = await api.get<MessagePage>(`${base}/messages?before=${encodeURIComponent(first.createdAt)}`)
      setMessages((now) => mergeMessages(now ?? [], page.messages))
      setHasOlder(page.hasOlder)
    } catch (e) {
      setError(e)
    } finally {
      loadingOlder.current = false
    }
  }

  async function act(run: () => Promise<unknown>) {
    setSelected(null)
    try {
      await run()
      await sync()
    } catch (e) {
      Alert.alert('That did not work', errorMessage(e))
    }
  }

  const react = (m: Message, emoji: string) => {
    const mine = m.reactions.some((r) => r.emoji === emoji && r.mine)
    void act(() => api.patch(`/api/hub/messages/${m.id}`, { emoji, on: !mine }))
  }

  const confirmDelete = (m: Message) => Alert.alert('Delete this message?', 'It disappears for everyone in this chat.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void act(() => api.del(`/api/hub/messages/${m.id}`)) },
  ])

  const d = detail.data
  const subtitle = !d ? undefined
    : d.kind === 'direct' ? 'Only the two of you can read this'
    : d.kind === 'team' ? `${d.members.length} people`
    : 'Everyone in the business'
  // Inverted list: newest first in data, shown at the bottom.
  const rows = [...(messages ?? [])].reverse()

  return (
    <Screen
      title={d?.title ?? 'Chat'}
      subtitle={subtitle}
      back
      scroll={false}
      padded={false}
      right={d ? (
        <Pressable onPress={() => router.push(`/hub/${id}/info` as never)} accessibilityRole="button" accessibilityLabel="Chat settings" hitSlop={8} className="w-11 h-11 items-center justify-center">
          <Ionicons name="ellipsis-horizontal-circle-outline" size={24} color="#fff" />
        </Pressable>
      ) : undefined}
    >
      {messages === null ? (error ? <ErrorState error={error} onRetry={() => void sync()} /> : <Loading />) : (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1">
          {error ? <Text className="text-amber-300 text-xs px-4 py-1" accessibilityLiveRegion="polite">{errorMessage(error)}</Text> : null}
          {rows.length === 0 && pending.length === 0 ? (
            <View className="flex-1 items-center justify-center">
              <Text className="text-slate-500">{d?.canPost === false ? 'No announcements yet.' : 'No messages yet. Say hello.'}</Text>
            </View>
          ) : (
            <FlatList
              inverted
              data={rows}
              keyExtractor={(m) => m.id}
              contentContainerClassName="px-4 py-2 gap-2"
              keyboardShouldPersistTaps="handled"
              onEndReached={() => void loadOlder()}
              onEndReachedThreshold={0.3}
              ListHeaderComponent={pending.length ? (
                <View className="gap-2">
                  {pending.map((p) => (
                    <View key={p.clientId} className="items-end">
                      <View className="max-w-[85%] rounded-2xl px-3.5 py-2.5 bg-brand opacity-60"><Text className="text-white leading-5">{p.body}</Text></View>
                      {p.failed ? (
                        <View className="flex-row items-center gap-3 mt-1">
                          <Text className="text-red-300 text-xs flex-shrink">{p.failed}</Text>
                          <Pressable onPress={() => void transmit(p)} accessibilityRole="button" hitSlop={12}><Text className="text-white text-xs font-bold">Retry</Text></Pressable>
                          <Pressable onPress={() => { setText((t) => t || p.body); setPending((now) => now.filter((x) => x.clientId !== p.clientId)) }} accessibilityRole="button" hitSlop={12}><Text className="text-slate-300 text-xs">Edit</Text></Pressable>
                        </View>
                      ) : <Text className="text-slate-500 text-[10px] mt-0.5">Sending…</Text>}
                    </View>
                  ))}
                </View>
              ) : null}
              renderItem={({ item: m, index }) => {
                const older = rows[index + 1]
                const newDay = !older || shortDate(older.createdAt) !== shortDate(m.createdAt)
                return (
                  <View>
                    {newDay && <Text className="text-slate-500 text-xs text-center my-2">{shortDate(m.createdAt)}</Text>}
                    <View className={m.mine ? 'items-end' : 'items-start'}>
                      <Pressable
                        onLongPress={() => !m.deleted && setSelected(m.id)}
                        onPress={() => setSelected(null)}
                        accessibilityHint={m.deleted ? undefined : 'Long press to react or delete'}
                        accessibilityActions={m.deleted ? [] : [{ name: 'longpress', label: 'React or delete' }]}
                        onAccessibilityAction={() => setSelected(m.id)}
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 ${m.mine ? 'bg-brand' : 'bg-white/10'}`}
                      >
                        {!m.mine && d?.kind !== 'direct' ? <Text className="text-amber-200 text-xs font-semibold mb-0.5">{m.sender}</Text> : null}
                        <Text className={`text-white leading-5 ${m.deleted ? 'italic opacity-70' : ''}`}>{m.deleted ? 'Message deleted' : m.body}</Text>
                        <Text className={`text-[10px] mt-1 self-end ${m.mine ? 'text-white/80' : 'text-slate-400'}`}>{time(m.createdAt)}</Text>
                      </Pressable>
                      {selected === m.id && (
                        <View className="flex-row flex-wrap bg-white/10 rounded-2xl p-1 mt-1">
                          {REACTIONS.map((emoji) => (
                            <Pressable key={emoji} onPress={() => react(m, emoji)} accessibilityRole="button" accessibilityLabel={`React ${emoji}`} className="w-11 h-11 items-center justify-center">
                              <Text className="text-xl">{emoji}</Text>
                            </Pressable>
                          ))}
                          {m.canDelete && (
                            <Pressable onPress={() => confirmDelete(m)} accessibilityRole="button" accessibilityLabel="Delete message" className="w-11 h-11 items-center justify-center">
                              <Ionicons name="trash-outline" size={20} color={C.danger} />
                            </Pressable>
                          )}
                        </View>
                      )}
                      {m.reactions.length > 0 && (
                        <View className="flex-row flex-wrap gap-1 mt-1">
                          {m.reactions.map((r) => (
                            <Pressable key={r.emoji} onPress={() => react(m, r.emoji)} accessibilityRole="button" accessibilityState={{ selected: r.mine }} accessibilityLabel={`${r.emoji} ${r.count}`} hitSlop={8}
                              className={`rounded-full px-2.5 py-1 border ${r.mine ? 'border-brand bg-brand/20' : 'border-white/15 bg-white/5'}`}>
                              <Text className="text-white text-xs">{r.emoji} {r.count}</Text>
                            </Pressable>
                          ))}
                        </View>
                      )}
                    </View>
                  </View>
                )
              }}
            />
          )}
          {d?.canPost ? (
            <View className="flex-row items-end gap-2 px-4 py-3 border-t border-white/10">
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder={d.kind === 'announcement' ? 'Write an announcement…' : 'Write a message…'}
                placeholderTextColor={C.dim}
                multiline
                maxLength={MAX_BODY}
                accessibilityLabel="Message"
                className="flex-1 bg-white/10 rounded-2xl px-4 py-3 text-white max-h-32"
              />
              <Pressable onPress={submit} disabled={!text.trim()} accessibilityRole="button" accessibilityLabel="Send"
                className={`w-11 h-11 rounded-full items-center justify-center ${text.trim() ? 'bg-brand' : 'bg-white/10'}`}>
                <Ionicons name="send" size={18} color="#fff" />
              </Pressable>
            </View>
          ) : d ? (
            <Text className="text-slate-500 text-xs text-center px-4 py-3 border-t border-white/10">Only people who publish announcements can post here. Long press to react.</Text>
          ) : null}
        </KeyboardAvoidingView>
      )}
    </Screen>
  )
}
