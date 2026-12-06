import test from 'node:test'
import assert from 'node:assert/strict'
import { isOwnEvent, backoffMinutes, partitionEvents, OWN_EVENTS } from '../lib/events/own.ts'

test('events we own are routed to our queue, the rest stay on Inngest', () => {
  const { own, rest } = partitionEvents([
    { name: 'adminos/invoice.overdue' }, { name: 'adminos/brief.generate' }, { name: 'adminos/invoice.overdue' },
  ])
  assert.equal(own.length, 2)
  assert.deepEqual(rest.map((e) => e.name), ['adminos/brief.generate'])
  assert.equal(isOwnEvent('adminos/nothing'), false)
})

test('retries back off: 5, 15, 45 minutes, then every two hours', () => {
  assert.deepEqual([1, 2, 3, 4, 9].map(backoffMinutes), [5, 15, 45, 120, 120])
})

test('an event name is never listed twice', () => {
  assert.equal(new Set(OWN_EVENTS).size, OWN_EVENTS.length)
})
