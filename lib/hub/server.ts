/**
 * AdminOS Hub — the data layer. The hub tables are service-role only, so this
 * file is the access control: every function takes the verified caller and
 * applies lib/hub/rules.ts before touching a row. Every query is filtered by
 * tenant_id. A channel you may not read is "not found", so its existence is not
 * revealed.
 */

import { supabaseAdmin } from '@/lib/supabase/admin'
import { RouteError, badRequest, conflict, notFound, unwrap } from '@/lib/api/withRoute'
import { can } from '@/lib/auth/roleMatrix'
import { pushToUsers } from '@/lib/notifications/push'
import {
  CHANGES_PAGE, MAX_TEAM_SIZE, MESSAGE_PAGE,
  canAddMembers, canDeleteMessage, canEditMessage, canPin, canPost, canRead, canRemoveMember, canRename,
  directKey, directPeer, historyFloor, isHubRole, isTyping, nextOwner, pushRecipients, pushText, summariseReactions,
  type ChannelKind, type MemberRole, type Membership,
} from '@/lib/hub/rules'
import { HUB_BUCKET, cleanFileName, sniffAttachment } from '@/lib/hub/files'
import { filesBucket } from '@/lib/storage/files'
import { liveNotify } from '@/lib/hub/live'
import { LINK_TTL_SECONDS, signLink } from '@/lib/storage/signedLink'

export interface Caller {
  userId: string
  tenantId: string
  role: string
  permissions: readonly string[]
  isSuperAdmin: boolean
}

export interface Person { userId: string; name: string; jobTitle: string | null }

interface ChannelRow { id: string; kind: ChannelKind; name: string | null; direct_key: string | null }
interface MemberRow {
  user_id: string; role: MemberRole; joined_at: string; left_at: string | null; muted: boolean
  last_read_at: string | null; typing_at: string | null
}

const FORMER = 'Former colleague'
const now = () => new Date().toISOString()
const mayBroadcast = (c: Caller) => can(c, 'hub.broadcast')

export function assertHubUser(caller: Caller): void {
  if (!isHubRole(caller.role) && !caller.isSuperAdmin) {
    throw new RouteError(403, 'Staff chat is for people inside the business.', 'forbidden')
  }
}

// ─── People ─────────────────────────────────────────────────────────────────

/** Everyone who can currently sign in to this business and use staff chat. */
export async function hubPeople(tenantId: string): Promise<Person[]> {
  const logins = unwrap(await supabaseAdmin
    .from('user_roles')
    .select('user_id, roles!inner(name)')
    .eq('tenant_id', tenantId)
    .limit(1000)) ?? []
  const ids = logins
    .filter((r) => isHubRole((r.roles as unknown as { name: string }).name))
    .map((r) => r.user_id as string)
  if (ids.length === 0) return []

  const staff = unwrap(await supabaseAdmin
    .from('staff')
    .select('user_id, full_name, job_title')
    .eq('tenant_id', tenantId)
    .in('user_id', ids)
    .is('deleted_at', null)) ?? []
  const byUser = new Map(staff.map((s) => [s.user_id as string, s]))

  // Owners and admins often have no staff record: read the login itself, which
  // also drops anyone suspended or waiting to be deleted.
  const people = await Promise.all(ids.map(async (userId): Promise<Person | null> => {
    const row = byUser.get(userId)
    if (row) return { userId, name: row.full_name as string, jobTitle: (row.job_title as string | null) ?? null }
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId)
    const user = data.user
    if (!user || user.app_metadata?.suspended === true) return null
    const full = typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name.trim() : ''
    return { userId, name: full || user.email?.split('@')[0] || 'Colleague', jobTitle: null }
  }))
  return people.filter((p): p is Person => p !== null).sort((a, b) => a.name.localeCompare(b.name))
}

function nameMap(people: Person[]): (userId: string | null) => string {
  const m = new Map(people.map((p) => [p.userId, p.name]))
  return (userId) => (userId ? m.get(userId) ?? FORMER : FORMER)
}

/** Reject ids that are not current hub users of this business. */
function assertColleagues(people: Person[], ids: readonly string[]): void {
  const known = new Set(people.map((p) => p.userId))
  if (ids.some((id) => !known.has(id))) throw badRequest('One of the people chosen does not have access to staff chat.')
}

// ─── Access ─────────────────────────────────────────────────────────────────

const toMembership = (m: MemberRow | undefined | null): Membership | null =>
  m ? { role: m.role, joinedAt: m.joined_at, leftAt: m.left_at } : null

