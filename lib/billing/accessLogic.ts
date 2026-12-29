/**
 * Billing access — the ONE rule for "may this business use what it pays for".
 * Pure: no imports, no I/O, so tests load it directly
 * (node --experimental-strip-types --test). DB wrappers live in ./access.ts.
 *
 * Why this exists (audit 2026-12-29, docs/audits/2026-12-29-PAID-FEATURES-AUDIT.md):
 * every gate read tenants.plan and nothing read the subscription, so a lapsed
 * trial or a cancelled/unpaid plan kept its tier forever.
 *
 * States, from the tenant's single subscriptions row:
 *   trial      trialing, trial_ends_at in the future (or unset)
 *   active     active. Dates are NOT used to end a paid plan: Paystack renewal charges
 *              may reach us without our tenant metadata, so current_period_end can be
 *              stale. A paid plan ends only on positive evidence (Paystack disable /
 *              non-renewing / completed, or a failed payment), applied by the webhook
 *              or the nightly reconcile (lib/billing/reconcile.ts).
 *   ending     cancelled, still inside the period they paid for
 *   lapsed     trial over, past_due, suspended, or cancelled after the period
 *   none       no subscription row (legacy tenants): treated as open, never locked
 * Unknown statuses are treated as open: billing must fail open, not lock out a
 * customer because of a value we did not expect.
 */

/** Extra days added to each add-on period so a slightly late renewal does not switch it off. */
export const ADDON_GRACE_DAYS = 3

export type AccessState = 'trial' | 'active' | 'ending' | 'lapsed' | 'none'

export interface SubRow {
  status?: string | null
  trial_ends_at?: string | null
  current_period_end?: string | null
}

const DAY = 86_400_000
const ts = (s: string | null | undefined): number | null => {
  if (!s) return null
  const n = new Date(s).getTime()
  return Number.isFinite(n) ? n : null
}

export function resolveAccess(sub: SubRow | null | undefined, now: number): AccessState {
  if (!sub) return 'none'
  const status = (sub.status ?? '').toLowerCase()
  const trialEnd = ts(sub.trial_ends_at)
  const periodEnd = ts(sub.current_period_end)

  switch (status) {
    case 'trialing':
      return trialEnd === null || trialEnd > now ? 'trial' : 'lapsed'
    case 'active':
      return 'active'
    case 'cancelled':
    case 'canceled':
      return periodEnd !== null && now <= periodEnd ? 'ending' : 'lapsed'
    case 'past_due':
    case 'suspended':
    case 'expired':
      return 'lapsed'
    default:
      return 'active'
  }
}

export const isLapsed = (state: AccessState): boolean => state === 'lapsed'

// ─── Plans ──────────────────────────────────────────────────────────────────

export const PLANS = ['solo', 'grow', 'operate', 'scale', 'partner'] as const
export type PlanSlug = (typeof PLANS)[number]
export const PLAN_RANK: Record<PlanSlug, number> = { solo: 0, grow: 1, operate: 2, scale: 3, partner: 4 }

export const isPlanSlug = (s: unknown): s is PlanSlug => typeof s === 'string' && (PLANS as readonly string[]).includes(s)

/** The plan a trial runs on: the full product short of the Scale growth suite (owner, Dec 29 2026). */
export const TRIAL_PLAN: PlanSlug = 'operate'

/**
 * The plan a business may use right now. A lapsed business keeps its data (read-only,
 * enforced in middleware) but gets no paid tier: it falls back to the lowest plan.
 * A trial gets at least TRIAL_PLAN, so people try what they would buy.
 */
export function effectivePlan(storedPlan: unknown, state: AccessState): PlanSlug {
  if (isLapsed(state)) return 'solo'
  const stored: PlanSlug = isPlanSlug(storedPlan) ? storedPlan : 'solo'
  if (state === 'trial' && PLAN_RANK[stored] < PLAN_RANK[TRIAL_PLAN]) return TRIAL_PLAN
  return stored
}

/**
 * Which plan each paid feature needs, as advertised on the landing page
 * (app/page.tsx pricing cards). Change both together.
 */
export const FEATURE_MIN_PLAN = {
  academy: 'grow',        // "Business Academy access" (Grow)
  payroll: 'solo',        // every plan since Dec 29 2026 (the market sells payroll per head from R95)
  health_score: 'operate', // "Business health score" (Operate)
  branches: 'scale',      // "Multi-location branches" (Scale)
  valuation: 'scale',     // "Business valuation engine" + "Exit readiness score" (Scale)
  benchmarks: 'scale',    // sector benchmarking sits with valuation in the growth suite
  board_pack: 'scale',    // "Board pack generation" (Scale)
} as const satisfies Record<string, PlanSlug>
export type PlanFeature = keyof typeof FEATURE_MIN_PLAN

export function planAllows(plan: PlanSlug, feature: PlanFeature): boolean {
  return PLAN_RANK[plan] >= PLAN_RANK[FEATURE_MIN_PLAN[feature]]
}

const PLAN_LABEL: Record<PlanSlug, string> = { solo: 'Solo', grow: 'Grow', operate: 'Operate', scale: 'Scale', partner: 'Partner' }

export function featureBlockedMessage(feature: PlanFeature, state: AccessState): string {
  if (isLapsed(state)) return 'Your AdminOS plan has ended. Choose a plan in Settings, Billing to use this again.'
  return `This is part of the ${PLAN_LABEL[FEATURE_MIN_PLAN[feature]]} plan and above. You can upgrade in Settings, Billing.`
}

