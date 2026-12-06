import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { withRoute, unwrap, badRequest } from '@/lib/api/withRoute'
import { isAllowedPushEndpoint } from '@/lib/push/url'

export const runtime = 'nodejs'

const schema = z.object({
  endpoint: z.string().url().max(1000),
  subscribed: z.boolean(),
})

// POST /api/push/web/subscribe — turn browser notifications on or off for this device.
export const POST = withRoute({
  action: 'push.web', body: schema, rateLimit: 'api', audit: 'push.web_changed', resourceType: 'web_push_subscription',
}, async ({ ctx, body }) => {
  if (!isAllowedPushEndpoint(body.endpoint)) throw badRequest('This browser is not supported for notifications.')
  if (body.subscribed) {
    unwrap(await supabaseAdmin.from('web_push_subscriptions').upsert(
      { tenant_id: ctx.tenantId, user_id: ctx.userId, endpoint: body.endpoint, revoked_at: null },
      { onConflict: 'endpoint' },
    ))
  } else {
    unwrap(await supabaseAdmin.from('web_push_subscriptions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('endpoint', body.endpoint).eq('user_id', ctx.userId).eq('tenant_id', ctx.tenantId))
  }
  return { subscribed: body.subscribed }
})
