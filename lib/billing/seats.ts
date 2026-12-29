/**
 * Extra-staff packs: each pack is its own Paystack subscription to the
 * PAYSTACK_PLAN_ADMINOS_STAFF_PACK plan (R179/mo, 5 staff). Renewal charges may
 * arrive without our metadata and the hub forwards each event once, so we never
 * add or subtract on a webhook: we recount the live pack subscriptions from
 * Paystack (via the hub's read-only status endpoint) and store the count. The
 * nightly reconcile recounts too.
 */
import { supabaseAdmin } from '@/lib/supabase/admin'
import { STAFF_PACK_ENV } from '@/lib/billing/accessLogic'
import { hubSubs } from '@/lib/billing/reconcile'

const COUNTED = new Set(['active', 'attention', 'non-renewing'])

export async function syncStaffPacks(input: { tenantId: string; email: string }): Promise<{ packs: number | null }> {
  const { tenantId, email } = input
  const code = process.env[STAFF_PACK_ENV]?.trim()
  const secret = process.env.HUB_INTERNAL_SECRET
  if (!tenantId || !email || !code || !secret) return { packs: null }

  const subs = await hubSubs(email, secret)   // throws on hub failure → the event retries
  const packs = subs.filter((s) => s.plan_code === code && COUNTED.has(String(s.status))).length
  const { error } = await supabaseAdmin
    .from('subscriptions')
    .update({ extra_staff_packs: packs, updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
  if (error) throw new Error(`staff pack update failed: ${error.message}`)
  return { packs }
}
