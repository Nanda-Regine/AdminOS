import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { withRoute, unwrap, RouteError } from '@/lib/api/withRoute'
import { recordWellnessScore } from '@/lib/workflows/wellness'

// POST /api/me/wellness  { score: 1..5 } — a staff member answers their own check-in
// (staff app, from the weekly notification). Only ever their own staff record.
const schema = z.object({ score: z.number().int().min(1).max(5) })

export const POST = withRoute({ action: 'profile.own', body: schema, rateLimit: 'api' }, async ({ ctx, body }) => {
  const staff = unwrap(await supabaseAdmin.from('staff').select('id')
    .eq('tenant_id', ctx.tenantId).eq('user_id', ctx.userId).is('deleted_at', null).maybeSingle())
  if (!staff) throw new RouteError(404, 'No staff record for your login.', 'no_staff')
  await recordWellnessScore(ctx.tenantId, staff.id as string, body.score)
  return { ok: true }
})
