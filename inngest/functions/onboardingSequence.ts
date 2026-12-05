import { inngest } from '@/inngest/client'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { sendWhatsAppTemplate } from '@/lib/whatsapp/send'
import { WHATSAPP_TEMPLATES } from '@/lib/whatsapp/templates'
import { seedDefaultRoles, assignRole } from '@/lib/auth/permissions'
import { sendOwnerEmail } from '@/lib/email/lifecycle'
import { setupGuideEmail, morningBriefEmail, weekCheckInEmail } from '@/lib/email/templates'

const DAY_MS = 24 * 60 * 60 * 1000

export const onboardingSequence = inngest.createFunction(
  { id: 'onboarding-sequence', retries: 2, triggers: [{ event: 'adminos/subscription.activated' }] },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async ({ event, step }: any) => {
    const { tenant_id } = event.data as { tenant_id: string }
    // Anchor every delay to when the subscription started. Date.now() is
    // re-evaluated on each replay, so "day 3" used to land on ~day 4 and
    // "day 7" on ~day 11 (each sleep counted from the end of the previous one).
    const startedAt: number = event.ts ?? Date.now()

    const tenant = await step.run('load-tenant', async () => {
      const { data } = await supabaseAdmin
        .from('tenants')
        .select('name, settings')
        .eq('id', tenant_id)
        .single()
      return data
    })

    // Seed default roles (owner, admin, manager, staff, field_agent, client)
    await step.run('seed-roles', async () => {
      await seedDefaultRoles(tenant_id)
    })

    // Assign the owner user their owner role
    const ownerId = (tenant?.settings as Record<string, string>)?.owner_user_id
    if (ownerId) {
      await step.run('assign-owner-role', async () => {
        await assignRole({ userId: ownerId, tenantId: tenant_id, roleName: 'owner' })
      })
    }

    const ownerPhone = (tenant?.settings as Record<string, string>)?.owner_phone
    const ownerName  = (tenant?.settings as Record<string, string>)?.owner_name ?? 'there'

    // Immediate: Welcome WhatsApp
    if (ownerPhone && process.env.META_PHONE_NUMBER_ID) {
      await step.run('send-welcome-whatsapp', async () => {
        // A WhatsApp failure must not stop the emails that follow.
        await sendWhatsAppTemplate(
          process.env.META_PHONE_NUMBER_ID!,
          ownerPhone,
          WHATSAPP_TEMPLATES.ONBOARDING_WELCOME,
          'en',   // Meta template language — NOT en_ZA (that code doesn't exist → send 404s)
          [{ type: 'body', parameters: [{ type: 'text', text: ownerName }] }]
        ).catch((e) => console.error('[onboarding] welcome WhatsApp failed', tenant_id, e))
      })
    }

    // Day 1: Setup guide email
    await step.sleepUntil('day-1-setup-email', new Date(startedAt + 1 * DAY_MS))
    await step.run('send-setup-guide', () => sendOwnerEmail(tenant_id, setupGuideEmail))

    // Day 3: First brief walkthrough
    await step.sleepUntil('day-3-brief-guide', new Date(startedAt + 3 * DAY_MS))
    await step.run('send-brief-guide', () => sendOwnerEmail(tenant_id, morningBriefEmail))

    // Day 7: Check-in
    await step.sleepUntil('day-7-checkin', new Date(startedAt + 7 * DAY_MS))
    await step.run('send-day7-checkin', () => sendOwnerEmail(tenant_id, weekCheckInEmail))

    return { tenant_id, status: 'sequence_complete' }
  }
)
