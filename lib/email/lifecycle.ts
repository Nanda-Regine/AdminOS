/**
 * Sends one tips/reminder email to a business owner. The tenant is read at send
 * time, so someone who unsubscribed on day 2 gets nothing on day 3.
 */

import { supabaseAdmin } from '@/lib/supabase/admin'
import { sendEmail } from '@/lib/email/send'
import { SUPPORT_EMAIL } from '@/lib/email/layout'
import { signUnsubscribe, unsubscribePageUrl, unsubscribePostUrl } from '@/lib/email/unsubscribe'
import type { Email } from '@/lib/email/templates'

export async function sendOwnerEmail(
  tenantId: string,
  compose: (o: { ownerName: string; businessName: string; unsubscribeUrl: string }) => Email,
): Promise<'sent' | 'no_email' | 'opted_out'> {
  const { data: tenant, error } = await supabaseAdmin
    .from('tenants').select('name, settings').eq('id', tenantId).single()
  if (error) throw error
  const settings = (tenant.settings ?? {}) as Record<string, string | undefined>
  if (!settings.owner_email) return 'no_email'
  if (settings.email_opt_out_at) return 'opted_out'

  const token = signUnsubscribe({ kind: 'owner', tenantId })
  const email = compose({
    ownerName: settings.owner_name ?? 'there',
    businessName: tenant.name ?? 'your business',
    unsubscribeUrl: unsubscribePageUrl(token),
  })
  await sendEmail({ to: settings.owner_email, ...email, replyTo: SUPPORT_EMAIL, unsubscribePostUrl: unsubscribePostUrl(token) })
  return 'sent'
}
