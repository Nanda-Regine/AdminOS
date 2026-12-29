import { NextResponse } from 'next/server'

import { safeEqual } from '@/lib/security/safeEqual'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { emitEvents } from '@/lib/events/emit'
import { STAFF_PACK_ENV, addonPeriodEnd, disableEndsPlan, planCodeInfo, planFromCode, planPeriodEnd, type PlanInterval } from '@/lib/billing/accessLogic'

export const runtime = 'nodejs'

/**
 * ⚠️⚠️ PAYMENTS — Paystack subscription receiver. DO NOT REMOVE ⚠️⚠️
 * The Mirembe hub (jarvis.mirembemuse.co.za) forwards verified Paystack events here,
 * authenticated with x-hub-secret == HUB_INTERNAL_SECRET. Activates the tenant's PLAN
 * or an ADD-ON from the transaction metadata (ref = tenant_id, tier = Paystack plan key).
 * AdminOS plans AND add-ons run through Paystack (not PayFast). Keep this flow.
 *
 * Dec 29 2026 (audit docs/audits/2026-12-29-PAID-FEATURES-AUDIT.md):
 *  - A plan change goes through checkout, which starts a NEW Paystack subscription and
 *    never ends the old one, so a business that changed plan was billed for both.
 *    Paying for a plan now queues 'adminos/billing.plan_activated', whose handler
 *    cancels every other AdminOS plan subscription through the hub (retried).
 *  - When that old plan's subscription.disable arrives, it no longer marks the
 *    business cancelled (only a disable of the plan they are ON ends access).
 *  - Write errors return 500 instead of a silent 200. The hub does not retry yet, so
 *    the nightly billing reconcile (lib/billing/reconcile.ts) is the self-heal.
 *  - Add-on periods carry ADDON_GRACE_DAYS so a late renewal does not switch them off.
 */

// metadata.tier (the hub's checkout plan key) → our internal plan / add-on slug.
const TIER_PLAN: Record<string, string> = {
  adminos_solo: 'solo', adminos_grow: 'grow', adminos_operate: 'operate', adminos_scale: 'scale', adminos_partner: 'partner',
  adminos_solo_annual: 'solo', adminos_grow_annual: 'grow', adminos_operate_annual: 'operate', adminos_scale_annual: 'scale',
}
const STAFF_PACK_TIER = 'adminos_staff_pack'
const TIER_ADDON: Record<string, string> = {
  adminos_ring: 'ring', adminos_reach: 'reach',
  adminos_languages: 'languages', adminos_client_portal: 'client_portal',
}

// Fallback add-on resolution by plan code — for events that don't carry our metadata
// (e.g. subscription.disable), map the live Paystack plan code → add-on slug via env.
const ADDON_PLAN_ENV: Record<string, string> = {
  ring: 'PAYSTACK_PLAN_ADMINOS_RING', reach: 'PAYSTACK_PLAN_ADMINOS_REACH',
  languages: 'PAYSTACK_PLAN_ADMINOS_LANGUAGES', client_portal: 'PAYSTACK_PLAN_ADMINOS_CLIENT_PORTAL',
}
function addonByPlanCode(code: string | null): string | null {
  if (!code) return null
  for (const [slug, env] of Object.entries(ADDON_PLAN_ENV)) {
    if (process.env[env]?.trim() === code) return slug
  }
  return null
}

class WriteError extends Error {}
function check(res: { error: { message: string } | null }, what: string) {
  if (res.error) throw new WriteError(`${what}: ${res.error.message}`)
}

