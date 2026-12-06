import test from 'node:test'
import assert from 'node:assert/strict'
import { vapidAuthorization, publicKeyFromJwk, parseVapidJwk, type VapidJwk } from '../lib/push/vapid.ts'
import { webUrlFor, isAllowedPushEndpoint } from '../lib/push/url.ts'

async function newKey(): Promise<VapidJwk> {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  return (await crypto.subtle.exportKey('jwk', k.privateKey)) as VapidJwk
}

test('the signed token verifies against the public key we hand the browser', async () => {
  const jwk = await newKey()
  const now = 1_800_000_000_000
  const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', 'mailto:a@b.co', jwk, now)
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header)
  assert.ok(m, 'header shape')
  const [, h, c, sig, k] = m
  assert.equal(k, publicKeyFromJwk(jwk))
  assert.equal(Buffer.from(k, 'base64url').length, 65)
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString())
  assert.equal(claims.aud, 'https://fcm.googleapis.com')
  assert.equal(claims.sub, 'mailto:a@b.co')
  assert.equal(claims.exp, Math.floor(now / 1000) + 12 * 3600)
  const pub = await crypto.subtle.importKey('raw', Buffer.from(k, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, Buffer.from(sig, 'base64url'), new TextEncoder().encode(`${h}.${c}`))
  assert.equal(ok, true)
  assert.equal(Buffer.from(sig, 'base64url').length, 64)
})

test('a bad or missing key is rejected quietly, never thrown', () => {
  assert.equal(parseVapidJwk(undefined), null)
  assert.equal(parseVapidJwk('not json'), null)
  assert.equal(parseVapidJwk(JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'a', y: 'b' })), null)
})

test('mobile routes map to a sensible web page', () => {
  assert.equal(webUrlFor('/hub/123'), '/dashboard/hub')
  assert.equal(webUrlFor('/notifications'), '/dashboard')
  assert.equal(webUrlFor('/dashboard/leave'), '/dashboard/leave')
  assert.equal(webUrlFor(undefined), '/dashboard')
  assert.equal(webUrlFor('//evil.com'), '/dashboard')
})

test('only real browser push services are accepted as endpoints', () => {
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true)
  assert.equal(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc'), true)
  assert.equal(isAllowedPushEndpoint('https://db5p.notify.windows.com/?token=abc'), true)
  assert.equal(isAllowedPushEndpoint('https://web.push.apple.com/abc'), true)
  for (const bad of [
    'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evil.com/fcm.googleapis.com',
    'https://localhost/x', 'https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com:8443/x',
    'https://user:pw@fcm.googleapis.com/x', 'not a url', '',
  ]) assert.equal(isAllowedPushEndpoint(bad), false, bad)
})
