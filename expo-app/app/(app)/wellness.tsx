import { useState } from 'react'
import { Text, View, Pressable } from 'react-native'
import { router } from 'expo-router'
import { useMutation } from '@tanstack/react-query'
import { api, errorMessage } from '@/lib/api'
import { Screen, Card, C } from '@/components/ui'

// Weekly check-in, opened from the notification. One tap; the answer goes to the
// staff member's own record (POST /api/me/wellness). Only patterns over several
// weeks reach a manager, as a support prompt, never a single answer.
const OPTIONS: { score: number; label: string }[] = [
  { score: 1, label: 'Tough week' },
  { score: 2, label: 'Getting by' },
  { score: 3, label: 'Good' },
  { score: 4, label: 'Great' },
  { score: 5, label: 'On fire' },
]

export default function Wellness() {
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const send = useMutation({
    mutationFn: (score: number) => api.post('/api/me/wellness', { score }),
    onSuccess: () => setDone(true),
    onError: (e) => setError(errorMessage(e)),
  })

  return (
    <Screen title="Check-in" back>
      <Card>
        {done ? (
          <View style={{ gap: 12 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '700' }}>Thank you</Text>
            <Text style={{ color: C.muted, fontSize: 15 }}>See you next week.</Text>
            <Pressable onPress={() => router.back()} accessibilityRole="button"
              style={{ minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: C.brand }}>
              <Text style={{ color: '#fff', fontWeight: '700' }}>Done</Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '700' }}>How are you feeling this week?</Text>
            {OPTIONS.map((o) => (
              <Pressable key={o.score} onPress={() => { setError(null); send.mutate(o.score) }} disabled={send.isPending}
                accessibilityRole="button" accessibilityLabel={`${o.score}, ${o.label}`}
                style={{ minHeight: 52, borderRadius: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', opacity: send.isPending ? 0.6 : 1 }}>
                <Text style={{ color: C.brand, fontSize: 18, fontWeight: '800', width: 22 }}>{o.score}</Text>
                <Text style={{ color: '#FFFFFF', fontSize: 16 }}>{o.label}</Text>
              </Pressable>
            ))}
            {error && <Text style={{ color: C.danger, fontSize: 14 }} accessibilityRole="alert">{error}</Text>}
          </View>
        )}
      </Card>
    </Screen>
  )
}
