import { Pressable, Text, View } from 'react-native'
import { useHubLive, useLiveRefresh } from '@/lib/hubLive'
import { router } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useHubChannels } from '@/hooks/useHubChannels'
import { useScreenActive } from '@/hooks/useScreenActive'
import { relative } from '@/lib/format'
import type { ChannelKind } from '@/lib/hub'
import { Screen, Card, Button, EmptyState, QueryView, C } from '@/components/ui'

const ICON: Record<ChannelKind, keyof typeof Ionicons.glyphMap> = {
  direct: 'person-outline', team: 'people-outline', announcement: 'megaphone-outline',
}

export default function ChatScreen() {
  const active = useScreenActive()
  const liveUp = useHubLive()
  const q = useHubChannels(active ? (liveUp ? 60_000 : 12_000) : false)
  useLiveRefresh(() => { if (active) void q.refetch() })

  return (
    <Screen title="Chat" refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <Button label="New chat" icon="create-outline" onPress={() => router.push('/hub/new' as never)} />
      <View className="flex-row gap-2">
        <View className="flex-1"><Button label="Search" icon="search" variant="secondary" small onPress={() => router.push('/hub/search' as never)} /></View>
        <View className="flex-1"><Button label="Appearance" icon="color-palette-outline" variant="secondary" small onPress={() => router.push('/hub/appearance' as never)} /></View>
      </View>
      <QueryView query={q} isEmpty={(d) => d.channels.length === 0} empty={<EmptyState icon="chatbubbles-outline" title="No conversations yet" />}>
        {(data) => (
          <>
            {data.channels.map((c) => (
              <Card key={c.id} onPress={() => router.push(`/hub/${c.id}` as never)} className="flex-row items-center gap-3">
                <View className="w-10 h-10 rounded-full bg-white/10 items-center justify-center">
                  <Ionicons name={ICON[c.kind]} size={18} color={C.muted} />
                </View>
                <View className="flex-1">
                  <View className="flex-row items-center gap-2">
                    <Text className={`text-white flex-1 ${c.unread ? 'font-bold' : 'font-medium'}`} numberOfLines={1}>{c.title}</Text>
                    {c.preview ? <Text className="text-slate-500 text-xs">{relative(c.lastAt)}</Text> : null}
                  </View>
                  <View className="flex-row items-center gap-2 mt-0.5">
                    <Text className="text-slate-400 text-sm flex-1" numberOfLines={1}>{c.preview ?? 'No messages yet'}</Text>
                    {c.muted ? <Ionicons name="notifications-off-outline" size={14} color={C.dim} accessibilityLabel="Muted" /> : null}
                    {c.unread > 0 ? (
                      <View className="min-w-5 h-5 px-1.5 rounded-full bg-brand items-center justify-center" accessibilityLabel={`${c.unread} unread`}>
                        <Text className="text-white text-[11px] font-bold">{c.unread > 99 ? '99+' : c.unread}</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              </Card>
            ))}
            {data.channels.length <= 1 && (
              <Pressable onPress={() => router.push('/team' as never)} accessibilityRole="button">
                <Text className="text-slate-500 text-sm text-center py-4">Colleagues can be messaged once they have an AdminOS login.</Text>
              </Pressable>
            )}
          </>
        )}
      </QueryView>
    </Screen>
  )
}
