import { Pressable, Switch, Text, View } from 'react-native'
import { ACCENTS, BACKGROUNDS, TEXT_SIZES, useChatLook, useColours } from '@/store/chatLook'
import { Screen, Card, SectionTitle, Segmented } from '@/components/ui'

export default function ChatAppearanceScreen() {
  const { look, set } = useChatLook()
  const c = useColours()

  return (
    <Screen title="Chat appearance" back>
      <View className="rounded-2xl p-4 gap-2 border border-white/10" style={{ backgroundColor: c.background }}>
        <View className="self-start rounded-2xl px-3.5 py-2 bg-white/10"><Text className="text-white" style={{ fontSize: c.fontSize }}>Sharp, see you at 8 👍</Text></View>
        <View className="self-end rounded-2xl px-3.5 py-2" style={{ backgroundColor: c.accent }}><Text className="text-white" style={{ fontSize: c.fontSize }}>Great, thank you!</Text></View>
      </View>

      <SectionTitle>Colour</SectionTitle>
      <Swatches options={ACCENTS} value={look.accent} onPick={(accent) => set({ accent })} />
      <SectionTitle>Background</SectionTitle>
      <Swatches options={BACKGROUNDS} value={look.background} onPick={(background) => set({ background })} />
      <SectionTitle>Text size</SectionTitle>
      <Segmented value={look.textSize} onChange={(textSize) => set({ textSize })} options={TEXT_SIZES.map((t) => ({ value: t.id, label: t.label }))} />
      <Card className="flex-row items-center justify-between">
        <Text className="text-white flex-1">Vibrate when I send</Text>
        <Switch value={look.haptics} onValueChange={(haptics) => set({ haptics })} trackColor={{ true: c.accent }} accessibilityLabel="Vibrate when I send" />
      </Card>
      <Text className="text-slate-500 text-xs">Saved on this phone only.</Text>
    </Screen>
  )
}

function Swatches({ options, value, onPick }: { options: { id: string; label: string; color: string }[]; value: string; onPick: (id: string) => void }) {
  return (
    <View className="flex-row flex-wrap gap-3">
      {options.map((o) => (
        <Pressable key={o.id} onPress={() => onPick(o.id)} accessibilityRole="radio" accessibilityState={{ checked: value === o.id }} accessibilityLabel={o.label}
          className={`w-12 h-12 rounded-full border-2 ${value === o.id ? 'border-white' : 'border-white/20'}`} style={{ backgroundColor: o.color }} />
      ))}
    </View>
  )
}
