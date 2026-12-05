import { inngest } from '@/inngest/client'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { sendOwnerEmail } from '@/lib/email/lifecycle'
import { trialNudgeEmail } from '@/lib/email/templates'

export const trialNudgeSequence = inngest.createFunction(
  { id: 'trial-nudge-sequence', retries: 1, triggers: [{ event: 'adminos/trial.expiring' }] },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async ({ event, step }: any) => {
    const { tenant_id, days_remaining } = event.data as { tenant_id: string; days_remaining: number }

    const urgency = days_remaining <= 2 ? 'final' : days_remaining <= 5 ? 'urgent' : 'friendly'

    const [convCount, invoiceCount, docsCount] = await step.run('get-roi-data', async () => {
      const [c, i, d] = await Promise.all([
        supabaseAdmin.from('conversations').select('id', { count: 'exact' }).eq('tenant_id', tenant_id),
        supabaseAdmin.from('invoices').select('id', { count: 'exact' }).is('deleted_at', null).eq('tenant_id', tenant_id),
        supabaseAdmin.from('documents').select('id', { count: 'exact' }).is('deleted_at', null).eq('tenant_id', tenant_id),
      ])
      return [c.count ?? 0, i.count ?? 0, d.count ?? 0]
    })

    // Throws when Resend refuses, so the step fails visibly instead of
    // returning status 'sent' for an email that never left.
    const status = await step.run('send-nudge-email', () =>
      sendOwnerEmail(tenant_id, (owner) => trialNudgeEmail({
        ...owner,
        daysRemaining: days_remaining,
        conversations: convCount,
        invoices: invoiceCount,
        documents: docsCount,
      })))

    return { tenant_id, days_remaining, urgency, status }
  }
)
