import { inngest } from '@/inngest/client'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { fetchAll } from '@/lib/supabase/fetchAll'

export const fanOutHealthScoreCronHandler = async ({ step }: any) => {
  const tenants = await step.run('fetch-tenants', async () => {
    return fetchAll<{ id: string }>((from, to) =>
      supabaseAdmin.from('tenants').select('id').eq('active', true).order('id').range(from, to)) // plan_type has no 'cancelled' value; that filter crashed nightly
  })

  if (!tenants.length) return { triggered: 0 }

  await step.run('send-events', async () => {
    await inngest.send(
      tenants.map((t: any) => ({
        name: 'adminos/health.score.calculate' as const,
        data: { tenant_id: t.id },
      }))
    )
  })

  return { triggered: tenants.length }
}

export const fanOutHealthScoreCron = inngest.createFunction(
  { id: 'fan-out-health-score-cron', retries: 0, triggers: [{ cron: '0 2 * * 1' }] },
  fanOutHealthScoreCronHandler
)
