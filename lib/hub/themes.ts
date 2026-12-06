/**
 * Chat appearance, chosen per device. Every accent keeps white text readable
 * (WCAG AA); wallpapers are drawn with CSS gradients, so they cost no data.
 */
export const ACCENTS = [
  { id: 'nia',     label: 'Nia coral', color: '#D6362B' },
  { id: 'indigo',  label: 'Indigo',    color: '#4F46E5' },
  { id: 'emerald', label: 'Emerald',   color: '#047857' },
  { id: 'ocean',   label: 'Ocean',     color: '#0369A1' },
  { id: 'plum',    label: 'Plum',      color: '#7E22CE' },
  { id: 'rose',    label: 'Rose',      color: '#BE185D' },
  { id: 'slate',   label: 'Slate',     color: '#475569' },
] as const

export const WALLPAPERS = [
  { id: 'plain',  label: 'Plain',  css: 'none', size: 'auto' },
  { id: 'dots',   label: 'Dots',   css: 'radial-gradient(rgba(128,128,160,0.22) 1px, transparent 1.5px)', size: '18px 18px' },
  { id: 'weave',  label: 'Weave',  css: 'repeating-linear-gradient(45deg, rgba(128,128,160,0.09) 0 2px, transparent 2px 14px), repeating-linear-gradient(-45deg, rgba(128,128,160,0.09) 0 2px, transparent 2px 14px)', size: 'auto' },
  { id: 'sunset', label: 'Sunset', css: 'linear-gradient(180deg, rgba(126,34,206,0.16), rgba(214,54,43,0.14) 60%, rgba(255,226,122,0.14))', size: 'auto' },
  { id: 'spark',  label: 'Spark',  css: 'radial-gradient(rgba(255,226,122,0.35) 1.5px, transparent 2px), radial-gradient(rgba(255,90,78,0.30) 1.5px, transparent 2px)', size: '46px 46px, 31px 31px' },
] as const

export const TEXT_SIZES = [
  { id: 'small', label: 'Small', px: 13 },
  { id: 'normal', label: 'Normal', px: 15 },
  { id: 'large', label: 'Large', px: 18 },
] as const

export interface ChatPrefs { accent: string; wallpaper: string; textSize: string; sounds: boolean }
export const DEFAULT_PREFS: ChatPrefs = { accent: 'nia', wallpaper: 'dots', textSize: 'normal', sounds: false }

/** Anything unknown or tampered with falls back to the default, field by field. */
export function readPrefs(raw: string | null): ChatPrefs {
  let v: Partial<ChatPrefs> = {}
  try { v = (JSON.parse(raw ?? '{}') ?? {}) as Partial<ChatPrefs> } catch { /* keep defaults */ }
  const known = (list: ReadonlyArray<{ id: string }>, id: unknown, fallback: string) =>
    list.some((x) => x.id === id) ? (id as string) : fallback
  return {
    accent: known(ACCENTS, v.accent, DEFAULT_PREFS.accent),
    wallpaper: known(WALLPAPERS, v.wallpaper, DEFAULT_PREFS.wallpaper),
    textSize: known(TEXT_SIZES, v.textSize, DEFAULT_PREFS.textSize),
    sounds: v.sounds === true,
  }
}
