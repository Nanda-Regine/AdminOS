import { z } from 'zod'
import { withRoute } from '@/lib/api/withRoute'
import { channelDetail, updateChannel } from '@/lib/hub/server'

// GET /api/hub/channels/[id] — title, members and what the caller may do here.
export const GET = withRoute({ action: 'hub.use' }, async ({ ctx, params }) => channelDetail(ctx, params.id))

const patchSchema = z.object({
  read:  z.literal(true).optional(),
  muted: z.boolean().optional(),
  name:  z.string().trim().min(1, 'Give the chat a name').max(80).optional(),
  typing: z.boolean().optional(),
}).refine((b) => Object.values(b).some((v) => v !== undefined), {
  message: 'Nothing to change',
})

// PATCH /api/hub/channels/[id] — mark read, mute, typing, or rename. Only a
// rename is audited: read markers are not worth a log row each.
export const PATCH = withRoute({ action: 'hub.use', body: patchSchema }, async ({ ctx, params, body, audit }) => {
  const { renamed } = await updateChannel(ctx, params.id, body)
  if (renamed) await audit({ action: 'hub.channel_renamed', resourceType: 'hub_channel', resourceId: params.id })
  return { ok: true }
})
