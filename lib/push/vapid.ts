/**
 * VAPID (RFC 8292) for web push, with the platform's own WebCrypto: no library.
 * The private key lives in the VAPID_PRIVATE_JWK secret; the public key the
 * browser needs is derived from it, so there is only one value to store.
 */

const enc = new TextEncoder()
const b64u = (bytes: ArrayBuffer | Uint8Array) =>
  Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString('base64url')

export interface VapidJwk { kty: 'EC'; crv: 'P-256'; x: string; y: string; d: string }

/** The uncompressed public key (0x04 || x || y) as base64url: the browser's applicationServerKey. */
export function publicKeyFromJwk(jwk: VapidJwk): string {
  return b64u(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]))
}

export function parseVapidJwk(raw: string | undefined): VapidJwk | null {
  if (!raw) return null
  try {
    const j = JSON.parse(raw) as Partial<VapidJwk>
    return j.kty === 'EC' && j.crv === 'P-256' && j.x && j.y && j.d ? (j as VapidJwk) : null
  } catch { return null }
}

/** The Authorization header for one push-service request. Valid for 12 hours. */
export async function vapidAuthorization(endpoint: string, subject: string, jwk: VapidJwk, nowMs = Date.now()): Promise<string> {
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const header = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = b64u(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(nowMs / 1000) + 12 * 3600,
    sub: subject,
  })))
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`))
  return `vapid t=${header}.${claims}.${b64u(signature)}, k=${publicKeyFromJwk(jwk)}`
}
