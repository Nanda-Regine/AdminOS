import { z } from 'zod'
import { withRoute } from '@/lib/api/withRoute'
import { createTeam, listChannels, openDirect } from '@/lib/hub/server'

// GET /api/hub/channels — the caller's chats with previews and unread counts.
export const GET = withRoute({ action: 'hub.use' }, async ({ ctx }) => listChannels(ctx))

const createSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('direct'), userId: z.string().uuid() }),
  z.object({
    kind: z.literal('team'),
    name: z.string().trim().min(1, 'Give the chat a name').max(80),
    memberIds: z.array(z.string().uuid()).min(1, 'Add at least one other person').max(100),
  }),
])

// POST /api/hub/channels — open a direct chat (or return the existing one) or start a team chat.
export const POST = withRoute({
  action: 'hub.use',
  body: createSchema,
  audit: 'hub.channel_opened',
  resourceType: 'hub_channel',
  rateLimit: 'api',
}, async ({ ctx, body }) => (
  body.kind === 'direct' ? openDirect(ctx, body.userId) : createTeam(ctx, body.name, body.memberIds)
))
