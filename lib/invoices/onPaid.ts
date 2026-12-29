import { supabaseAdmin } from '@/lib/supabase/admin'
import { messageCustomer } from '@/lib/messaging/customer'
import { notifyTenant } from '@/lib/notifications/notify'
import { getTenantAutonomy } from '@/lib/autonomy/config'
import { resolveTier } from '@/lib/autonomy/tiers'
import { fireBusinessEvent } from '@/lib/academy/knowledgeGraph'

export interface PaidInvoice {
  id: string
  tenant_id: string
  contact_name: string | null
  contact_phone: string | null
  amount: number
  amount_paid: number | null
  reference: string | null
}

/**
 * Side effects for "this invoice just became paid" — owner alert,
 * formalization bump, autonomy-gated customer thank-you (money/payment_receipt).
 * Shared by the invoice PATCH route and the Quick Sale (cash-sale) create
 * path so both get identical behavior instead of two hand-rolled copies.
 */
export async function handleInvoicePaid(invoice: PaidInvoice, userId: string): Promise<void> {
  fireBusinessEvent('invoice.paid', invoice.tenant_id, userId)

  // Celebrate the win — the owner gets pushed the moment money lands.
  await notifyTenant(invoice.tenant_id, {
    type: 'payment.received',
    title: 'Payment received 🎉',
    body: `${invoice.contact_name ?? 'A customer'} paid ${invoice.amount ? 'R' + Number(invoice.amount).toLocaleString('en-ZA') : 'their invoice'}.`,
    actionUrl: '/dashboard/money',
    dedupeKey: `paid-${invoice.id}`,
    whatsapp: true,
  })

  await supabaseAdmin
    .from('formalization_progress')
    .update({ first_invoice_sent: true })
    .eq('tenant_id', invoice.tenant_id)
    .eq('first_invoice_sent', false)

  // Autonomy: money/payment_receipt — thank the customer automatically, by email
  // (WhatsApp is off). Default tier is 'A' (send). 'B'/'C' hold — the owner alert
  // above already tells them the payment landed, so no extra draft is needed.
  const tier = resolveTier(await getTenantAutonomy(invoice.tenant_id), 'money', 'payment_receipt')
  if (tier === 'A') {
    const { data: row } = await supabaseAdmin.from('invoices')
      .select('contact_email, contacts(email)').eq('id', invoice.id).eq('tenant_id', invoice.tenant_id).maybeSingle()
    const linked = (row as { contacts?: { email?: string | null } | { email?: string | null }[] | null } | null)?.contacts
    const email = (row as { contact_email?: string | null } | null)?.contact_email
      ?? (Array.isArray(linked) ? linked[0]?.email : linked?.email) ?? null
    const amountStr = `R${Number(invoice.amount_paid ?? invoice.amount).toLocaleString('en-ZA', { minimumFractionDigits: 2 })}`
    const ref = invoice.reference ?? invoice.id.slice(0, 8)
    const sent = await messageCustomer({
      tenantId: invoice.tenant_id, email, phone: invoice.contact_phone,
      subject: `Payment received: invoice ${ref}`,
      body: `Hi ${invoice.contact_name ?? 'there'},\n\nThank you, we've received your payment of ${amountStr} for invoice ${ref}.\n\nMuch appreciated.`,
    })
    if (!sent.sent && sent.reason === 'failed') console.error('[invoices] payment thank-you failed (non-fatal)', sent.error)
  }
}
