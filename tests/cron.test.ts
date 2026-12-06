import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCron, nextRun } from '../lib/scheduler/cron.ts'

const at = (iso: string) => new Date(iso)
const iso = (d: Date) => d.toISOString()

test('every 5 minutes lands on the next multiple of five, strictly after now', () => {
  assert.equal(iso(nextRun('*/5 * * * *', at('2026-12-06T17:52:10Z'))), '2026-12-06T17:55:00.000Z')
  assert.equal(iso(nextRun('*/5 * * * *', at('2026-12-06T17:55:00Z'))), '2026-12-06T18:00:00.000Z')
})

test('daily in SAST: 08:00 SAST is 06:00 UTC', () => {
  const cron = 'TZ=Africa/Johannesburg 0 8 * * *'
  assert.equal(iso(nextRun(cron, at('2026-12-06T05:59:00Z'))), '2026-12-06T06:00:00.000Z')
  assert.equal(iso(nextRun(cron, at('2026-12-06T06:00:00Z'))), '2026-12-07T06:00:00.000Z')
})

test('SAST midnight rolls the UTC date back a day', () => {
  // 00:30 SAST on the 1st = 22:30 UTC on the 30th/31st
  assert.equal(iso(nextRun('TZ=Africa/Johannesburg 30 0 1 * *', at('2026-12-06T00:00:00Z'))), '2026-12-31T22:30:00.000Z')
})

test('weekday ranges: Mon-Fri 03:00 UTC skips the weekend', () => {
  // 2026-12-04 is a Friday
  assert.equal(iso(nextRun('0 3 * * 1-5', at('2026-12-04T03:00:00Z'))), '2026-12-07T03:00:00.000Z')
})

test('Sunday works as 0 and as 7', () => {
  assert.equal(iso(nextRun('0 3 * * 0', at('2026-12-06T04:00:00Z'))), '2026-12-13T03:00:00.000Z')
  assert.equal(iso(nextRun('0 3 * * 7', at('2026-12-06T04:00:00Z'))), '2026-12-13T03:00:00.000Z')
})

test('monthly on the 20th, and a day-of-month that skips short months', () => {
  assert.equal(iso(nextRun('0 8 20 * *', at('2026-12-21T00:00:00Z'))), '2027-01-20T08:00:00.000Z')
  assert.equal(iso(nextRun('0 0 31 * *', at('2027-01-31T00:00:00Z'))), '2027-03-31T00:00:00.000Z')
})

test('when both day-of-month and weekday are set, either matches (standard cron)', () => {
  // the 1st OR a Monday: after Mon 2026-12-07 the next is Mon 2026-12-14
  assert.equal(iso(nextRun('0 9 1 * 1', at('2026-12-07T09:00:00Z'))), '2026-12-14T09:00:00.000Z')
})

test('lists, ranges and steps', () => {
  assert.equal(iso(nextRun('0,30 9-10 * * *', at('2026-12-06T09:30:00Z'))), '2026-12-06T10:00:00.000Z')
  assert.equal(iso(nextRun('10-20/5 * * * *', at('2026-12-06T09:00:00Z'))), '2026-12-06T09:10:00.000Z')
})

test('bad expressions are rejected loudly', () => {
  for (const bad of ['* * * *', '61 * * * *', '* 24 * * *', '*/0 * * * *', 'a b c d e', 'TZ=Europe/London 0 8 * * *']) {
    assert.throws(() => parseCron(bad), undefined, bad)
  }
})

test('every cron the app already uses parses and fires', () => {
  const used = ['0 7 * * 1', '0 2 * * 1', '0 * * * *', 'TZ=Africa/Johannesburg 30 6 * * *', 'TZ=Africa/Johannesburg 0 8 * * 1',
    'TZ=Africa/Johannesburg 0 5 1 * *', 'TZ=Africa/Johannesburg 0 * * * *', '30 2 * * *', '0 9 * * 5', '0 8 20 * *', '0 6 1 * *', '0 3 * * 1-5', '0 3 * * 0']
  for (const c of used) assert.ok(nextRun(c, at('2026-12-06T12:00:00Z')).getTime() > at('2026-12-06T12:00:00Z').getTime(), c)
})
