import test from 'node:test'
import assert from 'node:assert/strict'
import { normaliseMessage, normaliseRoute, fingerprintOf, trimStack } from '../lib/observe/fingerprint.ts'

test('the same error with different ids and numbers groups together', async () => {
  const a = await fingerprintOf('api', 'Invoice 8f3a1c2e-1111-4222-8333-444455556666 not found (row 12)', '/api/invoices/12')
  const b = await fingerprintOf('api', 'Invoice a91b7c2e-9999-4222-8333-444455556666 not found (row 977)', '/api/invoices/977?x=1')
  assert.equal(a, b)
})

test('different errors, sources or routes stay apart', async () => {
  const base = await fingerprintOf('api', 'Boom', '/api/a')
  assert.notEqual(base, await fingerprintOf('api', 'Bang', '/api/a'))
  assert.notEqual(base, await fingerprintOf('web', 'Boom', '/api/a'))
  assert.notEqual(base, await fingerprintOf('api', 'Boom', '/api/b'))
})

test('quoted values and whitespace are normalised', () => {
  assert.equal(normaliseMessage("column 'secret_name' missing"), 'column <v> missing')
  assert.equal(normaliseMessage('a   b\n c'), 'a b c')
})

test('routes lose query strings and ids', () => {
  assert.equal(normaliseRoute('/dashboard/invoices/42?tab=x'), '/dashboard/invoices/:n')
  assert.equal(normaliseRoute(null), '')
})

test('stacks are cut short', () => {
  assert.equal(trimStack(null), null)
  assert.equal(trimStack(Array(30).fill('at x').join('\n'))!.split('\n').length, 8)
})
