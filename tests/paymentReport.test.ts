import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paymentReportHolds, cleanPaymentNote, PAYMENT_REPORT_HOLD_DAYS } from '../lib/invoices/paymentReport.ts'

const NOW = Date.parse('2027-01-10T12:00:00Z')
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString()

test('a recent "I\'ve paid" holds reminders; an old one does not', () => {
  assert.equal(paymentReportHolds(daysAgo(1), NOW), true)
  assert.equal(paymentReportHolds(daysAgo(PAYMENT_REPORT_HOLD_DAYS - 0.1), NOW), true)
  assert.equal(paymentReportHolds(daysAgo(PAYMENT_REPORT_HOLD_DAYS), NOW), false)
  assert.equal(paymentReportHolds(null, NOW), false)
  assert.equal(paymentReportHolds('not a date', NOW), false)
  assert.equal(paymentReportHolds(daysAgo(-3), NOW), false, 'a date far in the future is ignored')
})

test('the note is one short plain line', () => {
  assert.equal(cleanPaymentNote('  Paid  from\nFNB <b>today</b> '), 'Paid from FNB btoday/b')
  assert.equal(cleanPaymentNote('x'.repeat(500))?.length, 200)
  assert.equal(cleanPaymentNote(''), null)
  assert.equal(cleanPaymentNote(42), null)
})