async function loadChannel(caller: Caller, channelId: string) {
  assertHubUser(caller)
  const channel = unwrap(await supabaseAdmin
    .from('hub_channels')
    .select('id, kind, name, direct_key')
    .eq('id', channelId)
    .eq('tenant_id', caller.tenantId)
    .is('deleted_at', null)
    .maybeSingle()) as ChannelRow | null
  if (!channel) throw notFound('Chat not found')
  const row = unwrap(await supabaseAdmin
    .from('hub_members')
    .select('user_id, role, joined_at, left_at, muted, last_read_at, typing_at')
    .eq('channel_id', channelId)
    .eq('tenant_id', caller.tenantId)
    .eq('user_id', caller.userId)
    .maybeSingle()) as MemberRow | null
  const membership = toMembership(row)
  if (!canRead(channel.kind, membership)) throw notFound('Chat not found')
  return { channel, membership, muted: row?.muted ?? false }
}

async function channelMembers(tenantId: string, channelId: string): Promise<MemberRow[]> {
  return (unwrap(await supabaseAdmin
    .from('hub_members')
    .select('user_id, role, joined_at, left_at, muted, last_read_at, typing_at')
    .eq('tenant_id', tenantId)
    .eq('channel_id', channelId)
    .limit(1000)) ?? []) as MemberRow[]
}

/** The business has one announcements channel; each person gets a read position in it. */
async function ensureAnnouncements(caller: Caller): Promise<void> {
  const find = () => supabaseAdmin
    .from('hub_channels')
    .select('id')
    .eq('tenant_id', caller.tenantId)
    .eq('kind', 'announcement')
    .is('deleted_at', null)
    .maybeSingle()
  let id = (unwrap(await find()))?.id as string | undefined
  if (!id) {
    const made = await supabaseAdmin
      .from('hub_channels')
      .insert({ tenant_id: caller.tenantId, kind: 'announcement', created_by: caller.userId })
      .select('id')
      .single()
    // Two people opening chat for the first time at once: the second reads the first's.
    if (made.error && made.error.code !== '23505') throw made.error
    id = (made.data?.id as string | undefined) ?? (unwrap(await find(), { required: true }).id as string)
  }
  unwrap(await supabaseAdmin
    .from('hub_members')
    .upsert(
      { tenant_id: caller.tenantId, channel_id: id, user_id: caller.userId },
      { onConflict: 'channel_id,user_id', ignoreDuplicates: true },
    ))
}

// ─── Chats ──────────────────────────────────────────────────────────────────

interface InboxRow {
  id: string; kind: ChannelKind; name: string | null; direct_key: string | null
  created_at: string; last_message_at: string | null; muted: boolean; my_role: MemberRole
  last_body: string | null; last_sender_id: string | null; last_deleted: boolean; unread: number
}

function titleFor(kind: ChannelKind, name: string | null, key: string | null, userId: string, nameOf: (id: string | null) => string): string {
  if (kind === 'announcement') return 'Announcements'
  if (kind === 'direct') return nameOf(directPeer(key ?? '', userId))
  return name ?? 'Team chat'
}

export async function listChannels(caller: Caller) {
  assertHubUser(caller)
  await ensureAnnouncements(caller)
  const [res, people] = await Promise.all([
    supabaseAdmin.rpc('hub_inbox', { p_tenant: caller.tenantId, p_user: caller.userId }),
    hubPeople(caller.tenantId),
  ])
  const rows = (unwrap(res) ?? []) as InboxRow[]
  const nameOf = nameMap(people)
  const channels = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: titleFor(r.kind, r.name, r.direct_key, caller.userId, nameOf),
    muted: r.muted,
    unread: r.unread,
    lastAt: r.last_message_at ?? r.created_at,
    preview: r.last_sender_id === null
      ? null
      : `${r.last_sender_id === caller.userId ? 'You' : nameOf(r.last_sender_id)}: ${r.last_deleted ? 'message deleted' : r.last_body}`,
  }))
  return {
    channels,
    unreadTotal: channels.reduce((sum, c) => sum + (c.muted ? 0 : c.unread), 0),
  }
}

