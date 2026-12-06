/** Staff chat: response shapes of /api/hub/* and the few helpers both screens need. */

export type ChannelKind = 'direct' | 'team' | 'announcement'
export interface ChannelSummary {
  id: string; kind: ChannelKind; title: string; muted: boolean; unread: number; lastAt: string; preview: string | null
}
export interface ChannelList { channels: ChannelSummary[]; unreadTotal: number }
export interface ChannelDetail {
  id: string; kind: ChannelKind; title: string; muted: boolean
  canPost: boolean; canAddMembers: boolean; canRemoveOthers: boolean; canLeave: boolean; canRename: boolean
  members: { userId: string; name: string; role: 'owner' | 'member'; me: boolean }[]
  pinned: Message[]; canPin: boolean; mentionable: { userId: string; name: string }[]
}
export interface Reaction { emoji: string; count: number; mine: boolean }
export interface Message {
  id: string; clientId: string; mine: boolean; sender: string; body: string; deleted: boolean
  createdAt: string; reactions: Reaction[]; canDelete: boolean; canEdit: boolean
  edited: boolean; pinned: boolean; mentionsMe: boolean
  replyTo: { id: string; sender: string; body: string } | null
  attachments: Attachment[]
}
export interface Attachment { id: string; name: string; mime: string; kind: 'image' | 'audio' | 'file'; size: number; duration: number | null }
export interface Read { name: string; readAt: string }
export interface MessagePage { messages: Message[]; cursor: string; more: boolean; hasOlder: boolean; typing: string[]; reads: Read[] }
export interface SearchHit { id: string; channelId: string; chat: string; sender: string; body: string; createdAt: string }
export interface Person { userId: string; name: string; jobTitle: string | null }

/** Must match REACTIONS in the server's lib/hub/rules.ts. */
export const REACTIONS = ['👍', '❤️', '😂', '🎉', '✅', '👀']
export const MAX_BODY = 4000
export const MAX_ATTACHMENTS = 5
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024
export const MAX_VOICE_SECONDS = 300

export function typingLabel(names: string[]): string {
  if (names.length === 0) return ''
  if (names.length === 1) return `${names[0]} is typing…`
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`
  return 'Several people are typing…'
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

/** The "@par" being typed at the end of the message, if any. */
export function mentionQuery(text: string): { start: number; query: string } | null {
  const m = text.match(/(?:^|\s)@([^\s@]{0,30})$/)
  return m ? { start: text.length - m[1].length - 1, query: m[1].toLowerCase() } : null
}

export function mentionedIds(text: string, people: { userId: string; name: string }[]): string[] {
  // Longest first, and each match is consumed, so "@Sam Lee" is not also "@Sam".
  let rest = text
  const found: string[] = []
  for (const p of [...people].sort((a, b) => b.name.length - a.name.length)) {
    if (rest.includes(`@${p.name}`)) { found.push(p.userId); rest = rest.split(`@${p.name}`).join(' ') }
  }
  return found
}

export const EMOJI = [
  '😀','😁','😂','🤣','🙂','😉','😊','😇','🥰','😍','🤩','😘','😋','😜','🤗','🤔','🫡','😐','🙄','😬','😌','😴','🤒','🤯','🥳','😎','🤓','😕','😮','🥺','😢','😭','😱','😤','😡','🙃',
  '👍','👎','👌','✌️','🤞','🤙','👈','👉','👆','👇','✋','👋','👏','🙌','🫶','🤝','🙏','👊','💪','👀','🤷','🤦','🙋','💃','🕺',
  '❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','💕','✨','⭐','🔥','💯','🎉','🎊','🎁','🏆',
  '✅','❌','⚠️','❓','❗','⏳','⏰','📅','📌','📍','📎','📝','📊','💰','💵','🧾','📦','🚚','🚗','🔧','💻','📱','📞','📣','💡','🎯','🚀',
  '☕','🍔','🍕','🍗','🎂','🌞','🌧️','🌈','🌍','⚽','🏉','🎵','🏠','✈️','🇿🇦','🔌','💤',
]

/** Newer copies replace older ones; the list stays in time order. */
export function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return current
  const byId = new Map(current.map((m) => [m.id, m]))
  for (const m of incoming) byId.set(m.id, m)
  return [...byId.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id))
}

/**
 * A v4-shaped id for one send attempt, so a retry on a bad connection cannot
 * post twice. Not a secret: the server only compares it within one sender's
 * messages in one chat.
 */
export function newClientId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16)
    return (c === 'x' ? r : (r & 3) | 8).toString(16)
  })
}
