/**
 * Which events our own queue handles. Everything else still goes to Inngest.
 * Add a name here ONLY together with its handler in lib/events/handlers.ts
 * and after unregistering the Inngest function that used to consume it.
 * No imports: loaded directly by tests.
 */
export const OWN_EVENTS = [
  'adminos/invoice.overdue',
  'adminos/billing.plan_activated',   // cancel the superseded Paystack plan (lib/billing/supersede)
  'adminos/billing.seats_changed',    // recount extra-staff packs from Paystack (lib/billing/seats)
  'adminos/widget.message',           // website chat: notify owner + AI first reply (lib/widget/service)
] as const
export type OwnEvent = (typeof OWN_EVENTS)[number]

export const isOwnEvent = (name: string): name is OwnEvent => (OWN_EVENTS as readonly string[]).includes(name)

/** Seconds-free backoff in minutes after a failed attempt (1-based). */
export function backoffMinutes(attempt: number): number {
  return [5, 15, 45][attempt - 1] ?? 120
}

export function partitionEvents<T extends { name: string }>(events: readonly T[]): { own: T[]; rest: T[] } {
  return { own: events.filter((e) => isOwnEvent(e.name)), rest: events.filter((e) => !isOwnEvent(e.name)) }
}
