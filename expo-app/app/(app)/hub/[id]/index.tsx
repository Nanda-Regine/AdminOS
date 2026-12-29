import { useCallback, useEffect, useRef, useState } from 'react'
import { useHubLive, useLiveRefresh } from '@/lib/hubLive'
import { Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import * as Haptics from 'expo-haptics'
import { api, errorMessage } from '@/lib/api'
import { shortDate } from '@/lib/format'
import { useScreenActive } from '@/hooks/useScreenActive'
import { mergeMessages, newClientId, typingLabel, type ChannelDetail, type Message, type MessagePage, type Read } from '@/lib/hub'
import { useColours } from '@/store/chatLook'
import { Screen, ErrorState, Loading } from '@/components/ui'
import { MessageBubble, type BubbleActions } from '@/components/chat/MessageBubble'
import { Composer, type Outgoing } from '@/components/chat/Composer'

const POLL_MS = 4_000
/** With the live socket up, polling is only a safety net. */
const LIVE_POLL_MS = 30_000

/** A message still on its way (or stuck): the clientId makes retrying safe. */
interface Pending extends Outgoing { clientId: string; failed: string | null }

export default function ChatThreadScreen() {
  const { id, m } = useLocalSearchParams<{ id: string; m?: string }>()
  // Keyed so that opening another chat from a notification starts clean.
  return <Thread key={`${id}:${m ?? ''}`} id={id} focusId={m ?? null} />
}

function Thread({ id, focusId }: { id: string; focusId: string | null }) {
  const base = `/api/hub/channels/${id}`
  const qc = useQueryClient()
  const colours = useColours()
  const active = useScreenActive()
  const detail = useQuery({ queryKey: ['hub-detail', id], queryFn: () => api.get<ChannelDetail>(base), enabled: active, refetchInterval: active ? 30_000 : false })
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [hasOlder, setHasOlder] = useState(false)
  const [pending, setPending] = useState<Pending[]>([])
  const [typing, setTyping] = useState<string[]>([])
  const [reads, setReads] = useState<Read[]>([])
  const [error, setError] = useState<unknown>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [restore, setRestore] = useState<{ text: string; n: number } | null>(null)
  const [highlight, setHighlight] = useState<string | null>(focusId)
  const cursor = useRef<string | null>(null)
  const unseen = useRef(true)
  const known = useRef<Set<string> | null>(null)
  const syncing = useRef(false)
  const loadingOlder = useRef(false)
  const list = useRef<FlatList<Message>>(null)
  const seek = useRef<{ id: string; tries: number } | null>(focusId ? { id: focusId, tries: 0 } : null)

  const absorb = useCallback((incoming: Message[], live: boolean) => {
    if (known.current === null) known.current = new Set()
    else if (live && incoming.some((x) => !x.mine && !known.current!.has(x.id))) unseen.current = true
    for (const x of incoming) known.current.add(x.id)
    setMessages((now) => mergeMessages(now ?? [], incoming))
  }, [])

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
        absorb(page.messages, since !== null)
        setTyping(page.typing)
        setReads(page.reads)
        setPending((now) => now.filter((p) => !page.messages.some((x) => x.clientId === p.clientId)))
      }
      setError(null)
    } catch (e) {
      setError(e)
    } finally {
      syncing.current = false
    }
  }, [base, absorb])

  const liveUp = useHubLive()
  useLiveRefresh(() => { if (active) { void sync(); void qc.invalidateQueries({ queryKey: ['hub'] }) } }, id)
  useEffect(() => {
    if (!active) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      await sync()
      if (!stopped) timer = setTimeout(tick, liveUp ? LIVE_POLL_MS : POLL_MS)
    }
    void tick()
    return () => { stopped = true; clearTimeout(timer) }
  }, [active, sync, liveUp])

  useEffect(() => {
    if (!active || !messages || !unseen.current) return
    unseen.current = false
    api.patch(base, { read: true })
      .then(() => qc.invalidateQueries({ queryKey: ['hub'] }))
      .catch(() => { unseen.current = true })
  }, [active, messages, base, qc])

  const loadOlder = useCallback(async () => {
    const first = messages?.[0]
    if (!hasOlder || !first || loadingOlder.current) return
    loadingOlder.current = true
    try {
      const page = await api.get<MessagePage>(`${base}/messages?before=${encodeURIComponent(first.createdAt)}`)
      absorb(page.messages, false)
      setHasOlder(page.hasOlder)
    } catch (e) {
      seek.current = null
      setError(e)
    } finally {
      loadingOlder.current = false
    }
  }, [messages, hasOlder, base, absorb])

  // Inverted list: newest first in data, shown at the bottom.
  const rows = [...(messages ?? [])].reverse()

  // Opening a search result or a pin: page back until it is loaded, then scroll to it.
  useEffect(() => {
    const target = seek.current
    if (!target || !messages) return
    const index = [...messages].reverse().findIndex((x) => x.id === target.id)
    if (index >= 0) {
      seek.current = null
      setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.5 }), 150)
      setTimeout(() => setHighlight(null), 2500)
    } else if (hasOlder && target.tries < 20) {
      if (!loadingOlder.current) { target.tries++; void loadOlder() }
    } else {
      seek.current = null
    }
  }, [messages, hasOlder, loadOlder, highlight])

  async function transmit(p: Pending) {
    setPending((now) => [...now.filter((x) => x.clientId !== p.clientId), { ...p, failed: null }])
    try {
      const sent = await api.post<Message>(`${base}/messages`, {
        body: p.body, clientId: p.clientId, replyTo: p.replyTo, mentions: p.mentions, attachmentIds: p.attachmentIds,
      })
      absorb([sent], false)
      setPending((now) => now.filter((x) => x.clientId !== p.clientId))
      if (colours.haptics) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined)
      void qc.invalidateQueries({ queryKey: ['hub'] })
    } catch (e) {
      setPending((now) => now.map((x) => (x.clientId === p.clientId ? { ...x, failed: errorMessage(e) } : x)))
    }
  }

  async function act(run: () => Promise<unknown>): Promise<boolean> {
    try {
      await run()
      await Promise.all([sync(), detail.refetch()])
      return true
    } catch (e) {
      Alert.alert('That did not work', errorMessage(e))
      return false
    }
  }

  const patch = (x: Message, body: unknown) => api.patch(`/api/hub/messages/${x.id}`, body)
  const actions: BubbleActions = {
    react: (x, emoji) => void act(() => patch(x, { emoji, on: !x.reactions.some((r) => r.emoji === emoji && r.mine) })),
    reply: (x) => { setEditing(null); setReplyTo(x) },
    edit: (x) => { setReplyTo(null); setEditing(x) },
    pin: (x) => void act(() => patch(x, { pinned: !x.pinned })),
    remove: (x) => Alert.alert('Delete this message?', 'It disappears for everyone in this chat.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void act(() => api.del(`/api/hub/messages/${x.id}`)) },
    ]),
  }

  const d = detail.data
  const subtitle = typingLabel(typing) || (!d ? undefined
    : d.kind === 'direct' ? 'Only the two of you can read this'
    : d.kind === 'team' ? `${d.members.length} people`
    : 'Everyone in the business')
  const lastMine = rows.find((x) => x.mine && !x.deleted)
  function receiptFor(x: Message): string | null {
    if (x.id !== lastMine?.id || !d || d.kind === 'announcement') return null
    const seen = reads.filter((r) => Date.parse(r.readAt) >= Date.parse(x.createdAt))
    if (seen.length === 0) return 'Sent'
    return d.kind === 'direct' ? 'Seen' : `Seen by ${seen.length}`
  }

  return (
    <Screen
      title={d?.title ?? 'Chat'}
      subtitle={subtitle}
      back
      scroll={false}
      padded={false}
      right={d ? (
        <View className="flex-row">
          <HeaderButton icon="search" label="Search this chat" onPress={() => router.push(`/hub/search?channel=${id}` as never)} />
          <HeaderButton icon="ellipsis-horizontal-circle-outline" label="Chat settings" onPress={() => router.push(`/hub/${id}/info` as never)} />
        </View>
      ) : undefined}
    >
      {messages === null ? (error ? <ErrorState error={error} onRetry={() => void sync()} /> : <Loading />) : (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90} className="flex-1" style={{ backgroundColor: colours.background }}>
          {d && d.pinned.length > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Go to pinned message" className="flex-row items-center gap-2 px-4 py-2.5 bg-white/5"
              onPress={() => { seek.current = { id: d.pinned[0].id, tries: 0 }; setHighlight(d.pinned[0].id); setMessages((x) => (x ? [...x] : x)) }}>
              <Ionicons name="pin" size={14} color="#fff" />
              <Text className="text-white text-xs flex-1" numberOfLines={1}>{d.pinned[0].body || d.pinned[0].attachments[0]?.name}</Text>
              <Text className="text-slate-400 text-xs">{d.pinned.length} pinned</Text>
            </Pressable>
          ) : null}
          {error ? <Text className="text-amber-300 text-xs px-4 py-1" accessibilityLiveRegion="polite">{errorMessage(error)}</Text> : null}
          {rows.length === 0 && pending.length === 0 ? (
            <View className="flex-1 items-center justify-center">
              <Text className="text-slate-400">{d?.canPost === false ? 'No announcements yet.' : 'No messages yet. Say hello 👋'}</Text>
            </View>
          ) : (
            <FlatList
              ref={list}
              inverted
              data={rows}
              keyExtractor={(x) => x.id}
              extraData={[selected, highlight, reads]}
              contentContainerClassName="px-3 py-2 gap-2"
              keyboardShouldPersistTaps="handled"
              onEndReached={() => void loadOlder()}
              onEndReachedThreshold={0.3}
              onScrollToIndexFailed={({ index, averageItemLength }) => {
                list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false })
                setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.5 }), 200)
              }}
              ListHeaderComponent={pending.length ? (
                <View className="gap-2 pt-2">
                  {pending.map((p) => (
                    <View key={p.clientId} className="items-end">
                      <View className="max-w-[85%] rounded-2xl px-3.5 py-2.5 opacity-60" style={{ backgroundColor: colours.accent }}>
                        {p.body ? <Text className="text-white" style={{ fontSize: colours.fontSize }}>{p.body}</Text> : null}
                        {p.attachmentIds.length ? <Text className="text-white text-xs">📎 {p.attachmentIds.length} file{p.attachmentIds.length > 1 ? 's' : ''}</Text> : null}
                      </View>
                      {p.failed ? (
                        <View className="flex-row items-center gap-3 mt-1">
                          <Text className="text-red-300 text-xs flex-shrink">{p.failed}</Text>
                          <Pressable onPress={() => void transmit(p)} accessibilityRole="button" hitSlop={12}><Text className="text-white text-xs font-bold">Retry</Text></Pressable>
                          <Pressable onPress={() => { if (p.body) setRestore({ text: p.body, n: Date.now() }); setPending((now) => now.filter((x) => x.clientId !== p.clientId)) }} accessibilityRole="button" hitSlop={12}>
                            <Text className="text-slate-300 text-xs">{p.body ? 'Edit' : 'Discard'}</Text>
                          </Pressable>
                        </View>
                      ) : <Text className="text-slate-400 text-[10px] mt-0.5">Sending…</Text>}
                    </View>
                  ))}
                </View>
              ) : null}
              renderItem={({ item: x, index }) => {
                const older = rows[index + 1]
                const newDay = !older || shortDate(older.createdAt) !== shortDate(x.createdAt)
                return (
                  <View>
                    {newDay ? <Text className="text-slate-300 text-xs text-center my-2">{shortDate(x.createdAt)}</Text> : null}
                    <MessageBubble message={x} showSender={d?.kind !== 'direct'} selected={selected === x.id} onSelect={setSelected}
                      canPost={d?.canPost ?? false} canPin={d?.canPin ?? false} highlight={highlight === x.id} receipt={receiptFor(x)} actions={actions} />
                  </View>
                )
              }}
            />
          )}
          {d?.canPost ? (
            <Composer channelId={id} mentionable={d.mentionable}
              placeholder={d.kind === 'announcement' ? 'Write an announcement…' : 'Message'}
              replyTo={replyTo} editing={editing} restore={restore} onCancelReply={() => setReplyTo(null)} onCancelEdit={() => setEditing(null)}
              onSend={(out) => { list.current?.scrollToOffset({ offset: 0 }); void transmit({ ...out, clientId: newClientId(), failed: null }) }}
              onSaveEdit={(messageId, body) => act(() => api.patch(`/api/hub/messages/${messageId}`, { body }))} />
          ) : d ? (
            <Text className="text-slate-400 text-xs text-center px-4 py-3 border-t border-white/10">Only people who publish announcements can post here. Long press to react.</Text>
          ) : null}
        </KeyboardAvoidingView>
      )}
    </Screen>
  )
}

function HeaderButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} className="w-11 h-11 items-center justify-center">
      <Ionicons name={icon} size={22} color="#fff" />
    </Pressable>
  )
}
