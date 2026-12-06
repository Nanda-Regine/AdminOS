import { Middleware } from 'inngest'
import { recordJobRun } from '@/lib/observe/server'

/**
 * Records every background-job outcome in job_runs, so a failing job reaches
 * the owner (dashboard strip) instead of living only in Inngest's dashboard.
 * A failed attempt that will be retried is "retrying"; only the final failure
 * is "failed". Never throws (recordJobRun swallows its own errors).
 */
const tenantOf = (ctx: unknown): string | null => {
  const data = (ctx as { event?: { data?: { tenant_id?: unknown } } })?.event?.data
  return typeof data?.tenant_id === 'string' ? data.tenant_id : null
}

export class JobHealthMiddleware extends Middleware.BaseMiddleware {
  readonly id = 'job-health'

  async onRunComplete({ ctx, fn }: Middleware.OnRunCompleteArgs) {
    await recordJobRun({ jobId: fn.id(), status: 'ok', tenantId: tenantOf(ctx) })
  }

  async onRunError({ ctx, fn, error, isFinalAttempt }: Middleware.OnRunErrorArgs) {
    await recordJobRun({
      jobId: fn.id(),
      status: isFinalAttempt ? 'failed' : 'retrying',
      tenantId: tenantOf(ctx),
      error: error.message,
    })
  }
}
