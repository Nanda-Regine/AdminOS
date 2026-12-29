import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { checkRateLimit } from '@/lib/security/rateLimit'
import { isOpen, outstanding } from '@/lib/invoices/status'
import { cleanPaymentNote } from '@/lib/invoices/paymentReport'
import { notifyTenant } from '@/lib/notifications/notify'

// POST /api/portal/[token]/paid  { invoiceId, note? }
// Public: the portal token is the credential (64 hex, unexpired, one contact). The
// customer tells the business they paid by EFT. Pauses automatic reminders for a few
// days and tells the owner; it never marks the invoice paid (only the bank statement
// match does, see lib/invoices/paymentReport).
const bodySchema = z.object({ invoiceId: z.string().uuid(), note: z.string().max(500).optional() })

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (!/^[a-f0-9]{64}$/.test(token)) return NextResponse.json({ error: 'Link not valid' }, { status: 404 })

  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const { success } = await checkRateLimit('api', `portal-paid:${ip}`)
  if (!success) return NextResponse.json({ error: 'Too many requests, try again shortly' }, { status: 429 })

  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Which invoice?' }, { status: 400 })
  const body = parsed.data
  const invoiceId = body.invoiceId

  const { data: session } = await supabaseAdmin
    .from('portal_sessions').select('tenant_id, contact_id')
    .eq('token', token).gt('expires_at', new Date().toISOString()).maybeSingle()
  if (!session) return NextResponse.json({ error: 'This link has expired. Ask the business for a new one.' }, { status: 404 })
  const { tenant_id: tenantId, contact_id: contactId } = session as { tenant_id: string; contact_id: string }

  const { data: inv } = await supabaseAdmin
    .from('invoices').select('id, invoice_number, amount, amount_paid, status, contact_name, payment_reported_at')
    .eq('id', invoiceId).eq('tenant_id', tenantId).eq('contact_id', contactId).is('deleted_at', null).maybeSingle()
  if (!inv) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })
  if (!isOpen(inv.status)) return NextResponse.json({ ok: true, alreadySettled: true })

  const now = new Date().toISOString()
  const note = cleanPaymentNote(body.note)
  const { error } = await supabaseAdmin.from('invoices')
    .update({ payment_reported_at: now, payment_reported_note: note })
    .eq('id', invoiceId).eq('tenant_id', tenantId)
  if (error) return NextResponse.json({ error: 'Could not save, please try again' }, { status: 500 })

  const owed = outstanding(inv as { amount: number; amount_paid: number })
  await notifyTenant(tenantId, {
    type: 'invoice.payment_reported',
    title: `${inv.contact_name ?? 'A customer'} says they paid ${inv.invoice_number ?? 'an invoice'}`,
    body: `R${owed.toLocaleString('en-ZA', { minimumFractionDigits: 2 })} by bank transfer${note ? `: "${note}"` : ''}. Import your bank statement to confirm it; reminders are paused for 5 days.`,
    actionUrl: '/dashboard/bank',
    dedupeKey: `paid-report:${invoiceId}`,
    dedupeHours: 24,
  }).catch((e: Error) => console.error('[portal/paid] notify', e.message))

  return NextResponse.json({ ok: true })
}
