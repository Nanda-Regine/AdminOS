import { useState } from 'react'
import { Alert, Switch, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, errorMessage } from '@/lib/api'
import type { ChannelDetail } from '@/lib/hub'
import { PeoplePicker, toggle } from '@/components/PeoplePicker'
import { Screen, Button, Card, Divider, Field, ListRow, QueryView, SectionTitle, C } from '@/components/ui'

export default function ChatInfoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const base = `/api/hub/channels/${id}`
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['hub-detail', id], queryFn: () => api.get<ChannelDetail>(base) })
  const [name, setName] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState<string[]>([])

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['hub-detail', id] }), qc.invalidateQueries({ queryKey: ['hub'] })])
  const change = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: refresh,
    onError: (e) => Alert.alert('That did not work', errorMessage(e)),
  })

  const ask = (title: string, body: string, label: string, run: () => void) =>
    Alert.alert(title, body, [{ text: 'Cancel', style: 'cancel' }, { text: label, style: 'destructive', onPress: run }])

  const remove = (userId: string) => api.del(`${base}/members`, { userId })

  return (
    <Screen title="Chat settings" back>
      <QueryView query={q}>
        {(d) => {
          const me = d.members.find((m) => m.me)
          return (
            <>
              <Card className="flex-row items-center justify-between">
                <Text className="text-white text-base flex-1">Mute phone notifications</Text>
                <Switch value={d.muted} disabled={change.isPending} trackColor={{ true: C.brand }} accessibilityLabel="Mute phone notifications"
                  onValueChange={(muted) => change.mutate(() => api.patch(base, { muted }))} />
              </Card>

              {d.canRename && (
                <>
                  <Field label="Name" value={name ?? d.title} onChangeText={setName} maxLength={80} />
                  <Button label="Save name" variant="secondary" disabled={!name?.trim() || name.trim() === d.title} loading={change.isPending}
                    onPress={() => change.mutate(() => api.patch(base, { name: name!.trim() }))} />
                </>
              )}

              {d.kind !== 'announcement' && (
                <>
                  <SectionTitle>People</SectionTitle>
                  <Card className="py-1">
                    {d.members.map((m, i) => {
                      const removable = d.canRemoveOthers && !m.me
                      return (
                        <View key={m.userId}>
                          {i > 0 && <Divider />}
                          <ListRow
                            title={m.me ? `${m.name} (you)` : m.name}
                            subtitle={d.kind === 'team' && m.role === 'owner' ? 'Runs this chat' : undefined}
                            onPress={removable ? () => ask(`Remove ${m.name}?`, 'They will no longer see this chat.', 'Remove', () => change.mutate(() => remove(m.userId))) : undefined}
                            right={removable ? <Text className="text-red-300 text-sm">Remove</Text> : <View />}
                          />
                        </View>
                      )
                    })}
                  </Card>
                </>
              )}

              {d.canAddMembers && (adding ? (
                <>
                  <Text className="text-slate-500 text-xs">New people see messages from the moment they join.</Text>
                  <PeoplePicker exclude={d.members.map((m) => m.userId)} picked={picked} onPick={(userId) => setPicked((p) => toggle(p, userId))} />
                  <Button label="Add to chat" disabled={picked.length === 0} loading={change.isPending}
                    onPress={() => change.mutate(() => api.post(`${base}/members`, { userIds: picked }).then(() => { setAdding(false); setPicked([]) }))} />
                </>
              ) : <Button label="Add people" icon="person-add-outline" variant="secondary" onPress={() => setAdding(true)} />)}

              {d.canLeave && me && (
                <Button label="Leave chat" variant="danger" loading={change.isPending}
                  onPress={() => ask('Leave this chat?', 'You will stop seeing it.', 'Leave', () =>
                    change.mutate(() => remove(me.userId).then(() => router.dismissTo('/chat' as never))))} />
              )}
            </>
          )
        }}
      </QueryView>
    </Screen>
  )
}
