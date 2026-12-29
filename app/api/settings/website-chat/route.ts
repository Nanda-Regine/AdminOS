import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { withRoute, unwrap } from '@/lib/api/withRoute'

// POST /api/settings/website-chat  { aiReply?: boolean, wellnessCheckins?: boolean }
// Owner switches stored in tenants.settings: widget_ai_reply (website chat AI first
// reply, default on) and wellness_checkins (weekly staff check-in, default off).
const schema = z.object({ aiReply: z.boolean().optional(), wellnessCheckins: z.boolean().optional() })
  .refine((b) => b.aiReply !== undefined || b.wellnessCheckins !== undefined, 'Nothing to change')

export const POST = withRoute(
  { action: 'settings.write', body: schema, rateLimit: 'api', audit: 'settings.website_chat', resourceType: 'settings' },
  async ({ ctx, body }) => {
    const current = unwrap(await supabaseAdmin
      .from('tenants').select('settings').eq('id', ctx.tenantId).maybeSingle(), { required: true, what: 'Business' })
    const settings: Record<string, unknown> = { ...((current.settings ?? {}) as Record<string, unknown>) }
    if (body.aiReply !== undefined) settings.widget_ai_reply = body.aiReply
    if (body.wellnessCheckins !== undefined) settings.wellness_checkins = body.wellnessCheckins
    unwrap(await supabaseAdmin.from('tenants').update({ settings }).eq('id', ctx.tenantId))
    return { aiReply: settings.widget_ai_reply !== false, wellnessCheckins: settings.wellness_checkins === true }
  },
)
