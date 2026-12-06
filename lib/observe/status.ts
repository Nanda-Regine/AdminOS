import { supabaseAdmin } from '@/lib/supabase/admin'

export interface SystemStatus {
  failedJobs: { job: string; count: number; last: string; error: string | null }[]
  retrying: number
  openErrors: { message: string; route: string | null; occurrences: number; last_seen: string }[]
  healthy: boolean
}

/** What this business's owner needs to know in the last 24 hours. Own tenant only. */
export async function getSystemStatus(tenantId: string): Promise<SystemStatus> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString()
  const [jobs, errors] = await Promise.all([
    supabaseAdmin.from('job_runs').select('job_id, status, error, created_at')
      .eq('tenant_id', tenantId).gte('created_at', since).in('status', ['failed', 'retrying'])
      .order('created_at', { ascending: false }).limit(200),
    supabaseAdmin.from('app_errors').select('message, route, occurrences, last_seen')
      .eq('tenant_id', tenantId).is('resolved_at', null).gte('last_seen', since)
      .order('last_seen', { ascending: false }).limit(5),
  ])
  const failed = new Map<string, { job: string; count: number; last: string; error: string | null }>()
  let retrying = 0
  for (const r of jobs.data ?? []) {
    if (r.status === 'retrying') { retrying++; continue }
    const cur = failed.get(r.job_id)
    if (cur) cur.count++
    else failed.set(r.job_id, { job: r.job_id, count: 1, last: r.created_at, error: r.error })
  }
  const failedJobs = [...failed.values()].slice(0, 5)
  const openErrors = errors.data ?? []
  return { failedJobs, retrying, openErrors, healthy: failedJobs.length === 0 && openErrors.length === 0 }
}
