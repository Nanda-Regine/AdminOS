import { z } from 'zod'
import { withRoute } from '@/lib/api/withRoute'
import { deleteMessage, setReaction } from '@/lib/hub/server'
import { REACTIONS } from '@/lib/hub/rules'

const reactSchema = z.object({ emoji: z.enum(REACTIONS), on: z.boolean() })

// PATCH — add or remove your reaction.
export const PATCH = withRoute({
  action: 'hub.use',
  body: reactSchema,
  rateLimit: 'chat',
}, async ({ ctx, params, body }) => {
  await setReaction(ctx, params.messageId, body.emoji, body.on)
  return { ok: true }
})

// DELETE — soft delete. The row and its words are kept; clients stop receiving the words.
export const DELETE = withRoute({
  action: 'hub.use',
  audit: 'hub.message_deleted',
  resourceType: 'hub_message',
}, async ({ ctx, params }) => {
  await deleteMessage(ctx, params.messageId)
  return { id: params.messageId }
})
