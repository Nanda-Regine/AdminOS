import { supabaseAdmin } from '@/lib/supabase/admin'
import { messageCustomer } from '@/lib/messaging/customer'
import { phoneMayBeMarketed } from '@/lib/reach/audience'
import { withOptOutFooter, personalise } from '@/lib/reach/consent'

// Hourly: send each due sequence step. Session 20 (sixth sitting):
// - Sent with sendWhatsApp(), i.e. the PLATFORM number, after checking the
//   tenant had its own — now sends from the tenant's number, as the business.
// - POPIA s69: checks consent/customer status and STOP replies before every
//   step (an opt-out cancels the enrollment), and every message carries the
//   business name + opt-out line.

// Dec 29 2026: WhatsApp is off, so steps go by email (the contact's email, found
// by the enrolment's identifier: an email, or a phone matched to a contact), with
// an unsubscribe link and the opt-out list honoured. Runs on our own scheduler
// (lib/scheduler/registry 'sequences-hourly'); it was never registered anywhere.
export const sequencesCronHandler = async ({ step }: any) => {
    const enrollments = await step.run('fetch-due-enrollments', async () => {
      const { data } = await supabaseAdmin
        .from('sequence_enrollments')
        .select('id, tenant_id, sequence_id, contact_identifier, current_step, next_step_at')
        .eq('status', 'active')
        .lte('next_step_at', new Date().toISOString())
        .limit(200)
      return data ?? []
    })

    if (!enrollments.length) return { processed: 0 }

    const sequenceIds = [...new Set(enrollments.map((e: { sequence_id: string }) => e.sequence_id))]
    const tenantIds   = [...new Set(enrollments.map((e: { tenant_id: string }) => e.tenant_id))]

    const [sequences, tenants] = await step.run('load-lookups', async () => {
      const [seqRes, tenantRes] = await Promise.all([
        supabaseAdmin.from('whatsapp_sequences').select('id, steps, tenant_id').is('deleted_at', null).in('id', sequenceIds),
        supabaseAdmin.from('tenants').select('id, name').in('id', tenantIds),
      ])
      return [seqRes.data ?? [], tenantRes.data ?? []]
    })

    const seqMap    = Object.fromEntries((sequences as Array<{ id: string; steps: unknown; tenant_id: string }>).map((s) => [s.id, s]))
    const tenantMap = Object.fromEntries((tenants as Array<{ id: string; name?: string; meta_phone_number_id?: string }>).map((t) => [t.id, t]))

    let processed = 0
    let failed    = 0

    for (const enrollment of enrollments) {
      await step.run(`process-enrollment-${enrollment.id}`, async () => {
        const seq    = seqMap[enrollment.sequence_id] as { steps: Array<{ delay_hours: number; message: string }> } | undefined
        const tenant = tenantMap[enrollment.tenant_id] as { name?: string; meta_phone_number_id?: string } | undefined

        if (!seq || !tenant) {
          await supabaseAdmin
            .from('sequence_enrollments')
            .update({ status: 'cancelled' })
            .eq('id', enrollment.id)
          return
        }

        const steps     = seq.steps
        const stepIndex = enrollment.current_step

        if (stepIndex >= steps.length) {
          await supabaseAdmin
            .from('sequence_enrollments')
            .update({ status: 'completed' })
            .eq('id', enrollment.id)
          processed++
          return
        }

        const step_item = steps[stepIndex]

        const ident = String(enrollment.contact_identifier ?? '').trim()
        const isEmail = ident.includes('@')
        if (!isEmail && !(await phoneMayBeMarketed(enrollment.tenant_id, ident))) {
          await supabaseAdmin
            .from('sequence_enrollments')
            .update({ status: 'cancelled' })
            .eq('id', enrollment.id)
          return
        }

        let email: string | null = isEmail ? ident : null
        let name: string | null = null
        {
          const q = supabaseAdmin.from('contacts').select('email, full_name').eq('tenant_id', enrollment.tenant_id).is('deleted_at', null).limit(1)
          const { data: c } = await (isEmail ? q.ilike('email', ident) : q.eq('phone', ident)).maybeSingle()
          email = email ?? ((c?.email as string | null) ?? null)
          name = (c?.full_name as string | null) ?? null
        }
        const sent = await messageCustomer({
          tenantId: enrollment.tenant_id, email, phone: isEmail ? null : ident, marketing: true,
          subject: `A message from ${tenant.name ?? 'us'}`,
          body: withOptOutFooter(personalise(step_item.message, name), tenant.name ?? ''),
        })
        if (!sent.sent && sent.reason !== 'failed') {
          // No email for this contact, or they opted out: stop the sequence.
          await supabaseAdmin.from('sequence_enrollments').update({ status: 'cancelled' }).eq('id', enrollment.id)
          return
        }
        if (!sent.sent) {
          console.error(`[sequences-cron] send failed for enrollment ${enrollment.id}:`, sent.error)
          failed++
          const retryAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
          await supabaseAdmin
            .from('sequence_enrollments')
            .update({ next_step_at: retryAt })
            .eq('id', enrollment.id)
          return
        }

        const nextIndex = stepIndex + 1
        const isDone    = nextIndex >= steps.length

        if (isDone) {
          await supabaseAdmin
            .from('sequence_enrollments')
            .update({ current_step: nextIndex, status: 'completed' })
            .eq('id', enrollment.id)
        } else {
          const nextDelay  = steps[nextIndex].delay_hours ?? 24
          const nextStepAt = new Date(Date.now() + nextDelay * 60 * 60 * 1000).toISOString()
          await supabaseAdmin
            .from('sequence_enrollments')
            .update({ current_step: nextIndex, next_step_at: nextStepAt })
            .eq('id', enrollment.id)
        }
        processed++
      })
    }

    return { processed, failed }
}
