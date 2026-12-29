import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { withRoute, unwrap } from '@/lib/api/withRoute'

// POST /api/settings/website-chat  { aiReply: boolean }
// Turns the website chat's AI first reply on or off (tenants.settings.widget_ai_reply).
const schema = z.object({ aiReply: z.boolean() })

export const POST = withRoute(
  { action: 'settings.write', body: schema, rateLimit: 'api', audit: 'settings.website_chat', resourceType: 'settings' },
  async ({ ctx, body }) => {
    const current = unwrap(await supabaseAdmin
      .from('tenants').select('settings').eq('id', ctx.tenantId).maybeSingle(), { required: true, what: 'Business' })
    const settings = { ...((current.settings ?? {}) as Record<string, unknown>), widget_ai_reply: body.aiReply }
    unwrap(await supabaseAdmin.from('tenants').update({ settings }).eq('id', ctx.tenantId))
    return { aiReply: body.aiReply }
  },
)
