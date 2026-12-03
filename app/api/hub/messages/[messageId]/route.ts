import { z } from 'zod'
import { withRoute } from '@/lib/api/withRoute'
import { deleteMessage, editMessage, setPinned, setReaction } from '@/lib/hub/server'
import { MAX_BODY, isEmoji } from '@/lib/hub/rules'

const patchSchema = z.union([
  z.strictObject({ emoji: z.string().refine(isEmoji, 'Reactions are a single emoji'), on: z.boolean() }),
  z.strictObject({ body: z.string().trim().min(1, 'A message cannot be empty — delete it instead').max(MAX_BODY) }),
  z.strictObject({ pinned: z.boolean() }),
])

// PATCH — react, edit your own words, or pin.
export const PATCH = withRoute({
  action: 'hub.use',
  body: patchSchema,
  rateLimit: 'chat',
}, async ({ ctx, params, body, audit }) => {
  if ('emoji' in body) {
    await setReaction(ctx, params.messageId, body.emoji, body.on)
  } else if ('body' in body) {
    await editMessage(ctx, params.messageId, body.body)
    await audit({ action: 'hub.message_edited', resourceType: 'hub_message', resourceId: params.messageId })
  } else {
    await setPinned(ctx, params.messageId, body.pinned)
    await audit({ action: body.pinned ? 'hub.message_pinned' : 'hub.message_unpinned', resourceType: 'hub_message', resourceId: params.messageId })
  }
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
