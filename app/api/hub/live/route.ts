import { withRoute } from '@/lib/api/withRoute'
import { assertHubUser } from '@/lib/hub/server'
import { liveTicket } from '@/lib/hub/live'

// GET /api/hub/live — a 5-minute ticket for the live chat socket ({ url: null } = keep polling).
export const GET = withRoute({ action: 'hub.use' }, async ({ request, ctx }) => {
  assertHubUser(ctx)
  const host = new URL(request.url).host
  return { url: await liveTicket(ctx.tenantId, ctx.userId, host) }
})
