import { z } from 'zod'
import { withRoute } from '@/lib/api/withRoute'
import { searchMessages } from '@/lib/hub/server'

const searchSchema = z.object({
  q:       z.string().trim().min(2, 'Type at least two letters').max(100),
  channel: z.string().uuid().optional(),
})

export const GET = withRoute({ action: 'hub.use', query: searchSchema, rateLimit: 'chat' }, async ({ ctx, query }) =>
  searchMessages(ctx, query.q, query.channel))
