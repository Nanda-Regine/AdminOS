import { inngest } from '@/inngest/client'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { sendEmail } from '@/lib/email/send'
import { renderEmail } from '@/lib/email/layout'

// Surveys go out by email (WhatsApp dropped 5 Dec 2026).

async function sendSurveyEmail(tenantId: string, to: string, name: string, url: string, reminder: boolean) {
  const { data: tenant } = await supabaseAdmin.from('tenants').select('name, settings').eq('id', tenantId).maybeSingle()
  const st = (tenant?.settings ?? {}) as Record<string, string | undefined>
  const business = st.trading_name || tenant?.name || 'Your service provider'
  const contactEmail = st.contact_email || st.owner_email
  const mail = renderEmail({
    preheader: 'It takes 30 seconds.',
    heading: reminder ? 'Still keen to hear from you' : 'How are we doing?',
    paragraphs: [
      reminder
        ? `Hi ${name}, you have not had a chance to share your feedback yet. It takes 30 seconds and helps ${business} improve.`
        : `Hi ${name}, ${business} would love to know how likely you are to recommend them (0–10). It takes 30 seconds.`,
    ],
    cta: { label: 'Give feedback', url },
    business: { name: business, contactEmail, address: st.address },
  })
  await sendEmail({ to, subject: reminder ? `A quick reminder from ${business}` : `How did ${business} do?`, ...mail, fromName: business, replyTo: contactEmail })
}

// Runs weekly on Wednesday at 10am — emails reminders for unanswered NPS surveys
export const npsReminderFunction = inngest.createFunction(
  { id: 'nps-reminder-weekly', retries: 1, triggers: [{ cron: '0 10 * * 3' }] },
  async ({ step }: any) => {
    const weekAgo  = new Date(Date.now() - 7  * 86400000).toISOString()
    const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString()

    // Find unanswered surveys sent 3-30 days ago (reminder window)
    const { data: surveys } = await supabaseAdmin
      .from('nps_surveys')
      .select('id, tenant_id, survey_token, contact:contacts(name:full_name, email)')
      .is('responded_at', null)
      .gte('sent_at', monthAgo)    // not older than 30 days
      .lte('sent_at', weekAgo)     // at least 7 days old
      .is('reminder_sent_at', null) // not already reminded

    if (!surveys || surveys.length === 0) {
      return { reminded: 0 }
    }

    let reminded = 0

    for (const survey of surveys) {
      const contact = survey.contact as { name?: string; email?: string } | null
      if (!contact?.email) continue

      const surveyUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? 'https://adminos.co.za'}/survey/${survey.survey_token}`

      await step.run(`remind-${survey.id}`, async () => {
        try {
          await sendSurveyEmail(survey.tenant_id, contact.email!, contact.name ?? 'there', surveyUrl, true)

          await supabaseAdmin
            .from('nps_surveys')
            .update({ reminder_sent_at: new Date().toISOString() })
            .eq('id', survey.id)

          reminded++
        } catch {
          // Non-fatal — continue processing other surveys
        }
      })
    }

    return { reminded, total_eligible: surveys.length }
  }
)

// Trigger: NPS survey created — send immediately
export const onNPSSurveySent = inngest.createFunction(
  { id: 'nps-survey-send', retries: 2, triggers: [{ event: 'adminos/nps.survey.created' }] },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async ({ event, step }: any) => {
    const { tenant_id, survey_token, contact_email, contact_name, survey_url } = event.data as {
      tenant_id: string
      survey_token: string
      contact_email: string
      contact_name: string
      survey_url: string
    }

    await step.run('send-email', () => sendSurveyEmail(tenant_id, contact_email, contact_name || 'there', survey_url, false))

    return { tenant_id, survey_token }
  }
)