export async function POST(request: Request) {
  const hubSecret = process.env.HUB_INTERNAL_SECRET
  if (!hubSecret || !safeEqual(request.headers.get('x-hub-secret'), hubSecret)) {
    return new NextResponse('Forbidden', { status: 403 })
  }
  const evt = await request.json().catch(() => null)
  if (!evt) return new NextResponse('OK', { status: 200 })

  try {
    const data = evt.data || {}
    const meta = (data.metadata && typeof data.metadata === 'object') ? data.metadata : {}
    const tenantId: string | undefined = meta.ref
    const tier = meta.tier as string | undefined
    const planCode: string | null = data.plan?.plan_code || (typeof data.plan === 'string' ? data.plan : null)
    const email: string = String(data.customer?.email || '').trim().toLowerCase()
    const now = new Date()

    const plan  = (tier ? TIER_PLAN[tier] : undefined) ?? planFromCode(planCode, process.env) ?? undefined
    const interval: PlanInterval = planCodeInfo(planCode, process.env)?.interval
      ?? (tier?.endsWith('_annual') ? 'annual' : 'monthly')
    const addon = (tier && TIER_ADDON[tier]) || addonByPlanCode(planCode)
    const packCode = process.env[STAFF_PACK_ENV]?.trim()
    const isStaffPack = tier === STAFF_PACK_TIER || (!!packCode && planCode === packCode)

    if (isStaffPack) {
      // Never add or subtract here (renewals may lack metadata; events arrive once):
      // recount the live pack subscriptions from Paystack, with retries.
      if (tenantId && email && (evt.event === 'charge.success' || evt.event === 'subscription.disable' || evt.event === 'subscription.not_renew')) {
        try {
          await emitEvents([{ name: 'adminos/billing.seats_changed', data: { tenant_id: tenantId, email },
            dedupeKey: `seats:${tenantId}:${String(data.reference || data.subscription_code || evt.event)}:${evt.event}` }])
        } catch (e) {
          throw new WriteError(`queue seats_changed: ${(e as Error).message}`)
        }
      }
    } else if (evt.event === 'charge.success' && tenantId && addon) {
      // Add-on purchase or renewal → switch the add-on on for one month (+ grace).
      check(await supabaseAdmin.from('subscriptions').upsert({
        tenant_id: tenantId,
        [`addon_${addon}`]: true,
        [`addon_${addon}_expires_at`]: addonPeriodEnd(now).toISOString(),
        updated_at: now.toISOString(),
      }, { onConflict: 'tenant_id' }), 'add-on upsert')
      console.log('[paystack] activated add-on', tenantId, addon)
    } else if (evt.event === 'charge.success' && tenantId && plan) {
      // Plan purchase or renewal → activate the tenant's plan for the period paid
      // (one month, or twelve on a yearly plan).
      const periodEnd = planPeriodEnd(now, interval)
      const [t, s] = await Promise.all([
        supabaseAdmin.from('tenants').update({ plan, active: true }).eq('id', tenantId),
        supabaseAdmin.from('subscriptions').upsert({
          tenant_id: tenantId, plan, status: 'active', billing_interval: interval,
          ...(planCode ? { paystack_plan_code: planCode } : {}),
          amount: Number(data.amount || 0) / 100,
          current_period_end: periodEnd.toISOString(), updated_at: now.toISOString(),
        }, { onConflict: 'tenant_id' }),
      ])
      check(t, 'tenant plan update')
      check(s, 'subscription upsert')
      // Cancel any other AdminOS plan this business is still paying for (upgrade or
      // downgrade through checkout). Queued with retries; idempotent per payment.
      if (email) {
        try {
          await emitEvents([{
            name: 'adminos/billing.plan_activated',
            data: { tenant_id: tenantId, plan, email, plan_code: planCode },
            dedupeKey: String(data.reference || `${tenantId}:${plan}:${now.toISOString().slice(0, 10)}`),
          }])
        } catch (e) {
          throw new WriteError(`queue plan_activated: ${(e as Error).message}`)
        }
      }
      console.log('[paystack] activated tenant', tenantId, plan)
    } else if ((evt.event === 'subscription.disable' || evt.event === 'subscription.not_renew') && tenantId) {
      if (addon) {
        // Only this add-on was cancelled — leave the plan subscription untouched.
        check(await supabaseAdmin.from('subscriptions')
          .update({ [`addon_${addon}`]: false, updated_at: now.toISOString() })
          .eq('tenant_id', tenantId), 'add-on cancel')
        console.log('[paystack] cancelled add-on', tenantId, addon)
      } else {
        const [{ data: tenant }, { data: current }] = await Promise.all([
          supabaseAdmin.from('tenants').select('plan').eq('id', tenantId).maybeSingle(),
          supabaseAdmin.from('subscriptions').select('paystack_plan_code').eq('tenant_id', tenantId).maybeSingle(),
        ])
        const disabledPlan = planFromCode(planCode, process.env)
        if (disableEndsPlan(disabledPlan, tenant?.plan, planCode, (current as { paystack_plan_code?: string | null } | null)?.paystack_plan_code)) {
          // Their current plan won't renew: access runs to the end of what they paid for
          // (accessLogic 'ending'). Paystack's next_payment_date is that date when it is
          // sent; our stored period end can be stale (renewals may lack metadata).
          const paidUntil = String(data.next_payment_date || data.subscription?.next_payment_date || '')
          const update: Record<string, string> = { status: 'cancelled', cancelled_at: now.toISOString() }
          if (paidUntil && !Number.isNaN(new Date(paidUntil).getTime())) update.current_period_end = new Date(paidUntil).toISOString()
          check(await supabaseAdmin.from('subscriptions').update(update).eq('tenant_id', tenantId), 'plan cancel')
        } else {
          console.log('[paystack] old plan subscription ended after a plan change', tenantId, disabledPlan)
        }
      }
    }
    return new NextResponse('OK', { status: 200 })
  } catch (e) {
    console.error('[paystack] webhook error', e)
    // A failed write is NOT OK: say so, so a retrying sender retries and the error is visible.
    return new NextResponse('Error', { status: e instanceof WriteError ? 500 : 200 })
  }
}
