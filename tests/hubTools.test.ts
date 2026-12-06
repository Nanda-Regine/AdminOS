import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { canEditMessage, canPin, isEmoji, isTyping, pushRecipients, summariseReactions, typingLabel, REACTIONS, type Membership } from '../lib/hub/rules.ts'
import { sniffAttachment, cleanFileName, MAX_ATTACHMENT_BYTES } from '../lib/hub/files.ts'
import { parts, mentionedIds, mentionQuery } from '../lib/hub/text.ts'
import { ACCENTS, DEFAULT_PREFS, readPrefs } from '../lib/hub/themes.ts'
import { EMOJI_GROUPS } from '../lib/hub/emoji.ts'

const member: Membership = { role: 'member', joinedAt: '2026-12-01T08:00:00Z', leftAt: null }
const bytes = (...v: (number | string)[]) =>
  new Uint8Array(v.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])))

test('every offered emoji is accepted as a reaction; text and markup are not', () => {
  for (const e of [...REACTIONS, ...EMOJI_GROUPS.flatMap((g) => g.emoji), '👍🏾', '👨‍👩‍👧', '🇿🇦', '1️⃣']) {
    assert.ok(isEmoji(e), `rejected ${e}`)
  }
  for (const bad of ['', 'a', '1', 'ok', '<b>', '👍👍', '👍 ', '❤️x']) assert.equal(isEmoji(bad), false, `accepted ${JSON.stringify(bad)}`)
})

test('reactions of any emoji are counted, most used first', () => {
  const rows = [
    { user_id: 'a', emoji: '🚀', removed_at: null },
    { user_id: 'b', emoji: '🚀', removed_at: null },
    { user_id: 'a', emoji: '👍', removed_at: null },
  ]
  assert.deepEqual(summariseReactions(rows, 'b').map((r) => [r.emoji, r.count, r.mine]), [['🚀', 2, true], ['👍', 1, false]])
})

test('only your own words can be edited; publishers cannot rewrite other people', () => {
  const base = { kind: 'announcement' as const, membership: member, userId: 'a', mayBroadcast: true }
  assert.equal(canEditMessage({ ...base, senderId: 'b' }), false)
  assert.equal(canEditMessage({ ...base, senderId: 'a' }), true)
  assert.equal(canEditMessage({ ...base, senderId: 'a', mayBroadcast: false }), false)
  assert.equal(canPin('announcement', member, false), false)
  assert.equal(canPin('team', member, false), true)
  assert.equal(canPin('team', null, true), false)
})

test('a mention gets through a mute but never reaches someone outside the chat', () => {
  const members = [{ userId: 'quiet', leftAt: null, muted: true }, { userId: 'me', leftAt: null, muted: false }]
  const hubUsers = ['me', 'quiet', 'outsider']
  assert.deepEqual(pushRecipients({ kind: 'team', senderId: 'me', hubUsers, members, mentions: ['quiet', 'outsider'] }), ['quiet'])
})

test('typing fades after a few seconds', () => {
  const now = Date.parse('2026-12-04T10:00:10Z')
  assert.equal(isTyping('2026-12-04T10:00:05Z', now), true)
  assert.equal(isTyping('2026-12-04T10:00:00Z', now), false)
  assert.equal(isTyping(null, now), false)
  assert.equal(typingLabel(['A', 'B']), 'A and B are typing…')
})

test('file type comes from the bytes, not the name', () => {
  assert.equal(sniffAttachment(bytes(0xff, 0xd8, 0xff, 0xe0), 'x.exe')?.mime, 'image/jpeg')
  assert.equal(sniffAttachment(bytes('%PDF-1.7'), 'a.pdf')?.kind, 'file')
  assert.equal(sniffAttachment(bytes(0x50, 0x4b, 0x03, 0x04), 'a.xlsx')?.ext, 'xlsx')
  assert.equal(sniffAttachment(bytes(0x50, 0x4b, 0x03, 0x04), 'a.apk'), null)
  assert.equal(sniffAttachment(bytes(0x1a, 0x45, 0xdf, 0xa3), 'voice-note.webm')?.kind, 'audio')
  assert.equal(sniffAttachment(bytes(0, 0, 0, 24, 'ftypM4A '), 'voice-note.m4a')?.kind, 'audio')
  assert.equal(sniffAttachment(bytes(0, 0, 0, 24, 'ftypheic'), 'photo.heic'), null)
  assert.equal(sniffAttachment(bytes('<svg onload=alert(1)>'), 'x.svg'), null)
  assert.equal(sniffAttachment(bytes('<html><script>'), 'x.png'), null)
  assert.equal(sniffAttachment(bytes('MZ', 0, 0), 'x.txt'), null)
  assert.equal(sniffAttachment(bytes('a,b\n1,2'), 'x.csv')?.mime, 'text/csv')
})

test('file names are stripped of paths and direction tricks', () => {
  assert.equal(cleanFileName('../../etc/passwd', 'txt'), 'passwd')
  assert.equal(cleanFileName('invoice‮fdp.exe', 'pdf'), 'invoicefdp.exe')
  assert.equal(cleanFileName('   ', 'jpg'), 'file.jpg')
  assert.ok(cleanFileName('a'.repeat(400), 'pdf').length <= 160)
})

test('the upload ceiling fits under the request body limit and the bucket', () => {
  assert.ok(MAX_ATTACHMENT_BYTES < 10 * 1024 * 1024)
  assert.match(readFileSync('supabase/migrations/20261204_hub_chat_tools.sql', 'utf8'), /'hub-attachments', 'hub-attachments', false, 10485760/)
})

test('links and mentions are split out; only http(s) becomes a link', () => {
  assert.deepEqual(parts('see https://adminos.co.za/x. @Sam Lee ok', ['Sam', 'Sam Lee']), [
    { type: 'text', value: 'see ' },
    { type: 'link', value: 'https://adminos.co.za/x' },
    { type: 'text', value: '. ' },
    { type: 'mention', value: '@Sam Lee' },
    { type: 'text', value: ' ok' },
  ])
  assert.equal(parts('javascript:alert(1)')[0].type, 'text')
  assert.equal(parts('a (b) @Jo (x)', ['Jo (x)'])[1].value, '@Jo (x)')
  const people = [{ userId: '1', name: 'Sam' }, { userId: '2', name: 'Sam Lee' }]
  assert.deepEqual(mentionedIds('hi @Sam Lee', people), ['2'])
  assert.deepEqual(mentionQuery('hello @th', 9), { start: 6, query: 'th' })
  assert.equal(mentionQuery('mail me@x', 9), null)
})

test('appearance settings fall back safely and every accent keeps white text readable', () => {
  assert.deepEqual(readPrefs('not json'), DEFAULT_PREFS)
  assert.deepEqual(readPrefs('{"accent":"url(x)","textSize":"large","sounds":1}'), { ...DEFAULT_PREFS, textSize: 'large' })
  for (const a of ACCENTS) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(a.color.slice(i, i + 2), 16) / 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    const contrast = 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
    assert.ok(contrast >= 4.5, `${a.id} contrast ${contrast.toFixed(2)}`)
  }
})
