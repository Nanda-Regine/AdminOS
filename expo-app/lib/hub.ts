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
}
export interface Reaction { emoji: string; count: number; mine: boolean }
export interface Message {
  id: string; clientId: string; mine: boolean; sender: string; body: string; deleted: boolean
  createdAt: string; reactions: Reaction[]; canDelete: boolean
}
export interface MessagePage { messages: Message[]; cursor: string; more: boolean; hasOlder: boolean }
export interface Person { userId: string; name: string; jobTitle: string | null }

/** Must match REACTIONS in the server's lib/hub/rules.ts. */
export const REACTIONS = ['👍', '❤️', '😂', '🎉', '✅', '👀']
export const MAX_BODY = 4000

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
