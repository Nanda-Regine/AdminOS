/**
 * Billing access, read from the database. The rules live in ./accessLogic (pure,
 * unit-tested); this file only fetches the inputs. Every plan gate, the add-on
 * resolver, the write lock in middleware and the AI engine use these.
 */
import { supabaseAdmin } from '@/lib/supabase/admin'
import { RouteError } from '@/lib/api/handler'
import { staffLimit, STAFF_PACK_SIZE,
  resolveAccess, effectivePlan, planAllows, featureBlockedMessage, isLapsed, seatAvailable,
  type AccessState, type PlanFeature, type PlanSlug, type SubRow,
} from '@/lib/billing/accessLogic'

export interface TenantAccess {
  state: AccessState
  lapsed: boolean
  storedPlan: string | null
  plan: PlanSlug
}

/**
 * Fail open on a read error: a database blip must never lock a paying business out.
 * (The error is logged; the next request reads again.)
 */
export async function getTenantAccess(tenantId: string): Promise<TenantAccess> {
  const [tenantRes, subRes] = await Promise.all([
    supabaseAdmin.from('tenants').select('plan').eq('id', tenantId).maybeSingle(),
    supabaseAdmin.from('subscriptions').select('status, trial_ends_at, current_period_end').eq('tenant_id', tenantId).maybeSingle(),
  ])
  const storedPlan = (tenantRes.data?.plan as string | undefined) ?? null
  if (subRes.error) {
    console.error('[billing/access] subscription read failed', tenantId, subRes.error.message)
    return { state: 'active', lapsed: false, storedPlan, plan: effectivePlan(storedPlan, 'active') }
  }
  const state = resolveAccess(subRes.data as SubRow | null, Date.now())
  return { state, lapsed: isLapsed(state), storedPlan, plan: effectivePlan(storedPlan, state) }
}

/** Throws a 402 RouteError when the business's plan does not include `feature`. */
export async function requirePlanFeature(tenantId: string, feature: PlanFeature): Promise<void> {
  const access = await getTenantAccess(tenantId)
  if (!planAllows(access.plan, feature)) {
    throw new RouteError(402, featureBlockedMessage(feature, access.state), 'plan_required')
  }
}

/** For legacy (guard) routes: a 402 JSON response, or null when allowed. */
export async function planFeatureDenied(tenantId: string, feature: PlanFeature): Promise<Response | null> {
  const access = await getTenantAccess(tenantId)
  if (planAllows(access.plan, feature)) return null
  return Response.json(
    { error: featureBlockedMessage(feature, access.state), code: 'plan_required', upgradeUrl: '/dashboard/settings/billing' },
    { status: 402 },
  )
}

/**
 * Seat limit on adding staff: plan_catalogue.max_staff for the plan the business may
 * use now (null = unlimited). Existing staff are never removed; only new ones wait for
 * an upgrade. Fails open on a read error.
 */
export async function requireStaffSeat(tenantId: string): Promise<void> {
  const access = await getTenantAccess(tenantId)
  const [pc, staff, packs] = await Promise.all([
    supabaseAdmin.from('plan_catalogue').select('max_staff, display_name').eq('slug', access.plan).maybeSingle(),
    // Outside accountants do not take a seat.
    supabaseAdmin.from('staff').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).is('deleted_at', null).or('role.is.null,role.neq.accountant'),
    // Read on its own: before the 2027 migration the column does not exist (→ 0 packs).
    supabaseAdmin.from('subscriptions').select('extra_staff_packs').eq('tenant_id', tenantId).maybeSingle(),
  ])
  if (pc.error || staff.error) return
  const extra = access.state === 'lapsed' ? 0 : Number((packs.data as { extra_staff_packs?: number } | null)?.extra_staff_packs ?? 0)
  const max = staffLimit((pc.data?.max_staff as number | null | undefined) ?? null, extra)
  if (!seatAvailable(max, staff.count ?? 0)) {
    throw new RouteError(402,
      `Your ${pc.data?.display_name ?? 'current'} plan covers ${max} staff. Add ${STAFF_PACK_SIZE} more for R179 a month, or upgrade, in Settings, Billing.`,
      'seat_limit')
  }
}
