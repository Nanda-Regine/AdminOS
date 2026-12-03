import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  canAddMembers, canDeleteMessage, canPost, canRead, canRemoveMember, canRename,
  directKey, directPeer, historyFloor, isHubRole, mergeMessages, nextOwner,
  pushRecipients, pushText, summariseReactions, type Membership,
} from '../lib/hub/rules.ts'
import { can, DEFAULT_ROLE_PERMISSIONS, ROLES } from '../lib/auth/roleMatrix.ts'

const member: Membership = { role: 'member', joinedAt: '2026-12-01T08:00:00Z', leftAt: null }
const owner: Membership = { ...member, role: 'owner' }
const left: Membership = { ...member, leftAt: '2026-12-02T08:00:00Z' }

test('private chats are for participants only', () => {
  for (const kind of ['direct', 'team'] as const) {
    assert.equal(canRead(kind, null), false)
    assert.equal(canRead(kind, left), false)
    assert.equal(canRead(kind, member), true)
    assert.equal(canPost(kind, null, true), false, 'publishing rights must not open a private chat')
  }
})

test('announcements: everyone reads, only publishers post', () => {
  assert.equal(canRead('announcement', null), true)
  assert.equal(canPost('announcement', member, false), false)
  assert.equal(canPost('announcement', null, true), true)
})

test('every role may open chat except external clients; only broadcasters publish', () => {
  for (const role of ROLES) assert.equal(isHubRole(role), role !== 'client')
  const publishes = ROLES.filter((r) => can({ permissions: DEFAULT_ROLE_PERMISSIONS[r] }, 'hub.broadcast'))
  assert.deepEqual(publishes, ['owner', 'admin'])
})

test('team members see history from when they joined; other chats show it all', () => {
  assert.equal(historyFloor('team', member), member.joinedAt)
  assert.equal(historyFloor('direct', member), null)
  assert.equal(historyFloor('announcement', null), null)
})

test('only team chats can gain, lose or rename; only the owner removes others', () => {
  assert.equal(canAddMembers('team', member), true)
  assert.equal(canAddMembers('direct', member), false)
  assert.equal(canAddMembers('team', left), false)
  assert.equal(canRemoveMember('team', member, true), true)
  assert.equal(canRemoveMember('team', member, false), false)
  assert.equal(canRemoveMember('team', owner, false), true)
  assert.equal(canRemoveMember('direct', owner, true), false)
  assert.equal(canRename('team', member), false)
  assert.equal(canRename('team', owner), true)
})

test('delete: own messages; publishers may moderate announcements but not private chats', () => {
  const other = { senderId: 'b', userId: 'a', membership: member }
  assert.equal(canDeleteMessage({ ...other, kind: 'team', mayBroadcast: true }), false)
  assert.equal(canDeleteMessage({ ...other, kind: 'direct', mayBroadcast: true }), false)
  assert.equal(canDeleteMessage({ ...other, kind: 'announcement', mayBroadcast: true }), true)
  assert.equal(canDeleteMessage({ ...other, kind: 'team', senderId: 'a', mayBroadcast: false }), true)
  assert.equal(canDeleteMessage({ ...other, kind: 'team', senderId: 'a', membership: left, mayBroadcast: false }), false)
})

test('one direct chat per pair, whoever starts it', () => {
  assert.equal(directKey('b', 'a'), directKey('a', 'b'))
  assert.equal(directPeer(directKey('a', 'b'), 'a'), 'b')
  assert.equal(directPeer(directKey('a', 'b'), 'z'), null)
})

test('ownership passes to the longest-standing member only when no owner remains', () => {
  const rows = [
    { userId: 'new', role: 'member' as const, joinedAt: '2026-12-02T00:00:00Z' },
    { userId: 'old', role: 'member' as const, joinedAt: '2026-12-01T00:00:00Z' },
  ]
  assert.equal(nextOwner(rows), 'old')
  assert.equal(nextOwner([...rows, { userId: 'o', role: 'owner', joinedAt: '2026-12-03T00:00:00Z' }]), null)
  assert.equal(nextOwner([]), null)
})

test('push skips the sender, muted people, leavers and anyone who lost access', () => {
  const members = [
    { userId: 'me', leftAt: null, muted: false },
    { userId: 'ok', leftAt: null, muted: false },
    { userId: 'quiet', leftAt: null, muted: true },
    { userId: 'gone', leftAt: '2026-12-01', muted: false },
    { userId: 'fired', leftAt: null, muted: false },
  ]
  const hubUsers = ['me', 'ok', 'quiet', 'gone', 'bystander']
  assert.deepEqual(pushRecipients({ kind: 'team', senderId: 'me', hubUsers, members }), ['ok'])
  assert.deepEqual(pushRecipients({ kind: 'announcement', senderId: 'me', hubUsers, members }), ['ok', 'gone', 'bystander'])
})

test('push text names the sender and stays short', () => {
  assert.deepEqual(pushText('direct', null, 'Thandi', 'hi'), { title: 'Thandi', body: 'hi' })
  assert.deepEqual(pushText('team', 'Drivers', 'Thandi', 'hi'), { title: 'Drivers', body: 'Thandi: hi' })
  assert.ok(pushText('direct', null, 'T', 'x'.repeat(500)).body.length <= 140)
})

test('reactions are counted without removed ones', () => {
  const rows = [
    { user_id: 'a', emoji: '👍', removed_at: null },
    { user_id: 'b', emoji: '👍', removed_at: null },
    { user_id: 'c', emoji: '🎉', removed_at: '2026-12-01' },
    { user_id: 'c', emoji: '<script>', removed_at: null },
  ]
  assert.deepEqual(summariseReactions(rows, 'a'), [{ emoji: '👍', count: 2, mine: true }])
})

test('merging a poll replaces changed messages and keeps time order', () => {
  const a = { id: '1', createdAt: '2026-12-01T10:00:00Z', body: 'a' }
  const b = { id: '2', createdAt: '2026-12-01T11:00:00Z', body: 'b' }
  const merged = mergeMessages([b], [a, { ...b, body: 'edited' }])
  assert.deepEqual(merged.map((m) => m.body), ['a', 'edited'])
  const same = [a]
  assert.equal(mergeMessages(same, []), same)
})

test('hub tables are service-role only and never hard-deleted by the app', () => {
  const sql = readFileSync('supabase/migrations/20261203_hub_staff_chat.sql', 'utf8')
  for (const t of ['hub_channels', 'hub_members', 'hub_messages', 'hub_reactions']) {
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${t}\\s+ENABLE ROW LEVEL SECURITY`))
  }
  assert.doesNotMatch(sql, /CREATE POLICY/)
  assert.doesNotMatch(sql, /GRANT [^;]*DELETE/)
  assert.doesNotMatch(readFileSync('lib/hub/server.ts', 'utf8'), /\.delete\(\)/)
})
