/**
 * Browser push to staff, sent from AdminOS itself. Best-effort and never throws.
 * Each message is queued in web_push_pending, then an EMPTY push (a "tickle") is
 * sent to the device's push service; the service worker (public/push-sw.js)
 * collects the queued text from POST /api/push/web/pending and shows it.
 */
import { supabaseAdmin } from '@/lib/supabase/admin'
import { parseVapidJwk, vapidAuthorization } from '@/lib/push/vapid'
import { webUrlFor } from '@/lib/push/url'

const SUBJECT = 'mailto:support@adminos.co.za'

export async function webPushToUsers(
  tenantId: string,
  userIds: readonly string[],
  msg: { title: string; body: string; route?: string },
): Promise<{ sent: number; failed: number; total: number }> {
  const result = { sent: 0, failed: 0, total: 0 }
  try {
    const jwk = parseVapidJwk(process.env.VAPID_PRIVATE_JWK)
    if (!jwk || userIds.length === 0) return result

    const { data: subs, error } = await supabaseAdmin
      .from('web_push_subscriptions')
      .select('user_id, endpoint')
      .eq('tenant_id', tenantId)
      .in('user_id', [...new Set(userIds)])
      .is('revoked_at', null)
    if (error || !subs?.length) return result
    result.total = subs.length

    const url = webUrlFor(msg.route)
    const users = [...new Set(subs.map((s) => s.user_id as string))]
    await supabaseAdmin.from('web_push_pending').insert(users.map((user_id) => ({
      tenant_id: tenantId, user_id, title: msg.title.slice(0, 150), body: msg.body.slice(0, 300), url,
    })))

    const dead: string[] = []
    await Promise.all(subs.map(async (s) => {
      try {
        const res = await fetch(s.endpoint as string, {
          method: 'POST',
          headers: {
            Authorization: await vapidAuthorization(s.endpoint as string, SUBJECT, jwk),
            TTL: '600',
            Urgency: 'normal',
            'Content-Length': '0',
          },
        })
        if (res.ok) result.sent++
        else {
          result.failed++
          if (res.status === 404 || res.status === 410) dead.push(s.endpoint as string)
        }
      } catch { result.failed++ }
    }))

    if (dead.length) {
      // Soft-revoke (Rule #3): the browser unsubscribed or the endpoint expired.
      await supabaseAdmin.from('web_push_subscriptions').update({ revoked_at: new Date().toISOString() }).in('endpoint', dead)
    }
  } catch (e) {
    console.error('[web-push] send failed', e)
  }
  return result
}
