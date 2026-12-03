import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { businessFrom, renderEmail } from '../lib/email/layout.ts'
import { authEmails, businessEmail, setupGuideEmail, stripSubjectLine, trialNudgeEmail } from '../lib/email/templates.ts'
import { signUnsubscribe, verifyUnsubscribe } from '../lib/email/unsubscribe.ts'
import { sampleEmails } from '../lib/email/samples.ts'
import { trialNudgeDay } from '../lib/billing/trialNudgeDays.ts'

test('trial reminders fire 7, 3 and 1 days out, and on no other day', () => {
  const now = Date.parse('2026-12-01T07:00:00Z')
  const inDays = (d: number) => new Date(now + d * 86_400_000 - 3_600_000).toISOString()
  assert.deepEqual([8, 7, 6, 4, 3, 2, 1, 0, -1].map((d) => trialNudgeDay(inDays(d), now)), [null, 7, null, null, 3, null, 1, null, null])
  assert.equal(trialNudgeDay(null, now), null)
})

test('user text is escaped in HTML and left alone in plain text', () => {
  const e = businessEmail({ subject: 's', body: '<script>alert(1)</script> & "co"', business: { name: '<b>Evil</b>' } })
  assert.ok(!e.html.includes('<script>'))
  assert.ok(!e.html.includes('<b>Evil'))
  assert.ok(e.html.includes('&lt;script&gt;'))
  assert.ok(e.text.includes('<script>alert(1)</script> & "co"'))
})

test('a javascript: link is refused', () => {
  assert.throws(() => renderEmail({ preheader: 'p', paragraphs: [], cta: { label: 'x', url: 'javascript:alert(1)' } }))
})

test('business mail carries their name and "Sent with AdminOS", not the mascot', () => {
  const e = businessEmail({ subject: 's', body: 'Hello', business: { name: 'Thandi Bakery' } })
  assert.ok(e.html.includes('Thandi Bakery'))
  assert.ok(e.html.includes('Sent with'))
  assert.ok(!e.html.includes('alt="Nia"'))
  assert.ok(!e.html.includes('Stop these emails'))
})

test('AdminOS mail shows Nia; marketing mail shows how to stop it', () => {
  const e = setupGuideEmail({ ownerName: 'T', businessName: 'B', unsubscribeUrl: 'https://www.adminos.co.za/unsubscribe?t=abc' })
  assert.ok(e.html.includes('alt="Nia"'))
  assert.ok(e.html.includes('unsubscribe?t=abc'))
  assert.ok(e.text.includes('Unsubscribe: https://www.adminos.co.za/unsubscribe?t=abc'))
})

test('the drafted "Subject:" line is not sent inside the body', () => {
  assert.equal(stripSubjectLine('Subject: Hello\n\nHi Sipho,'), 'Hi Sipho,')
  assert.equal(stripSubjectLine('**Subject:** Hello\n\nHi'), 'Hi')
  assert.equal(stripSubjectLine('Hi\nSubject: kept mid-body'), 'Hi\nSubject: kept mid-body')
})

test('one day is singular', () => {
  const e = trialNudgeEmail({ ownerName: 'T', businessName: 'B', daysRemaining: 1, conversations: 0, invoices: 0, documents: 0 })
  assert.ok(e.subject.endsWith('in 1 day'))
})

test('a business name cannot forge the From header', () => {
  const from = businessFrom('Bank" <evil@x.com>\r\nBcc: y@z.com', 'AdminOS <hello@adminos.co.za>')
  assert.equal((from.match(/</g) ?? []).length, 1)
  assert.ok(from.endsWith('<hello@adminos.co.za>'))
  assert.ok(!/[\r\n]/.test(from))
  assert.equal(businessFrom('Thandi', 'hello@adminos.co.za'), '"Thandi via AdminOS" <hello@adminos.co.za>')
})

test('unsubscribe tokens round-trip and cannot be altered', () => {
  const token = signUnsubscribe({ kind: 'contact', tenantId: 't1', email: ' Sipho@Example.co.za ' }, 'k')
  assert.deepEqual(verifyUnsubscribe(token, 'k'), { kind: 'contact', tenantId: 't1', email: 'sipho@example.co.za' })
  assert.deepEqual(verifyUnsubscribe(signUnsubscribe({ kind: 'owner', tenantId: 't2' }, 'k'), 'k'), { kind: 'owner', tenantId: 't2' })
  assert.equal(verifyUnsubscribe(token, 'other'), null)
  const forged = Buffer.from(JSON.stringify(['o', 'victim'])).toString('base64url')
  assert.equal(verifyUnsubscribe(`${forged}.${token.split('.')[1]}`, 'k'), null)
  for (const bad of [null, '', 'x', 'a.b.c', `${token}x`]) assert.equal(verifyUnsubscribe(bad, 'k'), null)
})

test('committed Supabase templates match the source (re-run scripts/build-auth-emails.mjs)', () => {
  for (const [name, email] of Object.entries(authEmails())) {
    const file = readFileSync(new URL(`../supabase/templates/${name}.html`, import.meta.url), 'utf8')
    assert.equal(file.replace(/\r\n/g, '\n'), email.html, name)
  }
})

test('every account email keeps its Supabase variable', () => {
  const all = authEmails()
  for (const [name, e] of Object.entries(all)) {
    assert.ok(e.html.includes(name === 'reauthentication' ? '{{ .Token }}' : '{{ .ConfirmationURL }}'), name)
  }
  assert.ok(sampleEmails().length >= 12)
})
