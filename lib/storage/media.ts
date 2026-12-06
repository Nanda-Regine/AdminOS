/**
 * What Creative Assets may hold. The type is read from the file's own first
 * bytes, never from the name or the browser's claim, so a renamed script or
 * web page cannot be stored and then served back from our domain.
 * No SVG, no HTML, no executables. No imports: used by the route and tests.
 */

export type MediaKind = 'audio' | 'video' | 'image' | 'document'
export interface MediaType { mime: string; ext: string; kind: MediaKind }

/** Hosted uploads above this should be linked instead (external mode). */
export const MAX_MEDIA_BYTES = 100 * 1024 * 1024

const ascii = (b: Uint8Array, at: number, text: string) =>
  b.length >= at + text.length && [...text].every((c, i) => b[at + i] === c.charCodeAt(0))
const starts = (b: Uint8Array, ...sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v)
const extOf = (name: string) => name.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1] ?? ''

export function sniffMedia(head: Uint8Array, name: string): MediaType | null {
  const ext = extOf(name)
  if (starts(head, 0xff, 0xd8, 0xff)) return { mime: 'image/jpeg', ext: 'jpg', kind: 'image' }
  if (starts(head, 0x89, 0x50, 0x4e, 0x47)) return { mime: 'image/png', ext: 'png', kind: 'image' }
  if (ascii(head, 0, 'RIFF') && ascii(head, 8, 'WEBP')) return { mime: 'image/webp', ext: 'webp', kind: 'image' }
  if (ascii(head, 0, 'GIF87a') || ascii(head, 0, 'GIF89a')) return { mime: 'image/gif', ext: 'gif', kind: 'image' }
  if (ascii(head, 0, '%PDF')) return { mime: 'application/pdf', ext: 'pdf', kind: 'document' }
  if (ascii(head, 0, 'RIFF') && ascii(head, 8, 'WAVE')) return { mime: 'audio/wav', ext: 'wav', kind: 'audio' }
  if (ascii(head, 0, 'OggS')) return { mime: 'audio/ogg', ext: 'ogg', kind: 'audio' }
  if (ascii(head, 0, 'ID3') || (head.length > 1 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) {
    return { mime: 'audio/mpeg', ext: 'mp3', kind: 'audio' }
  }
  if (starts(head, 0x1a, 0x45, 0xdf, 0xa3)) {
    return ext === 'weba'
      ? { mime: 'audio/webm', ext: 'weba', kind: 'audio' }
      : { mime: 'video/webm', ext: 'webm', kind: 'video' }
  }
  if (ascii(head, 4, 'ftyp')) {
    if (ascii(head, 8, 'qt')) return { mime: 'video/quicktime', ext: 'mov', kind: 'video' }
    if (ascii(head, 8, 'M4A')) return { mime: 'audio/mp4', ext: 'm4a', kind: 'audio' }
    if (ext === 'm4a') return { mime: 'audio/mp4', ext: 'm4a', kind: 'audio' }
    return { mime: 'video/mp4', ext: 'mp4', kind: 'video' }
  }
  return null
}

/** Parse a single "bytes=a-b" / "bytes=a-" / "bytes=-n" range. null = serve it all. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | 'invalid' | null {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (m[1] === '' && m[2] === '')) return 'invalid'
  let start: number
  let end: number
  if (m[1] === '') {
    const n = Number(m[2])
    if (n === 0) return 'invalid'
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = Number(m[1])
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  }
  if (start >= size || start > end) return 'invalid'
  return { start, end }
}
