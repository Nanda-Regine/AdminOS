/**
 * Nightly billing reconcile (scheduler job 'billing-reconcile', lib/scheduler/registry).
 *
 * Why: the Mirembe hub forwards each Paystack event to us once, with no retry, and a
 * monthly renewal charge may not carry our tenant metadata. So our records can miss a
 * renewal (add-ons then switched off a month after purchase) or a plan ending. This
 * asks Paystack (through the hub's read-only status endpoint) what each paying
 * business really has, and writes that. Decision rules: ./reconcileLogic (tested).
 *
 * Who: every tenant with a subscription that is active or cancelled, or with any
 * add-on switched on. Emails asked about: the tenant's owners and admins (the people
 * who can reach checkout). It never cuts anyone off for "not found".
 */
import { supabaseAdmin } from '@/lib/supabase/admin'
import { emitEvents } from '@/lib/events/emit'
import { reconcileDecision, type HubSub } from '@/lib/billing/reconcileLogic'

const HUB_URL = (process.env.PAYSTACK_HUB_URL || 'https://jarvis.mirembemuse.co.za').replace(/\/$/, '')
const ADDON_COLS = ['addon_ring', 'addon_reach', 'addon_languages', 'addon_client_portal']

async function billingEmails(tenantId: string): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from('user_roles')
    .select('user_id, roles ( name )')
    .eq('tenant_id', tenantId)
  if (error) throw new Error(`user_roles read failed: ${error.message}`)
  const ids = (data ?? [])
    .filter((r) => ['owner', 'admin'].includes(String((r.roles as unknown as { name?: string } | null)?.name ?? '')))
    .map((r) => r.user_id as string)
  const emails = new Set<string>()
  for (const id of ids) {
    const { data: u } = await supabaseAdmin.auth.admin.getUserById(id)
    const e = u?.user?.email?.trim().toLowerCase()
    if (e) emails.add(e)
  }
  return Array.from(emails)
}

export async function hubSubs(email: string, secret: string): Promise<HubSub[]> {
  const r = await fetch(`${HUB_URL}/api/paystack/subscription?email=${encodeURIComponent(email)}&app=adminos`, {
    headers: { 'x-hub-secret': secret },
    signal: AbortSignal.timeout(20_000),
  })
  if (!r.ok) throw new Error(`hub status HTTP ${r.status}`)
  const body = (await r.json().catch(() => ({}))) as { subscriptions?: HubSub[] }
  return Array.isArray(body.subscriptions) ? body.subscriptions : []
}

export async function reconcileBilling(): Promise<{ checked: number; healed: number; doubleBilled: number; errors: number }> {
  const secret = process.env.HUB_INTERNAL_SECRET
  if (!secret) throw new Error('HUB_INTERNAL_SECRET is not set')

  const { data: subs, error } = await supabaseAdmin
    .from('subscriptions')
    .select(`tenant_id, status, plan, current_period_end, extra_staff_packs, ${ADDON_COLS.join(', ')}`)
  if (error) throw new Error(`subscriptions read failed: ${error.message}`)

  // The select list is built at run time, so the client cannot type the rows.
  const rows = (subs ?? []) as unknown as Record<string, unknown>[]
  const targets = rows.filter((s) =>
    s.status === 'active' || s.status === 'cancelled' || Number(s.extra_staff_packs) > 0 || ADDON_COLS.some((c) => s[c] === true))

  const out = { checked: 0, healed: 0, doubleBilled: 0, errors: 0 }
  for (const s of targets) {
    const tenantId = String(s.tenant_id)
    try {
      const emails = await billingEmails(tenantId)
      const found: HubSub[] = []
      let payer = ''
      for (const e of emails) {
        const list = await hubSubs(e, secret)
        if (list.length && !payer) payer = e
        found.push(...list)
      }
      out.checked++
      if (!found.length) continue

      const { data: tenant } = await supabaseAdmin.from('tenants').select('plan').eq('id', tenantId).maybeSingle()
      const d = reconcileDecision(found, tenant?.plan, process.env, Date.now())
      const now = new Date().toISOString()
      const update: Record<string, unknown> = {}

      if (d.plan) {
        update.plan = d.plan.plan
        update.status = d.plan.status
        update.billing_interval = d.plan.interval
        if (d.plan.code) update.paystack_plan_code = d.plan.code
        if (d.plan.periodEnd) update.current_period_end = d.plan.periodEnd
        if (d.plan.status === 'active' && tenant?.plan !== d.plan.plan) {
          const { error: te } = await supabaseAdmin.from('tenants').update({ plan: d.plan.plan, active: true }).eq('id', tenantId)
          if (te) throw new Error(`tenant update failed: ${te.message}`)
        }
      }
      if (d.staffPacks !== null) update.extra_staff_packs = d.staffPacks
      for (const a of d.addons) {
        update[`addon_${a.addon}`] = true
        update[`addon_${a.addon}_expires_at`] = a.expiresAt
      }
      if (Object.keys(update).length) {
        update.updated_at = now
        const { error: ue } = await supabaseAdmin.from('subscriptions').update(update).eq('tenant_id', tenantId)
        if (ue) throw new Error(`subscription update failed: ${ue.message}`)
        out.healed++
      }
      if (d.doubleBilled && d.plan && payer) {
        // Same job as after a plan payment: cancel every other plan subscription.
        await emitEvents([{
          name: 'adminos/billing.plan_activated',
          data: { tenant_id: tenantId, plan: d.plan.plan, email: payer, plan_code: d.plan.code },
          dedupeKey: `reconcile:${tenantId}:${d.plan.plan}:${now.slice(0, 10)}`,
        }])
        out.doubleBilled++
      }
    } catch (e) {
      out.errors++
      console.error('[billing/reconcile] tenant failed', tenantId, (e as Error).message)
    }
  }
  return out
}
