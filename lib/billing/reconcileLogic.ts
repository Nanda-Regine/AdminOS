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
import { ADDON_GRACE_DAYS, PLAN_RANK, planFromCode, type PlanSlug } from './accessLogic.ts'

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
  plan?: { plan: PlanSlug; status: 'active' | 'cancelled'; periodEnd: string | null }
  addons: { addon: AddonKey; expiresAt: string }[]
  /** More than one live plan subscription: keep `plan.plan`, cancel the others. */
  doubleBilled: boolean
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
  const out: ReconcileDecision = { addons: [], doubleBilled: false }

  const planSubs = subs
    .map((s) => ({ s, plan: planFromCode(s.plan_code, env) }))
    .filter((x): x is { s: HubSub; plan: PlanSlug } => x.plan !== null)

  const live = planSubs.filter((x) => LIVE.has(String(x.s.status)))
  if (live.length) {
    const distinct = Array.from(new Set(live.map((x) => x.plan)))
    out.doubleBilled = distinct.length > 1
    const keep = live.find((x) => x.plan === currentPlan)
      ?? live.slice().sort((a, b) => PLAN_RANK[b.plan] - PLAN_RANK[a.plan])[0]
    out.plan = { plan: keep.plan, status: 'active', periodEnd: iso(keep.s.next_payment_date) }
  } else {
    const ending = planSubs.find((x) => x.s.status === 'non-renewing')
    if (ending) {
      out.plan = { plan: ending.plan, status: 'cancelled', periodEnd: iso(ending.s.next_payment_date) }
    } else {
      const done = planSubs.find((x) => x.s.status === 'completed' && x.plan === currentPlan)
      if (done) out.plan = { plan: done.plan, status: 'cancelled', periodEnd: new Date(now).toISOString() }
    }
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
