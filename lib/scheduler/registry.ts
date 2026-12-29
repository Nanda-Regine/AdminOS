/**
 * The jobs our own scheduler runs. Add a job here to schedule it; the table
 * row is created on the next tick. Cron strings may carry a
 * "TZ=Africa/Johannesburg " prefix. A job must be safe to run twice (the lease
 * prevents overlap, but a crash mid-run means the next tick runs it again).
 */
import { supabaseAdmin } from '@/lib/supabase/admin'
import { jobCtx } from '@/lib/scheduler/ctx'
import { runEvents } from '@/lib/events/dispatch'
import { trialExpiryCronHandler } from '@/inngest/functions/trialExpiry'
import { reconcileBilling } from '@/lib/billing/reconcile'
import { sequencesCronHandler } from '@/inngest/functions/sequencesCron'
import { runWellnessCheckIns } from '@/lib/workflows/wellness'
import { runColdLeadNudges } from '@/inngest/functions/salesColdLeads'
import { copyHubAttachmentsToR2 } from '@/lib/hub/copyToR2'
import { benchmarkCalculateFunctionHandler } from '@/inngest/functions/benchmarkCalculate'
import { loyaltyExpiryFunctionHandler } from '@/inngest/functions/loyaltyExpiry'
import { fanOutBriefCronHandler } from '@/inngest/functions/fanOutBrief'
import { fanOutHealthScoreCronHandler } from '@/inngest/functions/fanOutHealthScore'
import { fanOutDebtRecoveryCronHandler } from '@/inngest/functions/fanOutDebtRecovery'
import { cashflowForecastFunctionHandler } from '@/inngest/functions/cashflowForecast'
import { licenseRemindersCronFunctionHandler } from '@/inngest/functions/licenseRemindersCron'

export interface JobDef {
  id: string
  cron: string
  run: () => Promise<unknown>
}

const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()

/**
 * Telemetry only: this is the one place rows are really deleted. These tables
 * hold no business records or personal data (see 20261206_observability.sql),
 * so Rule #3 (soft delete) does not apply; unbounded growth would.
 */
async function pruneTelemetry() {
  const [events, runs, pending, seen] = await Promise.all([
    supabaseAdmin.from('app_events').delete({ count: 'exact' }).lt('created_at', days(90)),
    supabaseAdmin.from('job_runs').delete({ count: 'exact' }).lt('created_at', days(30)),
    supabaseAdmin.from('web_push_pending').delete({ count: 'exact' }).lt('created_at', days(7)),
    // Resolved errors older than 90 days. Open ones are never pruned.
    supabaseAdmin.from('app_errors').delete({ count: 'exact' }).lt('last_seen', days(90)).not('resolved_at', 'is', null),
  ])
  for (const r of [events, runs, pending, seen]) if (r.error) throw new Error(`prune failed: ${r.error.message}`)
  return { events: events.count, jobRuns: runs.count, webPush: pending.count, errors: seen.count }
}

export const JOBS: JobDef[] = [
  { id: 'telemetry-prune', cron: 'TZ=Africa/Johannesburg 30 3 * * *', run: pruneTelemetry },

  // Our own event queue: runs events whose handlers moved off Inngest (lib/events/own.ts).
  { id: 'event-dispatcher', cron: '*/5 * * * *', run: () => runEvents() },

  // Moved from Inngest (6 Dec 2026, phase B). Same ids and schedules (UTC). All idempotent.
  { id: 'trial-expiry-cron', cron: '0 3 * * *', run: () => trialExpiryCronHandler(jobCtx) },
  // Dec 29 2026: match our billing records to Paystack (missed renewals, ended plans, double billing).
  { id: 'billing-reconcile', cron: '15 3 * * *', run: () => reconcileBilling() },
  // Dec 29 2026: these two were never scheduled anywhere (WhatsApp-era Inngest code).
  { id: 'sequences-hourly', cron: '7 * * * *', run: () => sequencesCronHandler(jobCtx) },
  { id: 'hub-files-to-r2', cron: '*/30 * * * *', run: () => copyHubAttachmentsToR2() },
  { id: 'cold-lead-nudges-monday', cron: 'TZ=Africa/Johannesburg 0 8 * * 1', run: () => runColdLeadNudges() },
  { id: 'wellness-checkins-monday', cron: 'TZ=Africa/Johannesburg 0 8 * * 1', run: () => runWellnessCheckIns() },
  { id: 'benchmark-calculate-weekly', cron: '0 2 * * 0', run: () => benchmarkCalculateFunctionHandler(jobCtx) },
  { id: 'loyalty-expiry-year-end', cron: '0 23 31 12 *', run: () => loyaltyExpiryFunctionHandler(jobCtx) },

  // Phase C: fan-outs. They only list businesses and send events that Inngest functions still handle.
  { id: 'fan-out-brief-cron', cron: '0 3 * * 1-5', run: () => fanOutBriefCronHandler(jobCtx) },
  { id: 'fan-out-health-score-cron', cron: '0 2 * * 1', run: () => fanOutHealthScoreCronHandler(jobCtx) },
  { id: 'fan-out-debt-recovery-cron', cron: '0 8 * * *', run: () => fanOutDebtRecoveryCronHandler(jobCtx) },
  { id: 'cashflow-forecast-weekly', cron: '0 6 * * 1', run: () => cashflowForecastFunctionHandler(jobCtx) },
  { id: 'license-reminders-cron', cron: '0 7 * * 1', run: () => licenseRemindersCronFunctionHandler(jobCtx) },
]
