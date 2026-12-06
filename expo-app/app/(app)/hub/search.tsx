import { useEffect, useState } from 'react'
import { Text } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { shortDate, time } from '@/lib/format'
import type { SearchHit } from '@/lib/hub'
import { Screen, Card, Field, EmptyState, QueryView } from '@/components/ui'

export default function ChatSearchScreen() {
  const { channel } = useLocalSearchParams<{ channel?: string }>()
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 350)
    return () => clearTimeout(t)
  }, [text])
  const q = useQuery({
    queryKey: ['hub-search', channel ?? 'all', query],
    queryFn: () => api.get<SearchHit[]>(`/api/hub/search?q=${encodeURIComponent(query)}${channel ? `&channel=${channel}` : ''}`),
    enabled: query.length >= 2,
    gcTime: 0,
  })

  return (
    <Screen title={channel ? 'Search this chat' : 'Search chats'} back>
      <Field label="Search" value={text} onChangeText={setText} placeholder="Type at least two letters" autoFocus />
      {query.length >= 2 && (
        <QueryView query={q} isEmpty={(d) => d.length === 0} empty={<EmptyState icon="search-outline" title="Nothing found" />}>
          {(hits) => (
            <>
              {hits.map((h) => (
                <Card key={h.id} className="gap-1" onPress={() => router.push({ pathname: '/hub/[id]', params: { id: h.channelId, m: h.id } } as never)}>
                  <Text className="text-slate-400 text-xs">{h.chat} · {h.sender} · {shortDate(h.createdAt)} {time(h.createdAt)}</Text>
                  <Text className="text-white" numberOfLines={3}>{h.body}</Text>
                </Card>
              ))}
            </>
          )}
        </QueryView>
      )}
    </Screen>
  )
}
