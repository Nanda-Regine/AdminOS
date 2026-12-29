import type { OwnEvent } from '@/lib/events/own'
import { debtRecoveryEngineHandler } from '@/inngest/functions/debtRecovery'
import { cancelSupersededPlans } from '@/lib/billing/supersede'
import { syncStaffPacks } from '@/lib/billing/seats'
import { handleWidgetMessage } from '@/lib/widget/service'

/** Every event in OWN_EVENTS must have exactly one handler here (the type enforces it). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EventHandler = (ctx: { event: { data: Record<string, unknown> }; step: any }) => Promise<unknown>

export const EVENT_HANDLERS: Record<OwnEvent, EventHandler> = {
  'adminos/invoice.overdue': debtRecoveryEngineHandler,
  'adminos/billing.plan_activated': async ({ event }) => cancelSupersededPlans({
    tenantId: String(event.data.tenant_id ?? ''),
    plan: String(event.data.plan ?? ''),
    email: String(event.data.email ?? ''),
    planCode: event.data.plan_code ? String(event.data.plan_code) : null,
  }),
  'adminos/widget.message': async ({ event }) => handleWidgetMessage({
    tenantId: String(event.data.tenant_id ?? ''),
    conversationId: String(event.data.conversation_id ?? ''),
    messageId: String(event.data.message_id ?? ''),
  }),
  'adminos/billing.seats_changed': async ({ event }) => syncStaffPacks({
    tenantId: String(event.data.tenant_id ?? ''),
    email: String(event.data.email ?? ''),
  }),
}