export async function channelDetail(caller: Caller, channelId: string) {
  const { channel, membership, muted } = await loadChannel(caller, channelId)
  const floor = historyFloor(channel.kind, membership)
  let pins = supabaseAdmin
    .from('hub_messages')
    .select(MESSAGE_COLUMNS)
    .eq('tenant_id', caller.tenantId)
    .eq('channel_id', channelId)
    .not('pinned_at', 'is', null)
    .is('deleted_at', null)
  if (floor) pins = pins.gte('created_at', floor)
  const [members, people, pinned] = await Promise.all([
    channel.kind === 'announcement' ? Promise.resolve([]) : channelMembers(caller.tenantId, channelId),
    hubPeople(caller.tenantId),
    pins.order('pinned_at', { ascending: false }).limit(20),
  ])
  const nameOf = nameMap(people)
  const pinnedRows = (unwrap(pinned) ?? []) as unknown as MessageRow[]
  return {
    pinned: pinnedRows.map(present(caller, channel.kind, membership, nameOf, new Map())),
    canPin: canPin(channel.kind, membership, mayBroadcast(caller)),
    // Everyone who can be named with @ here.
    mentionable: people
      .filter((p) => p.userId !== caller.userId
        && (channel.kind === 'announcement' || members.some((m) => m.user_id === p.userId && m.left_at === null)))
      .map((p) => ({ userId: p.userId, name: p.name })),
    id: channel.id,
    kind: channel.kind,
    title: titleFor(channel.kind, channel.name, channel.direct_key, caller.userId, nameOf),
    muted,
    canPost: canPost(channel.kind, membership, mayBroadcast(caller)),
    canAddMembers: canAddMembers(channel.kind, membership),
    canRemoveOthers: canRemoveMember(channel.kind, membership, false),
    canLeave: canRemoveMember(channel.kind, membership, true),
    canRename: canRename(channel.kind, membership),
    members: members
      .filter((m) => m.left_at === null)
      .map((m) => ({ userId: m.user_id, name: nameOf(m.user_id), role: m.role, me: m.user_id === caller.userId }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}

export async function openDirect(caller: Caller, otherUserId: string): Promise<{ id: string }> {
  assertHubUser(caller)
  if (otherUserId === caller.userId) throw badRequest('Choose someone other than yourself.')
  assertColleagues(await hubPeople(caller.tenantId), [otherUserId])
  const key = directKey(caller.userId, otherUserId)
  const find = () => supabaseAdmin
    .from('hub_channels')
    .select('id')
    .eq('tenant_id', caller.tenantId)
    .eq('kind', 'direct')
    .eq('direct_key', key)
    .is('deleted_at', null)
    .maybeSingle()
  let id = (unwrap(await find()))?.id as string | undefined
  if (!id) {
    const made = await supabaseAdmin
      .from('hub_channels')
      .insert({ tenant_id: caller.tenantId, kind: 'direct', direct_key: key, created_by: caller.userId })
      .select('id')
      .single()
    if (made.error && made.error.code !== '23505') throw made.error
    id = (made.data?.id as string | undefined) ?? (unwrap(await find(), { required: true }).id as string)
  }
  // Always (re)assert both memberships: it repairs a chat whose creation was
  // cut off half way.
  unwrap(await supabaseAdmin
    .from('hub_members')
    .upsert(
      [caller.userId, otherUserId].map((user_id) => ({ tenant_id: caller.tenantId, channel_id: id, user_id })),
      { onConflict: 'channel_id,user_id', ignoreDuplicates: true },
    ))
  return { id }
}

export async function createTeam(caller: Caller, name: string, memberIds: string[]): Promise<{ id: string }> {
  assertHubUser(caller)
  const others = [...new Set(memberIds)].filter((id) => id !== caller.userId)
  if (others.length === 0) throw badRequest('Add at least one other person.')
  if (others.length + 1 > MAX_TEAM_SIZE) throw badRequest(`A team chat holds up to ${MAX_TEAM_SIZE} people.`)
  assertColleagues(await hubPeople(caller.tenantId), others)

  const channel = unwrap(await supabaseAdmin
    .from('hub_channels')
    .insert({ tenant_id: caller.tenantId, kind: 'team', name, created_by: caller.userId })
    .select('id')
    .single(), { required: true })
  const id = channel.id as string

  const added = await supabaseAdmin.from('hub_members').insert(
    [caller.userId, ...others].map((user_id) => ({
      tenant_id: caller.tenantId, channel_id: id, user_id, role: user_id === caller.userId ? 'owner' : 'member',
    })),
  )
  if (added.error) {
    await supabaseAdmin.from('hub_channels').update({ deleted_at: now() }).eq('id', id).eq('tenant_id', caller.tenantId)
    throw added.error
  }
  return { id }
}

export async function updateChannel(
  caller: Caller,
  channelId: string,
  change: { read?: true; muted?: boolean; name?: string; typing?: boolean },
): Promise<{ renamed: boolean }> {
  const { channel, membership } = await loadChannel(caller, channelId)
  if (change.name !== undefined) {
    if (!canRename(channel.kind, membership)) throw new RouteError(403, 'Only the person who runs this chat can rename it.', 'forbidden')
    unwrap(await supabaseAdmin
      .from('hub_channels')
      .update({ name: change.name })
      .eq('id', channelId)
      .eq('tenant_id', caller.tenantId))
  }
  const mine: Record<string, unknown> = {}
  if (change.read) mine.last_read_at = now()
  if (change.muted !== undefined) mine.muted = change.muted
  if (change.typing !== undefined) mine.typing_at = change.typing ? now() : null
  if (Object.keys(mine).length) {
    // Announcement readers get their row on first listing; create it if they
    // arrived straight from a notification.
    if (channel.kind === 'announcement' && !membership) await ensureAnnouncements(caller)
    unwrap(await supabaseAdmin
      .from('hub_members')
      .update(mine)
      .eq('channel_id', channelId)
      .eq('tenant_id', caller.tenantId)
      .eq('user_id', caller.userId))
  }
  return { renamed: change.name !== undefined }
}

export async function addMembers(caller: Caller, channelId: string, userIds: string[]): Promise<{ added: number }> {
  const { channel, membership } = await loadChannel(caller, channelId)
  if (!canAddMembers(channel.kind, membership)) throw new RouteError(403, 'People cannot be added to this chat.', 'forbidden')
  const [people, members] = await Promise.all([hubPeople(caller.tenantId), channelMembers(caller.tenantId, channelId)])
  assertColleagues(people, userIds)
  const present = new Set(members.filter((m) => m.left_at === null).map((m) => m.user_id))
  const joining = [...new Set(userIds)].filter((id) => !present.has(id))
  if (joining.length === 0) return { added: 0 }
  if (present.size + joining.length > MAX_TEAM_SIZE) throw badRequest(`A team chat holds up to ${MAX_TEAM_SIZE} people.`)
  const at = now()
  // Rejoining starts a fresh history window: nothing said while away is shown.
  unwrap(await supabaseAdmin.from('hub_members').upsert(
    joining.map((user_id) => ({
      tenant_id: caller.tenantId, channel_id: channelId, user_id,
      role: 'member', joined_at: at, left_at: null, last_read_at: null, muted: false,
    })),
    { onConflict: 'channel_id,user_id' },
  ))
  return { added: joining.length }
}

export async function removeMember(caller: Caller, channelId: string, userId: string): Promise<void> {
  const { channel, membership } = await loadChannel(caller, channelId)
  if (!canRemoveMember(channel.kind, membership, userId === caller.userId)) {
    throw new RouteError(403, 'You cannot remove this person from the chat.', 'forbidden')
  }
  unwrap(await supabaseAdmin
    .from('hub_members')
    .update({ left_at: now(), role: 'member' })
    .eq('channel_id', channelId)
    .eq('tenant_id', caller.tenantId)
    .eq('user_id', userId)
    .is('left_at', null)
    .select('id')
    .maybeSingle(), { required: true, what: 'That person is not in this chat' })

  const remaining = (await channelMembers(caller.tenantId, channelId)).filter((m) => m.left_at === null)
  const heir = nextOwner(remaining.map((m) => ({ userId: m.user_id, role: m.role, joinedAt: m.joined_at })))
  if (heir) {
    unwrap(await supabaseAdmin
      .from('hub_members')
      .update({ role: 'owner' })
      .eq('channel_id', channelId)
      .eq('tenant_id', caller.tenantId)
      .eq('user_id', heir))
  }
}

// ─── Messages ───────────────────────────────────────────────────────────────

const MESSAGE_COLUMNS = 'id, sender_id, body, client_id, created_at, updated_at, deleted_at, edited_at, pinned_at, reply_to, mentions, '
  + 'hub_reactions(user_id, emoji, removed_at), hub_attachments(id, name, mime, kind, size_bytes, duration_s, created_at, deleted_at)'

interface AttachmentRow {
  id: string; name: string; mime: string; kind: 'image' | 'audio' | 'file'
  size_bytes: number; duration_s: number | null; created_at: string; deleted_at: string | null
}

interface MessageRow {
  id: string; sender_id: string; body: string; client_id: string
  created_at: string; updated_at: string; deleted_at: string | null
  edited_at: string | null; pinned_at: string | null; reply_to: string | null; mentions: string[] | null
  hub_reactions: { user_id: string; emoji: string; removed_at: string | null }[] | null
  hub_attachments: AttachmentRow[] | null
}

interface Quote { sender: string; body: string }

const KIND_LABEL = { image: '📷 Photo', audio: '🎤 Voice note', file: '📎 File' } as const

function summary(m: Pick<MessageRow, 'body' | 'deleted_at' | 'hub_attachments'>): string {
  if (m.deleted_at) return 'Message deleted'
  if (m.body) return m.body.slice(0, 160)
  const first = m.hub_attachments?.[0]
  return first ? KIND_LABEL[first.kind] : ''
}

/** The messages being replied to, limited to what this reader may see. */
async function quotesFor(
  caller: Caller, channelId: string, rows: MessageRow[], floor: string | null, nameOf: (id: string | null) => string,
): Promise<Map<string, Quote>> {
  const ids = [...new Set(rows.map((r) => r.reply_to).filter((id): id is string => id !== null))]
  if (ids.length === 0) return new Map()
  let q = supabaseAdmin
    .from('hub_messages')
    .select('id, sender_id, body, deleted_at, hub_attachments(kind)')
    .eq('tenant_id', caller.tenantId)
    .eq('channel_id', channelId)
    .in('id', ids)
  if (floor) q = q.gte('created_at', floor)
  const found = (unwrap(await q) ?? []) as unknown as MessageRow[]
  return new Map(found.map((m) => [m.id, { sender: nameOf(m.sender_id), body: summary(m) }]))
}

function present(
  caller: Caller,
  kind: ChannelKind,
  membership: Membership | null,
  nameOf: (id: string | null) => string,
  quotes: Map<string, Quote>,
) {
  return (m: MessageRow) => {
    const gone = m.deleted_at !== null
    const rights = { kind, membership, senderId: m.sender_id, userId: caller.userId, mayBroadcast: mayBroadcast(caller) }
    return {
      id: m.id,
      clientId: m.client_id,
      mine: m.sender_id === caller.userId,
      sender: nameOf(m.sender_id),
      // A deleted message keeps its place; its words and files never leave the server.
      body: gone ? '' : m.body,
      deleted: gone,
      createdAt: m.created_at,
      edited: !gone && m.edited_at !== null,
      pinned: !gone && m.pinned_at !== null,
      mentionsMe: !gone && (m.mentions ?? []).includes(caller.userId),
      replyTo: gone || !m.reply_to
        ? null
        : { id: m.reply_to, ...(quotes.get(m.reply_to) ?? { sender: '', body: 'An earlier message' }) },
      attachments: gone ? [] : (m.hub_attachments ?? [])
        .filter((a) => a.deleted_at === null)
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
        .map((a) => ({ id: a.id, name: a.name, mime: a.mime, kind: a.kind, size: a.size_bytes, duration: a.duration_s })),
      reactions: gone ? [] : summariseReactions(m.hub_reactions ?? [], caller.userId),
      canDelete: !gone && canDeleteMessage(rights),
      canEdit: !gone && canEditMessage(rights),
    }
  }
}

/** Who is typing and how far each person has read. Not shared in announcements. */
async function activity(caller: Caller, channelId: string, kind: ChannelKind, nameOf: (id: string | null) => string) {
  if (kind === 'announcement') return { typing: [] as string[], reads: [] as { name: string; readAt: string }[] }
  const others = (await channelMembers(caller.tenantId, channelId))
    .filter((m) => m.left_at === null && m.user_id !== caller.userId)
  const at = Date.now()
  return {
    typing: others.filter((m) => isTyping(m.typing_at, at)).map((m) => nameOf(m.user_id)),
    reads: others.filter((m) => m.last_read_at !== null).map((m) => ({ name: nameOf(m.user_id), readAt: m.last_read_at as string })),
  }
}

/**
 * Two reads, one route:
 *  - no `since`: a page of history, newest page first (`before` pages back);
 *  - `since`: everything new or changed, for polling. Returns the next cursor,
 *    overlapped by a few seconds so a slow transaction is never skipped (the
 *    client merges by id, so repeats are harmless).
 */
export async function listMessages(caller: Caller, channelId: string, opts: { before?: string; since?: string }) {
  const startedAt = Date.now()
  const { channel, membership } = await loadChannel(caller, channelId)
  const floor = historyFloor(channel.kind, membership)
  const nameOf = nameMap(await hubPeople(caller.tenantId))

  let q = supabaseAdmin
    .from('hub_messages')
    .select(MESSAGE_COLUMNS)
    .eq('tenant_id', caller.tenantId)
    .eq('channel_id', channelId)
  if (floor) q = q.gte('created_at', floor)

  let rows: MessageRow[]
  let cursor = new Date(startedAt - 10_000).toISOString()
  let more = false
  let hasOlder = false
  if (opts.since) {
    rows = (unwrap(await q.gte('updated_at', opts.since).order('updated_at').limit(CHANGES_PAGE)) ?? []) as unknown as MessageRow[]
    more = rows.length === CHANGES_PAGE
    if (more) cursor = rows[rows.length - 1].updated_at
  } else {
    if (opts.before) q = q.lt('created_at', opts.before)
    const page = (unwrap(await q.order('created_at', { ascending: false }).limit(MESSAGE_PAGE + 1)) ?? []) as unknown as MessageRow[]
    hasOlder = page.length > MESSAGE_PAGE
    rows = page.slice(0, MESSAGE_PAGE).reverse()
  }
  const quotes = await quotesFor(caller, channelId, rows, floor, nameOf)
  return {
    messages: rows.map(present(caller, channel.kind, membership, nameOf, quotes)),
    cursor, more, hasOlder,
    ...(await activity(caller, channelId, channel.kind, nameOf)),
  }
}

export interface Delivery {
  recipients: string[]; title: string; body: string; channelId: string
  /** Everyone whose open chat screen should refresh now (incl. muted, and the sender's other tabs). */
  live?: string[]
}

export interface NewMessage {
  body: string
  clientId: string
  replyTo?: string
  mentions?: string[]
  attachmentIds?: string[]
}

/**
 * Post a message. Safe to retry with the same clientId: the repeat returns the
 * original and notifies nobody. The caller sends `delivery` after responding.
 */
export async function postMessage(caller: Caller, channelId: string, input: NewMessage) {
  const { channel, membership } = await loadChannel(caller, channelId)
  if (!canPost(channel.kind, membership, mayBroadcast(caller))) {
    throw new RouteError(403, 'Only people who publish announcements can post here.', 'forbidden')
  }
  const [people, members] = await Promise.all([hubPeople(caller.tenantId), channelMembers(caller.tenantId, channelId)])
  if (channel.kind === 'direct') {
    const peer = directPeer(channel.direct_key ?? '', caller.userId)
    if (!people.some((p) => p.userId === peer)) throw conflict('This person no longer has access to staff chat.')
  }
  const nameOf = nameMap(people)
  const floor = historyFloor(channel.kind, membership)
  if (input.replyTo) {
    const target = await loadMessage(caller, input.replyTo)
    if (target.channel.id !== channelId) throw badRequest('You can only reply to a message in this chat.')
  }
  // Only people who can read the chat can be named in it.
  const readers = new Set(channel.kind === 'announcement'
    ? people.map((p) => p.userId)
    : members.filter((m) => m.left_at === null).map((m) => m.user_id))
  const mentions = [...new Set(input.mentions ?? [])].filter((id) => readers.has(id) && id !== caller.userId)

  const made = await supabaseAdmin.rpc('hub_post_message', {
    p_tenant: caller.tenantId, p_channel: channelId, p_sender: caller.userId,
    p_body: input.body, p_client: input.clientId, p_reply_to: input.replyTo ?? null,
    p_mentions: mentions, p_attachments: [...new Set(input.attachmentIds ?? [])],
  })
  const shape = async (row: MessageRow) =>
    present(caller, channel.kind, membership, nameOf, await quotesFor(caller, channelId, [row], floor, nameOf))(row)
  const mine = () => supabaseAdmin
    .from('hub_messages')
    .select(MESSAGE_COLUMNS)
    .eq('tenant_id', caller.tenantId)
    .eq('channel_id', channelId)
    .eq('sender_id', caller.userId)
    .eq('client_id', input.clientId)
    .maybeSingle()

  const repeat = made.error?.code === '23505'
  if (made.error?.code === '23503') throw conflict('An attachment or reply is no longer available. Remove it and try again.')
  if (made.error && !repeat) throw made.error
  const row = unwrap(await mine(), { required: true }) as unknown as MessageRow
  if (repeat) return { message: await shape(row), delivery: null }

  const delivery: Delivery = {
    channelId,
    recipients: pushRecipients({
      kind: channel.kind,
      senderId: caller.userId,
      hubUsers: people.map((p) => p.userId),
      members: members.map((m) => ({ userId: m.user_id, leftAt: m.left_at, muted: m.muted })),
      mentions,
    }),
    ...pushText(channel.kind, channel.name, nameOf(caller.userId), summary(row)),
    live: channel.kind === 'announcement'
      ? people.map((p) => p.userId)
      : members.filter((m) => !m.left_at).map((m) => m.user_id as string),
  }
  // Sending ends "typing".
  unwrap(await supabaseAdmin.from('hub_members').update({ typing_at: null })
    .eq('tenant_id', caller.tenantId).eq('channel_id', channelId).eq('user_id', caller.userId))
  return { message: await shape(row), delivery }
}

export async function deliver(tenantId: string, d: Delivery): Promise<void> {
  await Promise.all([
    liveNotify(tenantId, d.live ?? d.recipients, d.channelId),
    pushToUsers(tenantId, d.recipients, { title: d.title, body: d.body, route: `/hub/${d.channelId}` }),
  ])
}

/** Find a message the caller may see, or 404. */
async function loadMessage(caller: Caller, messageId: string) {
  assertHubUser(caller)
  const msg = unwrap(await supabaseAdmin
    .from('hub_messages')
    .select('id, channel_id, sender_id, body, created_at, deleted_at')
    .eq('id', messageId)
    .eq('tenant_id', caller.tenantId)
    .maybeSingle(), { required: true, what: 'Message not found' })
  const access = await loadChannel(caller, msg.channel_id as string)
  const floor = historyFloor(access.channel.kind, access.membership)
  if (floor && Date.parse(msg.created_at as string) < Date.parse(floor)) throw notFound('Message not found')
  return { msg, ...access }
}

export async function setReaction(caller: Caller, messageId: string, emoji: string, on: boolean): Promise<void> {
  const { msg } = await loadMessage(caller, messageId)
  if (msg.deleted_at) throw conflict('That message was deleted.')
  if (on) {
    unwrap(await supabaseAdmin
      .from('hub_reactions')
      .upsert(
        { tenant_id: caller.tenantId, message_id: messageId, user_id: caller.userId, emoji, removed_at: null },
        { onConflict: 'message_id,user_id,emoji' },
      ))
    return
  }
  unwrap(await supabaseAdmin
    .from('hub_reactions')
    .update({ removed_at: now() })
    .eq('tenant_id', caller.tenantId)
    .eq('message_id', messageId)
    .eq('user_id', caller.userId)
    .eq('emoji', emoji))
}

/** Change your own words. The database keeps what was there before. */
export async function editMessage(caller: Caller, messageId: string, body: string): Promise<void> {
  const { msg, channel, membership } = await loadMessage(caller, messageId)
  if (msg.deleted_at) throw conflict('That message was deleted.')
  const allowed = canEditMessage({
    kind: channel.kind, membership, senderId: msg.sender_id as string, userId: caller.userId, mayBroadcast: mayBroadcast(caller),
  })
  if (!allowed) throw new RouteError(403, 'You can only edit your own messages.', 'forbidden')
  if (body === msg.body) return
  unwrap(await supabaseAdmin
    .from('hub_messages')
    .update({ body })
    .eq('id', messageId)
    .eq('tenant_id', caller.tenantId)
    .is('deleted_at', null))
}

export async function setPinned(caller: Caller, messageId: string, on: boolean): Promise<void> {
  const { msg, channel, membership } = await loadMessage(caller, messageId)
  if (msg.deleted_at) throw conflict('That message was deleted.')
  if (!canPin(channel.kind, membership, mayBroadcast(caller))) throw new RouteError(403, 'You cannot pin messages here.', 'forbidden')
  unwrap(await supabaseAdmin
    .from('hub_messages')
    .update({ pinned_at: on ? now() : null, pinned_by: on ? caller.userId : null })
    .eq('id', messageId)
    .eq('tenant_id', caller.tenantId))
}

export async function deleteMessage(caller: Caller, messageId: string): Promise<void> {
  const { msg, channel, membership } = await loadMessage(caller, messageId)
  const allowed = canDeleteMessage({
    kind: channel.kind, membership, senderId: msg.sender_id as string, userId: caller.userId, mayBroadcast: mayBroadcast(caller),
  })
  if (!allowed) throw new RouteError(403, 'You can only delete your own messages.', 'forbidden')
  unwrap(await supabaseAdmin
    .from('hub_messages')
    .update({ deleted_at: now(), deleted_by: caller.userId })
    .eq('id', messageId)
    .eq('tenant_id', caller.tenantId)
    .is('deleted_at', null))
}

// ─── Attachments ────────────────────────────────────────────────────────────

/** Store a file against a chat. Nobody else sees it until a message claims it. */
export async function addAttachment(caller: Caller, channelId: string, file: Blob, fileName: string, durationS: number | null) {
  const { channel, membership } = await loadChannel(caller, channelId)
  if (!canPost(channel.kind, membership, mayBroadcast(caller))) throw new RouteError(403, 'You cannot post in this chat.', 'forbidden')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = sniffAttachment(bytes, fileName)
  if (!type) throw badRequest('That kind of file cannot be sent. Photos, PDFs, Office files, text, CSV and voice notes are allowed.')
  // Our own R2 bucket (house rule: files on Cloudflare R2, not Supabase Storage).
  // Supabase Storage only when R2 is not bound or no link secret is set (local dev).
  const bucket = process.env.FILE_LINK_SECRET ? await filesBucket().catch(() => null) : null
  const storage = bucket ? 'r2' : 'supabase'
  const path = bucket
    ? `${caller.tenantId}/hub/${channelId}/${crypto.randomUUID()}.${type.ext}`
    : `${caller.tenantId}/${channelId}/${crypto.randomUUID()}.${type.ext}`
  if (bucket) {
    await bucket.put(path, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { httpMetadata: { contentType: type.mime } })
  } else {
    const stored = await supabaseAdmin.storage.from(HUB_BUCKET).upload(path, bytes, { contentType: type.mime, upsert: false })
    if (stored.error) throw stored.error
  }
  const row = unwrap(await supabaseAdmin
    .from('hub_attachments')
    .insert({
      tenant_id: caller.tenantId, channel_id: channelId, uploaded_by: caller.userId, path, storage,
      name: cleanFileName(fileName, type.ext), mime: type.mime, kind: type.kind, size_bytes: bytes.length,
      duration_s: type.kind === 'audio' ? durationS : null,
    })
    .select('id, name, mime, kind, size_bytes, duration_s')
    .single(), { required: true })
  return {
    id: row.id as string, name: row.name as string, mime: row.mime as string,
    kind: row.kind as 'image' | 'audio' | 'file', size: row.size_bytes as number, duration: row.duration_s as number | null,
  }
}

/** A short-lived link, issued only after the same checks as reading the message. */
export async function attachmentUrl(caller: Caller, attachmentId: string): Promise<string> {
  assertHubUser(caller)
  const gone = 'File not found'
  const a = unwrap(await supabaseAdmin
    .from('hub_attachments')
    .select('id, channel_id, message_id, uploaded_by, path, name, kind, storage')
    .eq('id', attachmentId)
    .eq('tenant_id', caller.tenantId)
    .is('deleted_at', null)
    .maybeSingle(), { required: true, what: gone })
  if (a.message_id) {
    const { msg } = await loadMessage(caller, a.message_id as string)
    if (msg.deleted_at) throw notFound(gone)
  } else {
    if (a.uploaded_by !== caller.userId) throw notFound(gone)
    await loadChannel(caller, a.channel_id as string)
  }
  if (a.storage === 'r2') {
    const secret = process.env.FILE_LINK_SECRET ?? ''
    const exp = Math.floor(Date.now() / 1000) + LINK_TTL_SECONDS
    const download = a.kind === 'file'
    const sig = await signLink(secret, { scope: 'hub', id: a.id as string, tenantId: caller.tenantId, exp, download })
    const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://adminos.co.za').replace(/\/$/, '')
    return `${base}/api/files/hub/${a.id}?t=${caller.tenantId}&exp=${exp}&d=${download ? 1 : 0}&sig=${sig}`
  }
  const { data, error } = await supabaseAdmin.storage
    .from(HUB_BUCKET)
    .createSignedUrl(a.path as string, 300, a.kind === 'file' ? { download: a.name as string } : undefined)
  if (error) throw notFound(gone)
  return data.signedUrl
}

// ─── Search ─────────────────────────────────────────────────────────────────

export async function searchMessages(caller: Caller, query: string, channelId?: string) {
  assertHubUser(caller)
  if (channelId) await loadChannel(caller, channelId)
  const [found, list] = await Promise.all([
    supabaseAdmin.rpc('hub_search', { p_tenant: caller.tenantId, p_user: caller.userId, p_query: query, p_channel: channelId ?? null }),
    listChannels(caller),
  ])
  const rows = (unwrap(found) ?? []) as { id: string; channel_id: string; sender_id: string; body: string; created_at: string }[]
  const nameOf = nameMap(await hubPeople(caller.tenantId))
  const titles = new Map(list.channels.map((c) => [c.id, c.title]))
  return rows.map((r) => ({
    id: r.id, channelId: r.channel_id, chat: titles.get(r.channel_id) ?? 'Chat',
    sender: nameOf(r.sender_id), body: r.body, createdAt: r.created_at,
  }))
}
