/**
 * The one way to send an event. Events we handle go into our own queue
 * (event_queue); the rest still go to Inngest. Callers never need to know which.
 * `dedupeKey` makes a send idempotent: the same (event, key) is queued once.
 * Throws if the queue write fails, so callers do not report success for work
 * that was never queued.
 */
import { inngest } from '@/inngest/client'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { partitionEvents } from '@/lib/events/own'

export interface OutEvent {
  name: string
  data: Record<string, unknown>
  dedupeKey?: string
}

export async function emitEvents(events: readonly OutEvent[]): Promise<void> {
  if (events.length === 0) return
  const { own, rest } = partitionEvents(events)

  if (own.length) {
    const { error } = await supabaseAdmin.from('event_queue').upsert(
      own.map((e) => ({
        name: e.name,
        tenant_id: typeof e.data.tenant_id === 'string' ? e.data.tenant_id : null,
        data: e.data,
        dedupe_key: e.dedupeKey ?? null,
      })),
      { onConflict: 'name,dedupe_key', ignoreDuplicates: true },
    )
    if (error) throw new Error(`Could not queue events: ${error.message}`)
  }
  if (rest.length) {
    await inngest.send(rest.map((e) => ({ name: e.name, data: e.data })) as Parameters<typeof inngest.send>[0])
  }
}
