/**
 * Message a business's customer, as the business (Dec 29 2026).
 *
 * WhatsApp was switched off on 5 Dec 2026 (lib/whatsapp/enabled), which left the
 * paid thank-you, follow-up sequences, cold-lead nudges and the Ring follow-up
 * sending nothing. This is the one way to reach a customer now: email from the
 * business's name (reply-to the business), with an unsubscribe link and the
 * opt-out list honoured for marketing. WhatsApp is used only if it is ever
 * switched back on and there is no email.
 */
import { supabaseAdmin } from '@/lib/supabase/admin'
import { sendEmail } from '@/lib/email/send'
import { businessEmail } from '@/lib/email/templates'
import { emailOptedOut } from '@/lib/email/optOut'
import { signUnsubscribe, unsubscribePageUrl, unsubscribePostUrl } from '@/lib/email/unsubscribe'
import { WHATSAPP_ENABLED } from '@/lib/whatsapp/enabled'
import { sendAsTenant } from '@/lib/whatsapp/tenantSender'

export type Sent = { sent: true; channel: 'email' | 'whatsapp' } | { sent: false; reason: 'no_address' | 'opted_out' | 'failed'; error?: string }

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

export async function messageCustomer(input: {
  tenantId: string
  email?: string | null
  phone?: string | null
  subject: string
  body: string
  /** Marketing (sequences, re-engagement): needs an unsubscribe link and honours opt-outs. */
  marketing?: boolean
}): Promise<Sent> {
  const email = (input.email ?? '').trim().toLowerCase()
  if (email && EMAIL_RE.test(email)) {
    if (input.marketing && await emailOptedOut(input.tenantId, email)) return { sent: false, reason: 'opted_out' }
    const { data: tenant } = await supabaseAdmin.from('tenants').select('name, settings').eq('id', input.tenantId).maybeSingle()
    const settings = (tenant?.settings ?? {}) as Record<string, string | undefined>
    const businessName = settings.trading_name || tenant?.name || 'Your supplier'
    const contactEmail = settings.contact_email || settings.owner_email
    const token = input.marketing ? signUnsubscribe({ kind: 'contact', tenantId: input.tenantId, email }) : null
    const mail = businessEmail({
      subject: input.subject,
      body: input.body,
      business: { name: businessName, contactEmail, address: settings.address },
      unsubscribeUrl: token ? unsubscribePageUrl(token) : undefined,
    })
    try {
      await sendEmail({ to: email, ...mail, fromName: businessName, replyTo: contactEmail, unsubscribePostUrl: token ? unsubscribePostUrl(token) : undefined })
      return { sent: true, channel: 'email' }
    } catch (e) {
      return { sent: false, reason: 'failed', error: (e as Error).message }
    }
  }
  if (WHATSAPP_ENABLED && input.phone) {
    try { await sendAsTenant(input.tenantId, input.phone, input.body); return { sent: true, channel: 'whatsapp' } }
    catch (e) { return { sent: false, reason: 'failed', error: (e as Error).message } }
  }
  return { sent: false, reason: 'no_address' }
}
