import { useCallback, useEffect, useState } from 'react'
import { ACCENTS, DEFAULT_PREFS, TEXT_SIZES, WALLPAPERS, readPrefs, type ChatPrefs } from '@/lib/hub/themes'

const KEY = 'adminos-chat-appearance'

export function usePrefs() {
  const [prefs, setPrefs] = useState<ChatPrefs>(DEFAULT_PREFS)
  // After mount: the server cannot know what this device chose.
  useEffect(() => {
    try { setPrefs(readPrefs(localStorage.getItem(KEY))) } catch { /* storage blocked: defaults */ }
  }, [])
  const save = useCallback((next: ChatPrefs) => {
    setPrefs(next)
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* kept for this visit only */ }
  }, [])
  const accent = ACCENTS.find((a) => a.id === prefs.accent) ?? ACCENTS[0]
  const wallpaper = WALLPAPERS.find((w) => w.id === prefs.wallpaper) ?? WALLPAPERS[0]
  const textSize = TEXT_SIZES.find((t) => t.id === prefs.textSize) ?? TEXT_SIZES[1]
  return { prefs, save, accent: accent.color, wallpaper, fontSize: textSize.px }
}

export type Appearance = ReturnType<typeof usePrefs>

/** A short two-note chime made on the spot — nothing to download. */
export function chime() {
  try {
    const ctx = new AudioContext()
    const gain = ctx.createGain()
    gain.gain.value = 0.05
    gain.connect(ctx.destination)
    for (const [i, hz] of [660, 880].entries()) {
      const o = ctx.createOscillator()
      o.frequency.value = hz
      o.connect(gain)
      o.start(ctx.currentTime + i * 0.09)
      o.stop(ctx.currentTime + i * 0.09 + 0.08)
    }
    setTimeout(() => void ctx.close(), 400)
  } catch { /* browsers may refuse sound before the first tap */ }
}
