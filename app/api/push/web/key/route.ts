import { withRoute } from '@/lib/api/withRoute'
import { parseVapidJwk, publicKeyFromJwk } from '@/lib/push/vapid'

export const runtime = 'nodejs'

// GET /api/push/web/key — the public key the browser subscribes with (null = not set up yet).
export const GET = withRoute({ action: 'push.web' }, async () => {
  const jwk = parseVapidJwk(process.env.VAPID_PRIVATE_JWK)
  return { publicKey: jwk ? publicKeyFromJwk(jwk) : null }
})
