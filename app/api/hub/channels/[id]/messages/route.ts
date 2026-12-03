import { after } from 'next/server'
import { z } from 'zod'
import { withRoute } from '@/lib/api/withRoute'
import { deliver, listMessages, postMessage } from '@/lib/hub/server'
import { MAX_BODY } from '@/lib/hub/rules'

const listSchema = z.object({
  before: z.string().datetime({ offset: true }).optional(),
  since:  z.string().datetime({ offset: true }).optional(),
})

export const GET = withRoute({ action: 'hub.use', query: listSchema }, async ({ ctx, params, query }) =>
  listMessages(ctx, params.id, query))

const sendSchema = z.object({
  body:     z.string().trim().min(1, 'Write a message first').max(MAX_BODY, 'That message is too long'),
  clientId: z.string().uuid(),
})

// POST — send. No audit row per message: the message itself, kept with sender
// and time and only ever soft-deleted, is the record.
export const POST = withRoute({
  action: 'hub.use',
  body: sendSchema,
  status: 201,
  rateLimit: 'chat',
}, async ({ ctx, params, body }) => {
  const { message, delivery } = await postMessage(ctx, params.id, body.body, body.clientId)
  if (delivery) after(() => deliver(ctx.tenantId, delivery))
  return message
})
