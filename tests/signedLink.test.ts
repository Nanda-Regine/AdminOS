import { test } from 'node:test'
import assert from 'node:assert/strict'
import { signLink, verifyLink } from '../lib/storage/signedLink.ts'

const SECRET = 'x'.repeat(40)
const NOW = 1_800_000_000
const c = { scope: 'hub', id: '11111111-1111-1111-1111-111111111111', tenantId: '22222222-2222-2222-2222-222222222222', exp: NOW + 300, download: false }

test('a fresh link verifies; tampering, expiry and other tenants do not', async () => {
  const sig = await signLink(SECRET, c)
  assert.equal(await verifyLink(SECRET, c, sig, NOW), true)
  assert.equal(await verifyLink(SECRET, { ...c, tenantId: '33333333-3333-3333-3333-333333333333' }, sig, NOW), false)
  assert.equal(await verifyLink(SECRET, { ...c, download: true }, sig, NOW), false)
  assert.equal(await verifyLink(SECRET, c, sig, NOW + 301), false)
  assert.equal(await verifyLink('y'.repeat(40), c, sig, NOW), false)
  assert.equal(await verifyLink(SECRET, { ...c, exp: NOW + 86_400 }, await signLink(SECRET, { ...c, exp: NOW + 86_400 }), NOW), false, 'no long-lived links')
})

test('a short secret is refused', async () => {
  await assert.rejects(() => signLink('short', c))
  assert.equal(await verifyLink('short', c, 'abc', NOW), false)
})
