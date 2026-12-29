/**
 * Short-lived signed links for files in our own R2 bucket (Dec 29 2026). R2 bindings
 * have no presigned URLs, and the phone app opens chat files by URL, so AdminOS signs
 * its own: HMAC-SHA256 over "<scope>:<id>:<tenant>:<exp>:<download>" with
 * FILE_LINK_SECRET. The serving route re-checks the row; the link only proves the
 * access check already passed for this file, for a few minutes. Web Crypto only:
 * runs on Workers and in Node tests. No imports.
 */
export const LINK_TTL_SECONDS = 300

export interface LinkClaims { scope: string; id: string; tenantId: string; exp: number; download: boolean }

const enc = new TextEncoder()
const payload = (c: LinkClaims) => `${c.scope}:${c.id}:${c.tenantId}:${c.exp}:${c.download ? 1 : 0}`

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)))
  let s = ''
  for (const b of sig) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function signLink(secret: string, c: LinkClaims): Promise<string> {
  if (!secret || secret.length < 32) throw new Error('FILE_LINK_SECRET must be at least 32 characters')
  return hmac(secret, payload(c))
}

/** Constant-time compare of the signature, then the expiry. */
export async function verifyLink(secret: string, c: LinkClaims, sig: string, nowSec: number): Promise<boolean> {
  if (!secret || secret.length < 32 || !sig) return false
  if (!Number.isFinite(c.exp) || c.exp < nowSec || c.exp > nowSec + LINK_TTL_SECONDS + 60) return false
  const want = await hmac(secret, payload(c))
  if (want.length !== sig.length) return false
  let diff = 0
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i)
  return diff === 0
}
