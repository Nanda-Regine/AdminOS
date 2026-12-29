/**
 * After a business pays for a plan, cancel every OTHER AdminOS plan subscription it
 * still has on Paystack. Checkout always starts a new subscription and never ends the
 * old one, so before Dec 29 2026 a business that upgraded or downgraded was billed for
 * both plans every month.
 *
 * Runs from our own event queue ('adminos/billing.plan_activated', lib/events), so a
 * failed hub call is retried with backoff. The hub only ever disables subscriptions on
 * AdminOS plan codes, and only the one code we name (planCode scoping), so add-ons and
 * other apps are never touched. A 404 from the hub means "no live subscription on that
 * plan": the normal answer for plans the business never had.
 *
 * Needs PAYSTACK_PLAN_ADMINOS_<PLAN> for all five plans in AdminOS (the same values the
 * hub uses). A plan with no code configured is reported, not guessed.
 */
import { captureError } from '@/lib/observe/server'
import { isPlanSlug, supersededPlanCodes } from '@/lib/billing/accessLogic'

const HUB_URL = (process.env.PAYSTACK_HUB_URL || 'https://jarvis.mirembemuse.co.za').replace(/\/$/, '')

export async function cancelSupersededPlans(input: { tenantId: string; plan: string; email: string; planCode?: string | null }): Promise<{ cancelled: number; none: number; missing: string[] }> {
  const { tenantId, plan, email, planCode: keepCode } = input
  if (!isPlanSlug(plan) || !email) return { cancelled: 0, none: 0, missing: [] }
  const secret = process.env.HUB_INTERNAL_SECRET
  if (!secret) throw new Error('HUB_INTERNAL_SECRET is not set')

  const { codes, missing } = supersededPlanCodes(plan, process.env, keepCode)
  if (missing.length) {
    await captureError(new Error(`Paystack plan codes not set in AdminOS for: ${missing.join(', ')}. Old plan subscriptions for these plans cannot be cancelled automatically.`), {
      source: 'job', route: 'billing/supersede', tenantId,
    }).catch(() => undefined)
  }

  let cancelled = 0
  let none = 0
  const failures: string[] = []
  for (const planCode of codes) {
    const r = await fetch(`${HUB_URL}/api/paystack/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-secret': secret },
      body: JSON.stringify({ email, app: 'adminos', ref: tenantId, planCode }),
      signal: AbortSignal.timeout(20_000),
    }).catch((e: Error) => { failures.push(`${planCode}: ${e.message}`); return null })
    if (!r) continue
    if (r.ok) cancelled++
    else if (r.status === 404) none++
    else failures.push(`${planCode}: HTTP ${r.status}`)
  }
  // Throw so the queue retries: a business must never keep paying for an old plan.
  if (failures.length) throw new Error(`Could not cancel superseded plan(s): ${failures.join('; ')}`)
  return { cancelled, none, missing }
}
