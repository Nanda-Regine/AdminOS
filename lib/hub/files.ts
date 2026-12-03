/**
 * What may be attached to a chat message. The type is read from the file's own
 * bytes (the name only breaks ties inside a family such as Office files), so a
 * renamed script or web page cannot be stored and handed to a colleague.
 * No SVG, no HTML, no executables.
 *
 * No imports — used by the upload route and tests.
 */

export const HUB_BUCKET = 'hub-attachments'
// Under the 10 MB request-body ceiling once multipart framing is added.
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024
export const MAX_ATTACHMENTS = 5

export type AttachmentKind = 'image' | 'audio' | 'file'
export interface FileType { ext: string; mime: string; kind: AttachmentKind }

const OFFICE: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

const extensionOf = (name: string) => name.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1] ?? ''
const ascii = (b: Uint8Array, from: number, text: string) =>
  b.length >= from + text.length && [...text].every((c, i) => b[from + i] === c.charCodeAt(0))
const starts = (b: Uint8Array, ...sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v)

export function sniffAttachment(bytes: Uint8Array, name: string): FileType | null {
  const ext = extensionOf(name)
  if (starts(bytes, 0xff, 0xd8, 0xff)) return { ext: 'jpg', mime: 'image/jpeg', kind: 'image' }
  if (starts(bytes, 0x89, 0x50, 0x4e, 0x47)) return { ext: 'png', mime: 'image/png', kind: 'image' }
  if (ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) return { ext: 'webp', mime: 'image/webp', kind: 'image' }
  if (ascii(bytes, 0, 'GIF87a') || ascii(bytes, 0, 'GIF89a')) return { ext: 'gif', mime: 'image/gif', kind: 'image' }
  if (ascii(bytes, 0, '%PDF')) return { ext: 'pdf', mime: 'application/pdf', kind: 'file' }
  if (starts(bytes, 0x50, 0x4b, 0x03, 0x04)) return OFFICE[ext] ? { ext, mime: OFFICE[ext], kind: 'file' } : null
  if (starts(bytes, 0x1a, 0x45, 0xdf, 0xa3)) return { ext: 'webm', mime: 'audio/webm', kind: 'audio' }
  if (ascii(bytes, 0, 'OggS')) return { ext: 'ogg', mime: 'audio/ogg', kind: 'audio' }
  // ftyp is shared with video and HEIC photos: only accept it as audio when named so.
  if (ascii(bytes, 4, 'ftyp')) return ext === 'm4a' ? { ext: 'm4a', mime: 'audio/mp4', kind: 'audio' } : null
  if (ext === 'mp3' && (ascii(bytes, 0, 'ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))) {
    return { ext: 'mp3', mime: 'audio/mpeg', kind: 'audio' }
  }
  if ((ext === 'txt' || ext === 'csv') && bytes.length > 0 && !bytes.subarray(0, 8192).includes(0)) {
    return { ext, mime: ext === 'csv' ? 'text/csv' : 'text/plain', kind: 'file' }
  }
  return null
}

/** The name shown to colleagues: no paths, no control characters, bounded. */
export function cleanFileName(name: string, fallbackExt: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  const safe = base.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim()
  if (!safe) return `file.${fallbackExt}`
  return safe.length <= 160 ? safe : `${safe.slice(0, 150)}.${fallbackExt}`
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}
