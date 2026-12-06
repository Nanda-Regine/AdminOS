import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { withRoute, unwrap } from '@/lib/api/withRoute'

export const runtime = 'nodejs'

// POST /api/push/web/pending — called by the service worker when a push arrives.
// Hands back what to show and marks it shown, so a message is never shown twice.
export const POST = withRoute({ action: 'push.web', body: z.object({}).passthrough(), rateLimit: 'api' }, async ({ ctx }) => {
  const since = new Date(Date.now() - 15 * 60_000).toISOString()
  const rows = unwrap(await supabaseAdmin
    .from('web_push_pending')
    .select('id, title, body, url')
    .eq('tenant_id', ctx.tenantId).eq('user_id', ctx.userId)
    .is('shown_at', null).gte('created_at', since)
    .order('created_at', { ascending: true }).limit(5)) ?? []
  if (rows.length) {
    unwrap(await supabaseAdmin.from('web_push_pending').update({ shown_at: new Date().toISOString() }).in('id', rows.map((r) => r.id)))
  }
  return { items: rows.map((r) => ({ title: r.title, body: r.body, url: r.url })) }
})
