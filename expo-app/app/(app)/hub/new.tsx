import { useState } from 'react'
import { Alert } from 'react-native'
import { router } from 'expo-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, errorMessage } from '@/lib/api'
import { PeoplePicker, toggle } from '@/components/PeoplePicker'
import { Screen, Button, Field, Segmented } from '@/components/ui'

export default function NewChatScreen() {
  const qc = useQueryClient()
  const [mode, setMode] = useState<'direct' | 'team'>('direct')
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>([])

  const create = useMutation({
    mutationFn: (body: object) => api.post<{ id: string }>('/api/hub/channels', body),
    onSuccess: ({ id }) => {
      void qc.invalidateQueries({ queryKey: ['hub'] })
      router.replace(`/hub/${id}` as never)
    },
    onError: (e) => Alert.alert('Could not start the chat', errorMessage(e)),
  })

  return (
    <Screen title="New chat" back>
      <Segmented value={mode} onChange={setMode} options={[{ value: 'direct', label: 'One person' }, { value: 'team', label: 'Team chat' }]} />
      {mode === 'team' ? (
        <>
          <Field label="Name" value={name} onChangeText={setName} maxLength={80} placeholder="e.g. Drivers" />
          <PeoplePicker picked={picked} onPick={(id) => setPicked((p) => toggle(p, id))} />
          <Button label="Start team chat" loading={create.isPending} disabled={!name.trim() || picked.length === 0}
            onPress={() => create.mutate({ kind: 'team', name: name.trim(), memberIds: picked })} />
        </>
      ) : (
        <PeoplePicker onPick={(userId) => { if (!create.isPending) create.mutate({ kind: 'direct', userId }) }} />
      )}
    </Screen>
  )
}
