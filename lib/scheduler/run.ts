import { supabaseAdmin } from '@/lib/supabase/admin'
import { nextRun } from '@/lib/scheduler/cron'
import { JOBS } from '@/lib/scheduler/registry'
import { recordJobRun } from '@/lib/observe/server'

const LEASE = '10 minutes'

/** Make the table match the code registry: new jobs are added, changed schedules recomputed. */
async function syncRegistry(now: Date) {
  const { data: rows } = await supabaseAdmin.from('scheduled_jobs').select('id, cron')
  const known = new Map((rows ?? []).map((r) => [r.id as string, r.cron as string]))
  for (const job of JOBS) {
    if (known.get(job.id) === job.cron) continue
    await supabaseAdmin.from('scheduled_jobs').upsert(
      { id: job.id, cron: job.cron, next_run_at: nextRun(job.cron, now).toISOString(), updated_at: now.toISOString() },
      { onConflict: 'id' },
    )
  }
}

/** One scheduler tick: run every job that is due. Called every 5 minutes by the Worker's cron trigger. */
export async function runDueJobs(now = new Date()): Promise<{ ran: string[]; failed: string[] }> {
  const out = { ran: [] as string[], failed: [] as string[] }
  await syncRegistry(now)

  const { data: claimed, error } = await supabaseAdmin.rpc('scheduler_claim', { p_now: now.toISOString(), p_lease: LEASE })
  if (error) throw new Error(`scheduler_claim failed: ${error.message}`)

  for (const row of (claimed ?? []) as { id: string; cron: string }[]) {
    const job = JOBS.find((j) => j.id === row.id)
    let status: 'ok' | 'failed' = 'ok'
    try {
      if (!job) throw new Error(`No job registered for "${row.id}"`)
      await job.run()
      out.ran.push(row.id)
      await recordJobRun({ jobId: row.id, status: 'ok' })
    } catch (e) {
      status = 'failed'
      out.failed.push(row.id)
      await recordJobRun({ jobId: row.id, status: 'failed', error: e instanceof Error ? e.message : String(e) })
    }
    // Always schedule the next run from NOW: a missed window is skipped, never replayed in a burst.
    await supabaseAdmin.from('scheduled_jobs').update({
      last_run_at: now.toISOString(), last_status: status,
      next_run_at: nextRun(row.cron, new Date()).toISOString(), lease_until: null, updated_at: new Date().toISOString(),
    }).eq('id', row.id)
  }
  return out
}
