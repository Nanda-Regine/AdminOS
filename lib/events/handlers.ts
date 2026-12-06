import type { OwnEvent } from '@/lib/events/own'
import { debtRecoveryEngineHandler } from '@/inngest/functions/debtRecovery'

/** Every event in OWN_EVENTS must have exactly one handler here (the type enforces it). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EventHandler = (ctx: { event: { data: Record<string, unknown> }; step: any }) => Promise<unknown>

export const EVENT_HANDLERS: Record<OwnEvent, EventHandler> = {
  'adminos/invoice.overdue': debtRecoveryEngineHandler,
}
