/** Chat appearance, chosen per device. Every colour keeps white text readable. */

import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'

export const ACCENTS = [
  { id: 'nia', label: 'Nia coral', color: '#D6362B' },
  { id: 'indigo', label: 'Indigo', color: '#4F46E5' },
  { id: 'emerald', label: 'Emerald', color: '#047857' },
  { id: 'ocean', label: 'Ocean', color: '#0369A1' },
  { id: 'plum', label: 'Plum', color: '#7E22CE' },
  { id: 'rose', label: 'Rose', color: '#BE185D' },
  { id: 'slate', label: 'Slate', color: '#475569' },
]
export const BACKGROUNDS = [
  { id: 'navy', label: 'Navy', color: '#0A0F2C' },
  { id: 'night', label: 'Night', color: '#000000' },
  { id: 'plum', label: 'Plum', color: '#2A1633' },
  { id: 'forest', label: 'Forest', color: '#06241C' },
  { id: 'cocoa', label: 'Cocoa', color: '#2A1B14' },
]
export const TEXT_SIZES = [
  { id: 'small', label: 'Small', px: 14 },
  { id: 'normal', label: 'Normal', px: 16 },
  { id: 'large', label: 'Large', px: 19 },
]

export interface Look { accent: string; background: string; textSize: string; haptics: boolean }
const DEFAULT: Look = { accent: 'nia', background: 'navy', textSize: 'normal', haptics: true }
const KEY = 'adminos-chat-look'

interface LookState { look: Look; set(next: Partial<Look>): void }

export const useChatLook = create<LookState>((set, get) => ({
  look: DEFAULT,
  set(next) {
    const look = { ...get().look, ...next }
    set({ look })
    AsyncStorage.setItem(KEY, JSON.stringify(look)).catch(() => undefined)
  },
}))

AsyncStorage.getItem(KEY)
  .then((raw) => { if (raw) useChatLook.setState({ look: { ...DEFAULT, ...(JSON.parse(raw) as Partial<Look>) } }) })
  .catch(() => undefined)

export function useColours() {
  const look = useChatLook((s) => s.look)
  return {
    accent: (ACCENTS.find((a) => a.id === look.accent) ?? ACCENTS[0]).color,
    background: (BACKGROUNDS.find((b) => b.id === look.background) ?? BACKGROUNDS[0]).color,
    fontSize: (TEXT_SIZES.find((t) => t.id === look.textSize) ?? TEXT_SIZES[1]).px,
    haptics: look.haptics,
  }
}
