import { withRoute } from '@/lib/api/withRoute'
import { assertHubUser, hubPeople } from '@/lib/hub/server'

// GET /api/hub/people — colleagues who can be messaged: name and job title only.
export const GET = withRoute({ action: 'hub.use' }, async ({ ctx }) => {
  assertHubUser(ctx)
  return (await hubPeople(ctx.tenantId)).filter((p) => p.userId !== ctx.userId)
})
