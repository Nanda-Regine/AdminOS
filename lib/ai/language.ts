/**
 * Detect a message's language from common South African markers. Pure, no imports.
 * Knows the four languages AdminOS answers in (all free on every plan since
 * Dec 29 2026); anything else reads as English.
 */
export function detectLanguage(text: string): string {
  const lower = text.toLowerCase()
  const zuluMarkers    = ['sawubona', 'ngiyabonga', 'yebo', 'siyabonga', 'ngicela', 'ngiyaxolisa', 'hamba kahle', 'unjani']
  const xhosaMarkers   = ['molo', 'enkosi', 'ndiyavuya', 'uxolo', 'ndiyaxolisa', 'ewe hayi', 'ndicela', 'unjani']
  const afrikaansWords = ['dankie', 'asseblief', 'totsiens', 'baie dankie', 'goeiedag', 'hoe gaan', 'goeiemôre', 'jammer', 'môre']

  if (zuluMarkers.some((w)    => lower.includes(w))) return 'Zulu'
  if (xhosaMarkers.some((w)   => lower.includes(w))) return 'Xhosa'
  if (afrikaansWords.some((w) => lower.includes(w))) return 'Afrikaans'
  return 'English'
}