/** Seat check: null max = unlimited. `current` is the number of staff already on the books. */
export function seatAvailable(maxStaff: number | null | undefined, current: number): boolean {
  if (maxStaff === null || maxStaff === undefined) return true
  return current < maxStaff
}

// ─── Languages add-on ───────────────────────────────────────────────────────

/**
 * Languages every plan gets: all four AdminOS detects (owner, Dec 29 2026). The R99
 * Languages add-on is retired; replyLanguage keeps the add-on flag so a future paid
 * language pack can slot in without touching the engine.
 */
export const FREE_LANGUAGES: readonly string[] = ['English', 'Afrikaans', 'Xhosa', 'Zulu']

/** The language the AI should answer in, given what was detected and the add-on. */
export function replyLanguage(detected: string | null | undefined, hasLanguagesAddon: boolean): string {
  const lang = detected || 'English'
  if (hasLanguagesAddon || FREE_LANGUAGES.includes(lang)) return lang
  return 'English'
}

// ─── Paystack plan codes ────────────────────────────────────────────────────

export type PlanInterval = 'monthly' | 'annual'
const INTERVALS: readonly PlanInterval[] = ['monthly', 'annual']

/**
 * The AdminOS env vars holding each plan's live Paystack code (same values as the hub).
 * Yearly plans (pay 10 months, get 12) are separate Paystack plans: <PLAN>_ANNUAL.
 */
export const planCodeEnv = (p: PlanSlug, interval: PlanInterval = 'monthly') =>
  `PAYSTACK_PLAN_ADMINOS_${p.toUpperCase()}${interval === 'annual' ? '_ANNUAL' : ''}`

/** Which plan and billing interval a Paystack plan code is, from an env-like record. */
export function planCodeInfo(code: string | null | undefined, env: Record<string, string | undefined>): { plan: PlanSlug; interval: PlanInterval } | null {
  if (!code) return null
  for (const p of PLANS) for (const i of INTERVALS) if (env[planCodeEnv(p, i)]?.trim() === code) return { plan: p, interval: i }
  return null
}

/** Map a Paystack plan code (monthly or yearly) back to our plan slug. */
export function planFromCode(code: string | null | undefined, env: Record<string, string | undefined>): PlanSlug | null {
  return planCodeInfo(code, env)?.plan ?? null
}

/** End of a paid plan period that starts at `from`. */
export function planPeriodEnd(from: Date, interval: PlanInterval): Date {
  const d = new Date(from.getTime())
  d.setUTCMonth(d.getUTCMonth() + (interval === 'annual' ? 12 : 1))
  return d
}

// ─── Extra staff ───────────────────────────────────────────────────────────

/** Staff added by one pack. Each pack is its own Paystack subscription to this plan code. */
export const STAFF_PACK_SIZE = 5
export const STAFF_PACK_ENV = 'PAYSTACK_PLAN_ADMINOS_STAFF_PACK'

/** Staff a business may have: the plan cap plus its packs. null = no cap. */
export function staffLimit(maxStaff: number | null | undefined, packs: number | null | undefined): number | null {
  if (maxStaff === null || maxStaff === undefined) return null
  const n = Number.isFinite(packs) && (packs as number) > 0 ? Math.floor(packs as number) : 0
  return maxStaff + n * STAFF_PACK_SIZE
}

/**
 * After a business pays for `newPlan`, every OTHER AdminOS plan subscription must be
 * cancelled, or Paystack keeps billing the old plan as well (checkout starts a new
 * subscription; it never replaces the old one). Returns the codes to cancel and the
 * plans whose code is not configured (so the caller can raise it instead of guessing).
 */
export function supersededPlanCodes(
  newPlan: PlanSlug,
  env: Record<string, string | undefined>,
  keepCode?: string | null,
): { codes: string[]; missing: PlanSlug[] } {
  const codes: string[] = []
  const missing: PlanSlug[] = []
  const keep = keepCode?.trim() || null
  // Known code just paid for: cancel every other plan code, including the same plan on
  // the other interval (monthly → yearly). Unknown: keep both intervals of newPlan.
  const keepKnown = keep !== null && planCodeInfo(keep, env) !== null
  for (const p of PLANS) {
    for (const i of INTERVALS) {
      const code = env[planCodeEnv(p, i)]?.trim()
      if (!code) {
        if (i === 'monthly' && p !== newPlan) missing.push(p)
        continue
      }
      if (keepKnown ? code === keep : p === newPlan) continue
      codes.push(code)
    }
  }
  return { codes, missing }
}

/**
 * Whether a subscription.disable for `disabledPlan` means the business has really
 * cancelled. When the disabled plan is not the plan they are on now, it is the old
 * plan we cancelled after an upgrade or downgrade, and must NOT end their access.
 * Unknown code (env not configured) keeps the old behaviour: treat as a cancel.
 */
export function disableEndsPlan(
  disabledPlan: PlanSlug | null,
  currentPlan: unknown,
  disabledCode?: string | null,
  currentCode?: string | null,
): boolean {
  // Both codes known: only the subscription they are on now ends access. This is what
  // tells apart the old monthly plan we cancelled after a switch to yearly (same plan).
  if (disabledCode && currentCode) return disabledCode === currentCode
  if (disabledPlan === null) return true
  return disabledPlan === currentPlan
}

/** Add-on period end: one month from `from`, plus the add-on grace days. */
export function addonPeriodEnd(from: Date): Date {
  const d = new Date(from.getTime())
  d.setUTCMonth(d.getUTCMonth() + 1)
  return new Date(d.getTime() + ADDON_GRACE_DAYS * DAY)
}
