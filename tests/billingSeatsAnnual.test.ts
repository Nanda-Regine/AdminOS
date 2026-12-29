import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  planCodeInfo, planFromCode, planPeriodEnd, staffLimit, supersededPlanCodes, disableEndsPlan,
} from '../lib/billing/accessLogic.ts'
import { reconcileDecision } from '../lib/billing/reconcileLogic.ts'

const ENV = {
  PAYSTACK_PLAN_ADMINOS_SOLO: 'PLN_solo', PAYSTACK_PLAN_ADMINOS_GROW: 'PLN_grow',
  PAYSTACK_PLAN_ADMINOS_OPERATE: 'PLN_op', PAYSTACK_PLAN_ADMINOS_SCALE: 'PLN_scale',
  PAYSTACK_PLAN_ADMINOS_PARTNER: 'PLN_partner',
  PAYSTACK_PLAN_ADMINOS_GROW_ANNUAL: 'PLN_grow_y',
  PAYSTACK_PLAN_ADMINOS_STAFF_PACK: 'PLN_pack',
}
const NOW = Date.parse('2027-01-10T00:00:00Z')

test('yearly codes map to the plan and the yearly interval', () => {
  assert.deepEqual(planCodeInfo('PLN_grow_y', ENV), { plan: 'grow', interval: 'annual' })
  assert.deepEqual(planCodeInfo('PLN_grow', ENV), { plan: 'grow', interval: 'monthly' })
  assert.equal(planFromCode('PLN_grow_y', ENV), 'grow')
  assert.equal(planFromCode('PLN_pack', ENV), null)
})

test('a yearly plan is paid for twelve months', () => {
  assert.equal(planPeriodEnd(new Date('2027-01-10T00:00:00Z'), 'annual').toISOString(), '2028-01-10T00:00:00.000Z')
  assert.equal(planPeriodEnd(new Date('2027-01-10T00:00:00Z'), 'monthly').toISOString(), '2027-02-10T00:00:00.000Z')
})

test('staff limit = plan cap + 5 per pack; no cap stays no cap', () => {
  assert.equal(staffLimit(10, 0), 10)
  assert.equal(staffLimit(10, 2), 20)
  assert.equal(staffLimit(null, 3), null)
  assert.equal(staffLimit(2, -1), 2)
})

test('switching Grow monthly → Grow yearly cancels the monthly one, not the yearly', () => {
  const { codes } = supersededPlanCodes('grow', ENV, 'PLN_grow_y')
  assert.ok(codes.includes('PLN_grow'))
  assert.ok(!codes.includes('PLN_grow_y'))
  assert.ok(codes.includes('PLN_op'))
  assert.ok(!codes.includes('PLN_pack'), 'staff packs are never superseded by a plan change')
})

test('without the paid code, both intervals of the new plan are kept', () => {
  const { codes } = supersededPlanCodes('grow', ENV)
  assert.ok(!codes.includes('PLN_grow') && !codes.includes('PLN_grow_y'))
})

test('the cancelled old monthly does not end access when they now pay yearly', () => {
  assert.equal(disableEndsPlan('grow', 'grow', 'PLN_grow', 'PLN_grow_y'), false)
  assert.equal(disableEndsPlan('grow', 'grow', 'PLN_grow_y', 'PLN_grow_y'), true)
  assert.equal(disableEndsPlan('grow', 'grow', 'PLN_grow', null), true)
})

test('reconcile counts live packs and prefers the yearly code on the same plan', () => {
  const d = reconcileDecision([
    { plan_code: 'PLN_grow', status: 'active', next_payment_date: '2027-02-01T00:00:00Z' },
    { plan_code: 'PLN_grow_y', status: 'active', next_payment_date: '2028-01-01T00:00:00Z' },
    { plan_code: 'PLN_pack', status: 'active', next_payment_date: '2027-02-01T00:00:00Z' },
    { plan_code: 'PLN_pack', status: 'non-renewing', next_payment_date: '2027-01-20T00:00:00Z' },
    { plan_code: 'PLN_pack', status: 'completed' },
  ], 'grow', ENV, NOW)
  assert.equal(d.staffPacks, 2)
  assert.equal(d.plan?.interval, 'annual')
  assert.equal(d.plan?.code, 'PLN_grow_y')
  assert.equal(d.doubleBilled, true)
})

test('no pack code configured = pack count unknown (left alone)', () => {
  const { PAYSTACK_PLAN_ADMINOS_STAFF_PACK: _, ...noPack } = ENV
  assert.equal(reconcileDecision([], 'grow', noPack, NOW).staffPacks, null)
})
