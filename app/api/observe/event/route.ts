import { z } from 'zod'
import { withRoute } from '@/lib/api/withRoute'
import { trackEvent } from '@/lib/observe/server'

export const runtime = 'nodejs'

const schema = z.object({
  name: z.enum(['pageview']),
  path: z.string().max(200),
})

// POST /api/observe/event — our own page-view counter (consent-gated in the browser).
export const POST = withRoute({ action: 'observe.report', body: schema, rateLimit: 'api' }, async ({ ctx, body }) => {
  await trackEvent(body.name, { tenantId: ctx.tenantId, userId: ctx.userId, path: body.path })
  return { ok: true }
})
