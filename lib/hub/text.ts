/** Splitting message text into plain runs, links and @mentions. Pure; no HTML is ever built from it. */

export type Part = { type: 'text' | 'link' | 'mention'; value: string }

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function parts(body: string, names: readonly string[] = []): Part[] {
  // Longest first, so "@Thandi Mokoena" wins over "@Thandi".
  const mention = [...names].filter(Boolean).sort((a, b) => b.length - a.length).map(escape)
  const pattern = new RegExp(`(https?://[^\\s<>"]+)${mention.length ? `|(@(?:${mention.join('|')}))` : ''}`, 'g')
  const out: Part[] = []
  let at = 0
  for (const m of body.matchAll(pattern)) {
    let value = m[0]
    // Punctuation that ends the sentence is not part of the address.
    if (m[1]) value = value.replace(/[.,;:!?)\]]+$/, '')
    if (m.index > at) out.push({ type: 'text', value: body.slice(at, m.index) })
    out.push({ type: m[1] ? 'link' : 'mention', value })
    at = m.index + value.length
  }
  if (at < body.length) out.push({ type: 'text', value: body.slice(at) })
  return out
}

/** The people actually named in what is about to be sent. */
export function mentionedIds(body: string, people: ReadonlyArray<{ userId: string; name: string }>): string[] {
  const named = new Set(parts(body, people.map((p) => p.name)).filter((p) => p.type === 'mention').map((p) => p.value.slice(1)))
  return people.filter((p) => named.has(p.name)).map((p) => p.userId)
}

/** The "@par" being typed at the cursor, if any. */
export function mentionQuery(body: string, cursor: number): { start: number; query: string } | null {
  const m = body.slice(0, cursor).match(/(?:^|\s)@([^\s@]{0,30})$/)
  return m ? { start: cursor - m[1].length - 1, query: m[1].toLowerCase() } : null
}
