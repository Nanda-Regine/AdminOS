import { supabaseAdmin } from '@/lib/supabase/admin'
import { jobCtx } from '@/lib/scheduler/ctx'
import { EVENT_HANDLERS } from '@/lib/events/handlers'
import { isOwnEvent, backoffMinutes } from '@/lib/events/own'
import { recordJobRun } from '@/lib/observe/server'

interface Row { id: string; name: string; tenant_id: string | null; data: Record<string, unknown>; attempts: number; max_attempts: number }

/**
 * Run due events. Called by the scheduler job "event-dispatcher" every tick.
 * At-least-once: a handler may run twice after a crash, so handlers must be safe
 * to repeat (debt recovery has a cadence guard). Failures retry with backoff and
 * only the FINAL failure is reported as "failed" to the owner's health strip.
 */
export async function runEvents(now = new Date(), limit = 25): Promise<{ done: number; retried: number; failed: number }> {
  const out = { done: 0, retried: 0, failed: 0 }
  const { data, error } = await supabaseAdmin.rpc('event_claim', { p_now: now.toISOString(), p_limit: limit, p_lease: '10 minutes' })
  if (error) throw new Error(`event_claim failed: ${error.message}`)

  for (const row of (data ?? []) as Row[]) {
    try {
      if (!isOwnEvent(row.name)) throw new Error(`No handler for event "${row.name}"`)
      await EVENT_HANDLERS[row.name]({ event: { data: row.data }, step: jobCtx.step })
      await supabaseAdmin.from('event_queue').update({ status: 'done', completed_at: new Date().toISOString(), lease_until: null, error: null }).eq('id', row.id)
      await recordJobRun({ jobId: row.name, status: 'ok', tenantId: row.tenant_id })
      out.done++
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      const final = row.attempts >= row.max_attempts
      await supabaseAdmin.from('event_queue').update(final
        ? { status: 'failed', error: message.slice(0, 500), lease_until: null }
        : { status: 'pending', error: message.slice(0, 500), lease_until: null, next_attempt_at: new Date(Date.now() + backoffMinutes(row.attempts) * 60_000).toISOString() },
      ).eq('id', row.id)
      await recordJobRun({ jobId: row.name, status: final ? 'failed' : 'retrying', tenantId: row.tenant_id, error: message })
      if (final) out.failed++
      else out.retried++
    }
  }
  return out
}
