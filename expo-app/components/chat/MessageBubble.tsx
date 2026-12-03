import { Linking, Pressable, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { time } from '@/lib/format'
import { REACTIONS, type Message } from '@/lib/hub'
import { useColours } from '@/store/chatLook'
import { C } from '@/components/ui'
import { AttachmentView } from './Attachments'

export interface BubbleActions {
  react: (m: Message, emoji: string) => void
  reply: (m: Message) => void
  edit: (m: Message) => void
  pin: (m: Message) => void
  remove: (m: Message) => void
}

export function MessageBubble({ message: m, showSender, selected, onSelect, canPost, canPin, highlight, receipt, actions }: {
  message: Message; showSender: boolean; selected: boolean; onSelect: (id: string | null) => void
  canPost: boolean; canPin: boolean; highlight: boolean; receipt: string | null; actions: BubbleActions
}) {
  const c = useColours()
  const done = (fn: () => void) => () => { onSelect(null); fn() }

  return (
    <View className={`rounded-xl ${m.mine ? 'items-end' : 'items-start'} ${highlight ? 'bg-amber-300/20' : ''}`}>
      <Pressable
        onLongPress={() => !m.deleted && onSelect(m.id)}
        onPress={() => onSelect(null)}
        accessibilityHint={m.deleted ? undefined : 'Long press for reactions and options'}
        accessibilityActions={m.deleted ? [] : [{ name: 'longpress', label: 'Options' }]}
        onAccessibilityAction={() => onSelect(m.id)}
        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 ${m.mine ? '' : 'bg-white/10'}`}
        style={m.mine ? { backgroundColor: c.accent } : m.mentionsMe ? { borderLeftWidth: 3, borderLeftColor: c.accent } : undefined}
      >
        {!m.mine && showSender ? <Text className="text-amber-200 text-xs font-semibold mb-0.5">{m.sender}</Text> : null}
        {m.pinned ? <Text className="text-white/70 text-[10px]">📌 Pinned</Text> : null}
        {m.replyTo ? (
          <View className="border-l-4 border-white/60 bg-black/20 rounded-lg px-2 py-1 mb-1">
            <Text className="text-white text-xs font-semibold" numberOfLines={1}>{m.replyTo.sender}</Text>
            <Text className="text-white/80 text-xs" numberOfLines={1}>{m.replyTo.body}</Text>
          </View>
        ) : null}
        {m.attachments.map((a) => <AttachmentView key={a.id} file={a} />)}
        {m.deleted ? <Text className="text-white italic opacity-70">Message deleted</Text>
          : m.body ? (
            <Text className="text-white" style={{ fontSize: c.fontSize, lineHeight: c.fontSize * 1.35 }}>
              {m.body.split(/(https?:\/\/[^\s]+)/g).map((part, i) => (
                /^https?:\/\//.test(part)
                  ? <Text key={i} className="underline" accessibilityRole="link" onPress={() => void Linking.openURL(part.replace(/[.,;:!?)\]]+$/, '')).catch(() => undefined)} onLongPress={() => onSelect(m.id)}>{part}</Text>
                  : part
              ))}
            </Text>
          ) : null}
        <Text className={`text-[10px] mt-1 self-end ${m.mine ? 'text-white/80' : 'text-slate-400'}`}>{m.edited ? 'edited · ' : ''}{time(m.createdAt)}</Text>
      </Pressable>

      {selected ? (
        <View className="bg-navy-900 border border-white/20 rounded-2xl p-1 mt-1">
          <View className="flex-row">
            {REACTIONS.map((emoji) => (
              <Pressable key={emoji} onPress={done(() => actions.react(m, emoji))} accessibilityRole="button" accessibilityLabel={`React ${emoji}`} className="w-11 h-11 items-center justify-center">
                <Text className="text-xl">{emoji}</Text>
              </Pressable>
            ))}
          </View>
          <View className="flex-row border-t border-white/10">
            {canPost ? <Option icon="arrow-undo-outline" label="Reply" onPress={done(() => actions.reply(m))} /> : null}
            {m.canEdit ? <Option icon="create-outline" label="Edit" onPress={done(() => actions.edit(m))} /> : null}
            {canPin ? <Option icon="pin-outline" label={m.pinned ? 'Unpin' : 'Pin'} onPress={done(() => actions.pin(m))} /> : null}
            {m.canDelete ? <Option icon="trash-outline" label="Delete" tone={C.danger} onPress={done(() => actions.remove(m))} /> : null}
          </View>
        </View>
      ) : null}

      {m.reactions.length > 0 ? (
        <View className="flex-row flex-wrap gap-1 mt-1">
          {m.reactions.map((r) => (
            <Pressable key={r.emoji} onPress={() => actions.react(m, r.emoji)} accessibilityRole="button" accessibilityState={{ selected: r.mine }} accessibilityLabel={`${r.emoji} ${r.count}`} hitSlop={8}
              className="rounded-full px-2.5 py-1 bg-white/10 border" style={{ borderColor: r.mine ? c.accent : 'rgba(255,255,255,0.15)' }}>
              <Text className="text-white text-xs">{r.emoji} {r.count}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {receipt ? <Text className="text-slate-400 text-[11px] mt-0.5">{receipt}</Text> : null}
    </View>
  )
}

function Option({ icon, label, onPress, tone }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; tone?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} className="px-3 py-2 items-center min-w-14">
      <Ionicons name={icon} size={20} color={tone ?? '#fff'} />
      <Text className="text-slate-300 text-[10px] mt-0.5">{label}</Text>
    </Pressable>
  )
}
