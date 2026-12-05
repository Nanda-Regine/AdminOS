import { inngest } from '@/inngest/client'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetchAll'
import { trialNudgeDay } from '@/lib/billing/trialNudgeDays'

/**
 * Daily at 09:00 SAST. Nothing ever sent `adminos/trial.expiring`, so the trial
 * reminder email never fired. The event id makes a re-run on the same day a
 * no-op.
 */
export const trialNudgeCron = inngest.createFunction(
  { id: 'trial-nudge-cron', retries: 1, triggers: [{ cron: '0 7 * * *' }] },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async ({ step }: any) => {
    const due = await step.run('find-ending-trials', async () => {
      const rows = await fetchAll<{ tenant_id: string; trial_ends_at: string | null }>((from, to) =>
        supabaseAdmin.from('subscriptions')
          .select('tenant_id, trial_ends_at')
          .eq('status', 'trialing')
          .order('tenant_id')
          .range(from, to))
      const now = Date.now()
      return rows.flatMap((r) => {
        const days = trialNudgeDay(r.trial_ends_at, now)
        return days ? [{ tenant_id: r.tenant_id, days_remaining: days }] : []
      })
    })

    if (due.length) {
      await step.sendEvent('send-nudges', due.map((d: { tenant_id: string; days_remaining: number }) => ({
        id: `trial-nudge:${d.tenant_id}:${d.days_remaining}`,
        name: 'adminos/trial.expiring',
        data: d,
      })))
    }

    return { due: due.length }
  }
)
