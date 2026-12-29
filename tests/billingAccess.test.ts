import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveAccess, effectivePlan, planAllows, seatAvailable, replyLanguage,
  planFromCode, supersededPlanCodes, disableEndsPlan, addonPeriodEnd,
  ADDON_GRACE_DAYS,
} from '../lib/billing/accessLogic.ts'

const DAY = 86_400_000
const NOW = 1_700_000_000_000
const at = (days: number) => new Date(NOW + days * DAY).toISOString()

// ─── resolveAccess ──────────────────────────────────────────────────────────

test('no subscription row is open, never locked', () => {
  assert.equal(resolveAccess(null, NOW), 'none')
})

test('trial: open until trial_ends_at, lapsed after (the bug: lapsed trials kept everything)', () => {
  assert.equal(resolveAccess({ status: 'trialing', trial_ends_at: at(3) }, NOW), 'trial')
  assert.equal(resolveAccess({ status: 'trialing', trial_ends_at: at(-1) }, NOW), 'lapsed')
  assert.equal(resolveAccess({ status: 'trialing', trial_ends_at: null }, NOW), 'trial')
})

test('past_due (set by the trial cron) and suspended are lapsed', () => {
  assert.equal(resolveAccess({ status: 'past_due' }, NOW), 'lapsed')
  assert.equal(resolveAccess({ status: 'suspended' }, NOW), 'lapsed')
})

test('active never lapses on a date alone (renewals may arrive without our metadata)', () => {
  assert.equal(resolveAccess({ status: 'active', current_period_end: at(10) }, NOW), 'active')
  assert.equal(resolveAccess({ status: 'active', current_period_end: at(-90) }, NOW), 'active')
})

test('active with no period recorded (legacy/manual) stays open', () => {
  assert.equal(resolveAccess({ status: 'active', current_period_end: null }, NOW), 'active')
})

test('cancelled: keeps what they paid for until the period ends (the bug: kept the tier forever)', () => {
  assert.equal(resolveAccess({ status: 'cancelled', current_period_end: at(5) }, NOW), 'ending')
  assert.equal(resolveAccess({ status: 'cancelled', current_period_end: at(-1) }, NOW), 'lapsed')
  assert.equal(resolveAccess({ status: 'cancelled', current_period_end: null }, NOW), 'lapsed')
})

test('unknown status fails open', () => {
  assert.equal(resolveAccess({ status: 'something_new' }, NOW), 'active')
})

// ─── plans and features ─────────────────────────────────────────────────────

test('a lapsed business falls back to solo; others keep their plan', () => {
  assert.equal(effectivePlan('scale', 'lapsed'), 'solo')
  assert.equal(effectivePlan('scale', 'active'), 'scale')
  assert.equal(effectivePlan('scale', 'ending'), 'scale')
  assert.equal(effectivePlan('not-a-plan', 'active'), 'solo')
})

test('feature ladder matches the landing page', () => {
  assert.equal(planAllows('solo', 'payroll'), true)
  assert.equal(planAllows('solo', 'health_score'), false)
  assert.equal(planAllows('operate', 'health_score'), true)
  assert.equal(planAllows('solo', 'academy'), false)
  assert.equal(planAllows('grow', 'academy'), true)
  assert.equal(planAllows('operate', 'valuation'), false)
  assert.equal(planAllows('scale', 'valuation'), true)
  assert.equal(planAllows('partner', 'branches'), true)
})

test('seats: null is unlimited, otherwise strictly below the max', () => {
  assert.equal(seatAvailable(null, 500), true)
  assert.equal(seatAvailable(5, 4), true)
  assert.equal(seatAvailable(5, 5), false)
  assert.equal(seatAvailable(1, 0), true)
})

// ─── languages ──────────────────────────────────────────────────────────────

test('all four detected languages are free on every plan', () => {
  assert.equal(replyLanguage('Zulu', false), 'Zulu')
  assert.equal(replyLanguage('Xhosa', false), 'Xhosa')
  assert.equal(replyLanguage('Afrikaans', false), 'Afrikaans')
  assert.equal(replyLanguage('English', false), 'English')
  assert.equal(replyLanguage(undefined, false), 'English')
  assert.equal(replyLanguage('Sesotho', false), 'English')
})

test('a trial runs on Operate; a paid higher plan keeps its own', () => {
  assert.equal(effectivePlan('solo', 'trial'), 'operate')
  assert.equal(effectivePlan('grow', 'trial'), 'operate')
  assert.equal(effectivePlan('scale', 'trial'), 'scale')
  assert.equal(effectivePlan('solo', 'lapsed'), 'solo')
  assert.equal(effectivePlan('solo', 'active'), 'solo')
})

test('with the add-on, every detected language is answered in kind', () => {
  assert.equal(replyLanguage('Zulu', true), 'Zulu')
  assert.equal(replyLanguage('Xhosa', true), 'Xhosa')
})

// ─── Paystack plan codes ────────────────────────────────────────────────────

const ENV = {
  PAYSTACK_PLAN_ADMINOS_SOLO: 'PLN_solo',
  PAYSTACK_PLAN_ADMINOS_GROW: 'PLN_grow ',
  PAYSTACK_PLAN_ADMINOS_OPERATE: 'PLN_op',
  PAYSTACK_PLAN_ADMINOS_SCALE: 'PLN_scale',
}

test('plan codes map back to plans (trimmed); unknown codes map to null', () => {
  assert.equal(planFromCode('PLN_grow', ENV), 'grow')
  assert.equal(planFromCode('PLN_scale', ENV), 'scale')
  assert.equal(planFromCode('PLN_ring', ENV), null)
  assert.equal(planFromCode(null, ENV), null)
})

test('after paying for a plan, every other plan code is cancelled; unset ones are reported', () => {
  const { codes, missing } = supersededPlanCodes('operate', ENV)
  assert.deepEqual(codes.sort(), ['PLN_grow', 'PLN_scale', 'PLN_solo'])
  assert.deepEqual(missing, ['partner'])
  assert.equal(codes.includes('PLN_op'), false)
})

test('cancelling the OLD plan after a plan change does not end access (the double-billing fix)', () => {
  assert.equal(disableEndsPlan('grow', 'operate'), false)
  assert.equal(disableEndsPlan('operate', 'operate'), true)
  assert.equal(disableEndsPlan(null, 'operate'), true)
})

test('add-on period is one month plus the add-on grace', () => {
  const from = new Date('2026-01-15T10:00:00Z')
  const end = addonPeriodEnd(from)
  assert.equal(end.toISOString(), new Date(Date.UTC(2026, 1, 15, 10) + ADDON_GRACE_DAYS * DAY).toISOString())
})
