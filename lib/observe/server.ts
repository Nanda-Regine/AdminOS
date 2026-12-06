/**
 * First-party recorders. Every function here is best-effort and NEVER throws:
 * observability must not be able to break a request or a job. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase/admin'
import { fingerprintOf, trimStack, type ErrorSource } from '@/lib/observe/fingerprint'

export async function captureError(
  err: unknown,
  ctx: { source: ErrorSource; route?: string | null; tenantId?: string | null },
): Promise<void> {
  try {
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unknown error')
    const fingerprint = await fingerprintOf(ctx.source, e.message, ctx.route)
    await supabaseAdmin.rpc('app_error_record', {
      p_fingerprint: fingerprint,
      p_source: ctx.source,
      p_message: e.message,
      p_detail: trimStack(e.stack),
      p_route: ctx.route ?? null,
      p_tenant: ctx.tenantId ?? null,
    })
  } catch { /* never break the caller */ }
}

export async function trackEvent(
  name: string,
  ctx: { tenantId?: string | null; userId?: string | null; path?: string | null; props?: Record<string, string | number | boolean> },
): Promise<void> {
  try {
    await supabaseAdmin.from('app_events').insert({
      name: name.slice(0, 60),
      tenant_id: ctx.tenantId ?? null,
      user_id: ctx.userId ?? null,
      path: ctx.path ? ctx.path.split('?')[0].slice(0, 200) : null,
      props: ctx.props ?? {},
    })
  } catch { /* never break the caller */ }
}

export async function recordJobRun(run: {
  jobId: string
  status: 'ok' | 'retrying' | 'failed'
  tenantId?: string | null
  error?: string | null
}): Promise<void> {
  try {
    await supabaseAdmin.from('job_runs').insert({
      job_id: run.jobId.slice(0, 120),
      status: run.status,
      tenant_id: run.tenantId ?? null,
      error: run.error ? run.error.slice(0, 500) : null,
    })
    if (run.status === 'failed') {
      await captureError(new Error(run.error ?? 'Job failed'), { source: 'job', route: run.jobId, tenantId: run.tenantId })
    }
  } catch { /* never break the caller */ }
}
