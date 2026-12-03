/**
 * Signed unsubscribe links. The token is the only credential (recipients have no
 * login), so it is an HMAC over exactly who is opting out of what, and nothing
 * can be changed without breaking it. Links do not expire: an old email must
 * still be able to unsubscribe.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import { SITE_URL } from './layout.ts'

export type Unsubscribe =
  /** A business owner opting out of AdminOS tips and trial reminders. */
  | { kind: 'owner'; tenantId: string }
  /** A contact opting out of one business's marketing email. */
  | { kind: 'contact'; tenantId: string; email: string }

function linkSecret(): string {
  const s = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!s) throw new Error('No secret available to sign email links.')
  return s
}

const mac = (payload: string, secret: string) =>
  createHmac('sha256', secret).update(`adminos-email-unsubscribe:${payload}`).digest('base64url')

export function signUnsubscribe(u: Unsubscribe, secret = linkSecret()): string {
  const data = u.kind === 'owner' ? ['o', u.tenantId] : ['c', u.tenantId, u.email.trim().toLowerCase()]
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url')
  return `${payload}.${mac(payload, secret)}`
}

export function verifyUnsubscribe(token: string | null | undefined, secret = linkSecret()): Unsubscribe | null {
  if (!token || token.length > 1000) return null
  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra !== undefined) return null
  const expected = Buffer.from(mac(payload, secret))
  const given = Buffer.from(signature)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  const [kind, tenantId, email] = JSON.parse(Buffer.from(payload, 'base64url').toString()) as string[]
  if (kind === 'o') return { kind: 'owner', tenantId }
  if (kind === 'c') return { kind: 'contact', tenantId, email }
  return null
}

/** The page a person lands on (footer link). */
export const unsubscribePageUrl = (token: string) => `${SITE_URL}/unsubscribe?t=${token}`
/** The one-click endpoint mail apps POST to (List-Unsubscribe header). */
export const unsubscribePostUrl = (token: string) => `${SITE_URL}/api/unsubscribe?t=${token}`
