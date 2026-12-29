import test from 'node:test'
import assert from 'node:assert/strict'
import { reconcileDecision } from '../lib/billing/reconcileLogic.ts'
import { ADDON_GRACE_DAYS } from '../lib/billing/accessLogic.ts'

const DAY = 86_400_000
const NOW = Date.UTC(2027, 0, 10)
const ENV = {
  PAYSTACK_PLAN_ADMINOS_SOLO: 'PLN_solo',
  PAYSTACK_PLAN_ADMINOS_GROW: 'PLN_grow',
  PAYSTACK_PLAN_ADMINOS_OPERATE: 'PLN_op',
  PAYSTACK_PLAN_ADMINOS_SCALE: 'PLN_scale',
  PAYSTACK_PLAN_ADMINOS_PARTNER: 'PLN_partner',
  PAYSTACK_PLAN_ADMINOS_REACH: 'PLN_reach',
  PAYSTACK_PLAN_ADMINOS_LANGUAGES: 'PLN_lang',
}
const NEXT = '2027-02-10T00:00:00.000Z'

test('nothing found changes nothing (never cut off on absence)', () => {
  const d = reconcileDecision([], 'grow', ENV, NOW)
  assert.equal(d.plan, undefined)
  assert.deepEqual(d.addons, [])
  assert.equal(d.doubleBilled, false)
})

test('a live plan heals status, plan and paid-until date (renewals without metadata)', () => {
  const d = reconcileDecision([{ status: 'active', plan_code: 'PLN_grow', next_payment_date: NEXT }], 'grow', ENV, NOW)
  assert.deepEqual({ plan: d.plan?.plan, status: d.plan?.status, periodEnd: d.plan?.periodEnd }, { plan: 'grow', status: 'active', periodEnd: NEXT })
})

test('attention (renewal failed, Paystack retrying) still counts as open', () => {
  const d = reconcileDecision([{ status: 'attention', plan_code: 'PLN_op', next_payment_date: NEXT }], 'operate', ENV, NOW)
  assert.equal(d.plan?.status, 'active')
})

test('non-renewing only → cancelled, open until the paid-until date', () => {
  const d = reconcileDecision([{ status: 'non-renewing', plan_code: 'PLN_scale', next_payment_date: NEXT }], 'scale', ENV, NOW)
  assert.deepEqual({ plan: d.plan?.plan, status: d.plan?.status, periodEnd: d.plan?.periodEnd }, { plan: 'scale', status: 'cancelled', periodEnd: NEXT })
})

test('completed on the plan they are on, nothing live → cancelled now', () => {
  const d = reconcileDecision([{ status: 'completed', plan_code: 'PLN_grow' }], 'grow', ENV, NOW)
  assert.deepEqual({ plan: d.plan?.plan, status: d.plan?.status, periodEnd: d.plan?.periodEnd }, { plan: 'grow', status: 'cancelled', periodEnd: new Date(NOW).toISOString() })
})

test('completed on an OLD plan does not touch the current one', () => {
  const d = reconcileDecision([{ status: 'completed', plan_code: 'PLN_solo' }], 'grow', ENV, NOW)
  assert.equal(d.plan, undefined)
})

test('double billing: keep the plan they are on, flag the rest', () => {
  const d = reconcileDecision([
    { status: 'active', plan_code: 'PLN_grow', next_payment_date: NEXT },
    { status: 'active', plan_code: 'PLN_scale', next_payment_date: NEXT },
  ], 'grow', ENV, NOW)
  assert.equal(d.doubleBilled, true)
  assert.equal(d.plan?.plan, 'grow')
})

test('double billing with an unknown current plan keeps the highest', () => {
  const d = reconcileDecision([
    { status: 'active', plan_code: 'PLN_grow', next_payment_date: NEXT },
    { status: 'active', plan_code: 'PLN_scale', next_payment_date: NEXT },
  ], null, ENV, NOW)
  assert.equal(d.plan?.plan, 'scale')
})

test('live add-ons are extended to next payment + grace; unconfigured ones are skipped', () => {
  const d = reconcileDecision([
    { status: 'active', plan_code: 'PLN_reach', next_payment_date: NEXT },
    { status: 'active', plan_code: 'PLN_ring_unknown', next_payment_date: NEXT },
    { status: 'completed', plan_code: 'PLN_lang', next_payment_date: NEXT },
  ], 'grow', ENV, NOW)
  assert.deepEqual(d.addons, [{ addon: 'reach', expiresAt: new Date(new Date(NEXT).getTime() + ADDON_GRACE_DAYS * DAY).toISOString() }])
})

test('add-on subscriptions never count as a plan', () => {
  const d = reconcileDecision([{ status: 'active', plan_code: 'PLN_reach', next_payment_date: NEXT }], 'grow', ENV, NOW)
  assert.equal(d.plan, undefined)
})
