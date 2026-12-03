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
  canAddMembers, canDeleteMessage, canPost, canRead, canRemoveMember, canRename,
  directKey, directPeer, historyFloor, isHubRole, nextOwner, pushRecipients, pushText, summariseReactions,
  type ChannelKind, type MemberRole, type Membership,
} from '@/lib/hub/rules'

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
    .select('user_id, role, joined_at, left_at, muted')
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
    .select('user_id, role, joined_at, left_at, muted')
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
  const [members, people] = await Promise.all([
    channel.kind === 'announcement' ? Promise.resolve([]) : channelMembers(caller.tenantId, channelId),
    hubPeople(caller.tenantId),
  ])
  const nameOf = nameMap(people)
  return {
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
  change: { read?: true; muted?: boolean; name?: string },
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

const MESSAGE_COLUMNS = 'id, sender_id, body, client_id, created_at, updated_at, deleted_at, hub_reactions(user_id, emoji, removed_at)'

interface MessageRow {
  id: string; sender_id: string; body: string; client_id: string
  created_at: string; updated_at: string; deleted_at: string | null
  hub_reactions: { user_id: string; emoji: string; removed_at: string | null }[] | null
}

function present(
  caller: Caller,
  kind: ChannelKind,
  membership: Membership | null,
  nameOf: (id: string | null) => string,
) {
  return (m: MessageRow) => ({
    id: m.id,
    clientId: m.client_id,
    mine: m.sender_id === caller.userId,
    sender: nameOf(m.sender_id),
    // A deleted message keeps its place; its words never leave the server.
    body: m.deleted_at ? '' : m.body,
    deleted: m.deleted_at !== null,
    createdAt: m.created_at,
    reactions: m.deleted_at ? [] : summariseReactions(m.hub_reactions ?? [], caller.userId),
    canDelete: !m.deleted_at && canDeleteMessage({
      kind, membership, senderId: m.sender_id, userId: caller.userId, mayBroadcast: mayBroadcast(caller),
    }),
  })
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
  const shape = present(caller, channel.kind, membership, nameOf)

  let q = supabaseAdmin
    .from('hub_messages')
    .select(MESSAGE_COLUMNS)
    .eq('tenant_id', caller.tenantId)
    .eq('channel_id', channelId)
  if (floor) q = q.gte('created_at', floor)

  const overlap = new Date(startedAt - 10_000).toISOString()
  if (opts.since) {
    const rows = (unwrap(await q.gte('updated_at', opts.since).order('updated_at').limit(CHANGES_PAGE)) ?? []) as unknown as MessageRow[]
    const more = rows.length === CHANGES_PAGE
    return { messages: rows.map(shape), cursor: more ? rows[rows.length - 1].updated_at : overlap, more, hasOlder: false }
  }

  if (opts.before) q = q.lt('created_at', opts.before)
  const rows = (unwrap(await q.order('created_at', { ascending: false }).limit(MESSAGE_PAGE + 1)) ?? []) as unknown as MessageRow[]
  return {
    messages: rows.slice(0, MESSAGE_PAGE).reverse().map(shape),
    cursor: overlap,
    more: false,
    hasOlder: rows.length > MESSAGE_PAGE,
  }
}

export interface Delivery { recipients: string[]; title: string; body: string; channelId: string }

/**
 * Post a message. Safe to retry with the same clientId: the repeat returns the
 * original and notifies nobody. The caller sends `delivery` after responding.
 */
export async function postMessage(caller: Caller, channelId: string, body: string, clientId: string) {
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
  const shape = present(caller, channel.kind, membership, nameOf)

  const made = await supabaseAdmin
    .from('hub_messages')
    .insert({ tenant_id: caller.tenantId, channel_id: channelId, sender_id: caller.userId, body, client_id: clientId })
    .select(MESSAGE_COLUMNS)
    .single()
  if (made.error?.code === '23505') {
    const first = unwrap(await supabaseAdmin
      .from('hub_messages')
      .select(MESSAGE_COLUMNS)
      .eq('tenant_id', caller.tenantId)
      .eq('channel_id', channelId)
      .eq('sender_id', caller.userId)
      .eq('client_id', clientId)
      .maybeSingle(), { required: true }) as unknown as MessageRow
    return { message: shape(first), delivery: null }
  }
  const row = unwrap(made, { required: true }) as unknown as MessageRow

  const delivery: Delivery = {
    channelId,
    recipients: pushRecipients({
      kind: channel.kind,
      senderId: caller.userId,
      hubUsers: people.map((p) => p.userId),
      members: members.map((m) => ({ userId: m.user_id, leftAt: m.left_at, muted: m.muted })),
    }),
    ...pushText(channel.kind, channel.name, nameOf(caller.userId), body),
  }
  return { message: shape(row), delivery }
}

export async function deliver(tenantId: string, d: Delivery): Promise<void> {
  await pushToUsers(tenantId, d.recipients, { title: d.title, body: d.body, route: `/hub/${d.channelId}` })
}

/** Find a message the caller may see, or 404. */
async function loadMessage(caller: Caller, messageId: string) {
  assertHubUser(caller)
  const msg = unwrap(await supabaseAdmin
    .from('hub_messages')
    .select('id, channel_id, sender_id, created_at, deleted_at')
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
