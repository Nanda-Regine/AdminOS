// Custom Worker entry (wrangler.jsonc "main"). Re-uses the OpenNext fetch handler and adds
// scheduled() for the Cron Trigger that replaced the Vercel cron.
// Docs: https://opennext.js.org/cloudflare/howtos/custom-worker
import { default as handler } from './.open-next/worker.js'
import { verifyLink } from './lib/storage/signedLink'

const CRON_ROUTES: Record<string, { path: string; method: string }> = {
  '0 3 * * *': { path: '/api/health', method: 'GET' },
  // Our own scheduler tick (lib/scheduler): runs whatever jobs are due.
  '*/5 * * * *': { path: '/api/internal/scheduler', method: 'POST' },
}

// Live staff chat (lib/hub/liveObject): /hub-live?u=&t=&exp=&sig= opens a WebSocket on
// the business's HubLive object. The 5-minute ticket from /api/hub/live is the
// credential (HMAC, FILE_LINK_SECRET); the socket only ever carries "chat X changed".
async function hubLive(request: Request, env: any): Promise<Response> {
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
  if (!env.HUB_LIVE) return new Response('Live chat is off', { status: 503 })
  const q = new URL(request.url).searchParams
  const userId = q.get('u') ?? ''
  const tenantId = q.get('t') ?? ''
  const exp = Number(q.get('exp'))
  const ok = /^[0-9a-f-]{36}$/i.test(userId) && /^[0-9a-f-]{36}$/i.test(tenantId) &&
    await verifyLink(env.FILE_LINK_SECRET ?? '', { scope: 'hub-live', id: userId, tenantId, exp, download: false }, q.get('sig') ?? '', Math.floor(Date.now() / 1000))
  if (!ok) return new Response('Ticket expired', { status: 403 })
  const stub = env.HUB_LIVE.get(env.HUB_LIVE.idFromName(tenantId))
  const headers = new Headers(request.headers)
  headers.set('x-hub-user', userId)
  return stub.fetch(new Request('https://hub-live/connect', { headers }))
}

export default {
  async fetch(request: Request, env: any, ctx: any) {
    if (new URL(request.url).pathname === '/hub-live') return hubLive(request, env)
    return handler.fetch(request, env, ctx)
  },

  async scheduled(controller: { cron: string }, env: any, ctx: any) {
    const route = CRON_ROUTES[controller.cron]
    if (!route) return
    const { path, method } = route
    const req = new Request(`https://adminos.co.za${path}`, {
      method,
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
    })
    const res = await handler.fetch(req, env, ctx)
    if (!res.ok) console.error(`cron ${path} -> ${res.status}`)
  },
}

export { DOQueueHandler, DOShardedTagCache } from './.open-next/worker.js'
export { HubLive } from './lib/hub/liveObject'
