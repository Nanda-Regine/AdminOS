/**
 * AdminOS Hub — who may see, post, add, remove and delete.
 *
 * Pure, no imports: lib/hub/server.ts enforces these, and tests load this file
 * directly. The one rule that matters most: a direct or team chat is visible to
 * its participants only. No permission, role or super-admin flag opens it.
 * The same visibility rules are mirrored in the hub_inbox() SQL function.
 */

export type ChannelKind = 'direct' | 'team' | 'announcement'
export type MemberRole = 'owner' | 'member'

export const MAX_BODY = 4000
export const MAX_TEAM_SIZE = 100
export const MESSAGE_PAGE = 50
export const CHANGES_PAGE = 200
export const REACTIONS = ['👍', '❤️', '😂', '🎉', '✅', '👀'] as const

export interface Membership {
  role: MemberRole
  joinedAt: string
  leftAt: string | null
}

/** The staff hub is for the people inside a business. Client chat is separate. */
export function isHubRole(role: string): boolean {
  return role !== 'client'
}

/** One direct chat per pair of people, whoever starts it. */
export function directKey(a: string, b: string): string {
  return [a, b].sort().join(':')
}

export function directPeer(key: string, userId: string): string | null {
  const ids = key.split(':')
  if (!ids.includes(userId)) return null
  return ids.find((id) => id !== userId) ?? null
}

/**
 * May this user read the channel? Announcements are for every hub user. Direct
 * and team chats need a current membership.
 */
export function canRead(kind: ChannelKind, membership: Membership | null): boolean {
  if (kind === 'announcement') return true
  return membership !== null && membership.leftAt === null
}

export function canPost(kind: ChannelKind, membership: Membership | null, mayBroadcast: boolean): boolean {
  if (!canRead(kind, membership)) return false
  return kind !== 'announcement' || mayBroadcast
}

/** Oldest message the reader may see; null = the whole history. */
export function historyFloor(kind: ChannelKind, membership: Membership | null): string | null {
  return kind === 'team' ? (membership?.joinedAt ?? null) : null
}

export function canAddMembers(kind: ChannelKind, membership: Membership | null): boolean {
  return kind === 'team' && canRead(kind, membership)
}

/** Anyone may leave a team chat; only its owner may remove someone else. */
export function canRemoveMember(kind: ChannelKind, membership: Membership | null, isSelf: boolean): boolean {
  if (kind !== 'team' || !canRead(kind, membership)) return false
  return isSelf || membership!.role === 'owner'
}

export function canRename(kind: ChannelKind, membership: Membership | null): boolean {
  return kind === 'team' && canRead(kind, membership) && membership!.role === 'owner'
}

/** Your own message, always. In announcements, anyone who may publish them. */
export function canDeleteMessage(input: {
  kind: ChannelKind
  membership: Membership | null
  senderId: string
  userId: string
  mayBroadcast: boolean
}): boolean {
  if (!canRead(input.kind, input.membership)) return false
  if (input.senderId === input.userId) return true
  return input.kind === 'announcement' && input.mayBroadcast
}

/** When an owner leaves, the longest-standing remaining member takes over. */
export function nextOwner(
  remaining: ReadonlyArray<{ userId: string; role: MemberRole; joinedAt: string }>,
): string | null {
  if (remaining.length === 0 || remaining.some((m) => m.role === 'owner')) return null
  return [...remaining].sort((a, b) => a.joinedAt.localeCompare(b.joinedAt) || a.userId.localeCompare(b.userId))[0].userId
}

/**
 * Who gets a phone notification. `hubUsers` are the people who currently have
 * access to the business, so someone who has left it is never pushed to.
 */
export function pushRecipients(input: {
  kind: ChannelKind
  senderId: string
  hubUsers: readonly string[]
  members: ReadonlyArray<{ userId: string; leftAt: string | null; muted: boolean }>
}): string[] {
  const active = new Set(input.hubUsers)
  const muted = new Set(input.members.filter((m) => m.muted).map((m) => m.userId))
  const audience = input.kind === 'announcement'
    ? input.hubUsers
    : input.members.filter((m) => m.leftAt === null).map((m) => m.userId)
  return [...new Set(audience)].filter((id) => id !== input.senderId && active.has(id) && !muted.has(id))
}

export function pushText(
  kind: ChannelKind,
  channelName: string | null,
  senderName: string,
  body: string,
): { title: string; body: string } {
  const text = body.length > 140 ? `${body.slice(0, 139)}…` : body
  if (kind === 'direct') return { title: senderName, body: text }
  const title = kind === 'announcement' ? 'Announcement' : (channelName ?? 'Team chat')
  return { title, body: `${senderName}: ${text}` }
}

export interface ReactionSummary { emoji: string; count: number; mine: boolean }

export function summariseReactions(
  rows: ReadonlyArray<{ user_id: string; emoji: string; removed_at: string | null }>,
  userId: string,
): ReactionSummary[] {
  const out: ReactionSummary[] = []
  for (const emoji of REACTIONS) {
    const live = rows.filter((r) => r.emoji === emoji && r.removed_at === null)
    if (live.length) out.push({ emoji, count: live.length, mine: live.some((r) => r.user_id === userId) })
  }
  return out
}

/**
 * Fold a poll result into what is already on screen: newer copies replace older
 * ones (deletes, reactions), new messages slot in by time.
 */
export function mergeMessages<M extends { id: string; createdAt: string }>(current: readonly M[], incoming: readonly M[]): M[] {
  if (incoming.length === 0) return current as M[]
  const byId = new Map(current.map((m) => [m.id, m]))
  for (const m of incoming) byId.set(m.id, m)
  return [...byId.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id))
}
