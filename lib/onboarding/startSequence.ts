import { inngest } from '@/inngest/client'

/**
 * Start the welcome emails for a new business. The event id stops a second
 * signup path from starting them twice. Never fails a signup.
 */
export async function startOnboardingSequence(tenantId: string): Promise<void> {
  try {
    await inngest.send({ id: `onboarding:${tenantId}`, name: 'adminos/subscription.activated', data: { tenant_id: tenantId } })
  } catch (e) {
    console.error('[onboarding] could not start the welcome sequence', tenantId, e)
  }
}
