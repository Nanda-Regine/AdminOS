import { z } from 'zod'
import { withRoute } from '@/lib/api/withRoute'
import { captureError } from '@/lib/observe/server'

export const runtime = 'nodejs'

const schema = z.object({
  message: z.string().min(1).max(500),
  stack: z.string().max(2000).optional(),
  path: z.string().max(200),
})

// POST /api/observe/client-error — a signed-in browser reporting its own crash.
export const POST = withRoute({ action: 'observe.report', body: schema, rateLimit: 'api' }, async ({ ctx, body }) => {
  const err = new Error(body.message)
  err.stack = body.stack
  await captureError(err, { source: 'web', route: body.path, tenantId: ctx.tenantId })
  return { ok: true }
})
