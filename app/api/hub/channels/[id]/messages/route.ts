import { after } from 'next/server'
import { z } from 'zod'
import { withRoute } from '@/lib/api/withRoute'
import { deliver, listMessages, postMessage } from '@/lib/hub/server'
import { MAX_BODY, MAX_MENTIONS } from '@/lib/hub/rules'
import { MAX_ATTACHMENTS } from '@/lib/hub/files'

const listSchema = z.object({
  before: z.string().datetime({ offset: true }).optional(),
  since:  z.string().datetime({ offset: true }).optional(),
})

export const GET = withRoute({ action: 'hub.use', query: listSchema }, async ({ ctx, params, query }) =>
  listMessages(ctx, params.id, query))

const sendSchema = z.object({
  body:          z.string().trim().max(MAX_BODY, 'That message is too long').default(''),
  clientId:      z.string().uuid(),
  replyTo:       z.string().uuid().optional(),
  mentions:      z.array(z.string().uuid()).max(MAX_MENTIONS).optional(),
  attachmentIds: z.array(z.string().uuid()).max(MAX_ATTACHMENTS, `Send up to ${MAX_ATTACHMENTS} files at a time`).optional(),
}).refine((b) => b.body.length > 0 || (b.attachmentIds?.length ?? 0) > 0, {
  path: ['body'], message: 'Write a message first',
})

// POST — send. No audit row per message: the message itself, kept with sender
// and time and only ever soft-deleted, is the record.
export const POST = withRoute({
  action: 'hub.use',
  body: sendSchema,
  status: 201,
  rateLimit: 'chat',
}, async ({ ctx, params, body }) => {
  const { message, delivery } = await postMessage(ctx, params.id, body)
  if (delivery) after(() => deliver(ctx.tenantId, delivery))
  return message
})
