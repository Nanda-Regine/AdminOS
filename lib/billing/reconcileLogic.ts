/**
 * Nightly billing reconcile — the pure decision. No imports beyond the pure access
 * logic, so tests load it directly. The I/O wrapper is ./reconcile.ts.
 *
 * Input: what Paystack (via the Mirembe hub's read-only status endpoint) says about
 * the business's AdminOS subscriptions. Output: what to write so our records match.
 *
 * Rules (positive evidence only, never a cut-off on absence):
 *  - An active / attention plan subscription → plan active, paid until next_payment_date.
 *    'attention' = a renewal failed and Paystack is retrying: still open.
 *  - Only non-renewing → cancelled, open until next_payment_date.
 *  - The plan they are on shows 'completed' and nothing live → cancelled now.
 *  - Nothing found at all → no change (the payer may have used another email).
 *  - Add-ons: live → on, expiring next_payment_date + ADDON_GRACE_DAYS.
 *  - Two live plan subscriptions = double billing → keep the one they are on (or the
 *    highest), and cancel the rest (the caller queues adminos/billing.plan_activated).
 */
import { ADDON_GRACE_DAYS, PLAN_RANK, STAFF_PACK_ENV, planCodeInfo, type PlanInterval, type PlanSlug } from './accessLogic.ts'

export interface HubSub {
  code?: string
  status?: string
  plan_code?: string
  next_payment_date?: string | null
}

export type AddonKey = 'ring' | 'reach' | 'languages' | 'client_portal'
const ADDONS: readonly AddonKey[] = ['ring', 'reach', 'languages', 'client_portal']
const addonEnv = (a: AddonKey) => `PAYSTACK_PLAN_ADMINOS_${a.toUpperCase()}`

export interface ReconcileDecision {
  plan?: { plan: PlanSlug; interval: PlanInterval; code: string | null; status: 'active' | 'cancelled'; periodEnd: string | null }
  addons: { addon: AddonKey; expiresAt: string }[]
  /** More than one live plan subscription: keep `plan.code`, cancel the others. */
  doubleBilled: boolean
  /** Live extra-staff packs (each its own subscription). null = pack code not configured. */
  staffPacks: number | null
}

const LIVE = new Set(['active', 'attention'])
const DAY = 86_400_000

const iso = (s: string | null | undefined): string | null => {
  if (!s) return null
  const t = new Date(s).getTime()
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

export function reconcileDecision(
  subs: readonly HubSub[],
  currentPlan: string | null | undefined,
  env: Record<string, string | undefined>,
  now: number,
): ReconcileDecision {
  const out: ReconcileDecision = { addons: [], doubleBilled: false, staffPacks: null }

  type PlanSub = { s: HubSub; plan: PlanSlug; interval: PlanInterval }
  const planSubs: PlanSub[] = []
  for (const s of subs) {
    const info = planCodeInfo(s.plan_code, env)
    if (info) planSubs.push({ s, ...info })
  }
  const pick = (x: PlanSub, status: 'active' | 'cancelled', periodEnd: string | null) =>
    ({ plan: x.plan, interval: x.interval, code: x.s.plan_code ?? null, status, periodEnd })

  const live = planSubs.filter((x) => LIVE.has(String(x.s.status)))
  if (live.length) {
    // Two live plan codes = double billing, even for the same plan on two intervals
    // (monthly → yearly). Keep the plan they are on (yearly first), else the highest.
    out.doubleBilled = new Set(live.map((x) => x.s.plan_code)).size > 1
    const onCurrent = live.filter((x) => x.plan === currentPlan)
    const keep = onCurrent.find((x) => x.interval === 'annual') ?? onCurrent[0]
      ?? live.slice().sort((a, b) => PLAN_RANK[b.plan] - PLAN_RANK[a.plan])[0]
    out.plan = pick(keep, 'active', iso(keep.s.next_payment_date))
  } else {
    const ending = planSubs.find((x) => x.s.status === 'non-renewing')
    if (ending) {
      out.plan = pick(ending, 'cancelled', iso(ending.s.next_payment_date))
    } else {
      const done = planSubs.find((x) => x.s.status === 'completed' && x.plan === currentPlan)
      if (done) out.plan = pick(done, 'cancelled', new Date(now).toISOString())
    }
  }

  const packCode = env[STAFF_PACK_ENV]?.trim()
  if (packCode) {
    out.staffPacks = subs.filter((s) => s.plan_code === packCode && (LIVE.has(String(s.status)) || s.status === 'non-renewing')).length
  }

  for (const a of ADDONS) {
    const code = env[addonEnv(a)]?.trim()
    if (!code) continue
    const sub = subs.find((s) => s.plan_code === code && (LIVE.has(String(s.status)) || s.status === 'non-renewing'))
    const next = sub ? iso(sub.next_payment_date) : null
    if (sub && next) out.addons.push({ addon: a, expiresAt: new Date(new Date(next).getTime() + ADDON_GRACE_DAYS * DAY).toISOString() })
  }
  return out
}
