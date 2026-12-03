import { z } from 'zod'
import { withRoute } from '@/lib/api/withRoute'
import { addMembers, removeMember } from '@/lib/hub/server'

const addSchema = z.object({ userIds: z.array(z.string().uuid()).min(1, 'Choose someone to add').max(100) })

export const POST = withRoute({
  action: 'hub.use',
  body: addSchema,
  rateLimit: 'api',
}, async ({ ctx, params, body, audit }) => {
  const result = await addMembers(ctx, params.id, body.userIds)
  await audit({ action: 'hub.members_added', resourceType: 'hub_channel', resourceId: params.id, metadata: { userIds: body.userIds } })
  return result
})

const removeSchema = z.object({ userId: z.string().uuid() })

// DELETE — leave (your own id) or remove someone. Soft: the membership is closed, not erased.
export const DELETE = withRoute({
  action: 'hub.use',
  body: removeSchema,
}, async ({ ctx, params, body, audit }) => {
  await removeMember(ctx, params.id, body.userId)
  await audit({ action: 'hub.member_removed', resourceType: 'hub_channel', resourceId: params.id, metadata: { userId: body.userId } })
  return { ok: true }
})
