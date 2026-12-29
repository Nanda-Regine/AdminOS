/**
 * "I've paid" from the client portal (Dec 29 2026). Pure, no imports: tests load it.
 *
 * AdminOS gets paid by bank transfer with the invoice number as the reference; the
 * bank-statement import then matches the money to the invoice (lib/bank/reconcile).
 * Between the customer paying and the owner importing the statement, reminders must
 * not chase someone who has paid, so a report pauses automatic reminders for a few
 * days. It never marks the invoice paid: only money seen on the statement does.
 */
export const PAYMENT_REPORT_HOLD_DAYS = 5
const DAY = 86_400_000

/** Automatic reminders wait while a customer's "I've paid" is recent. */
export function paymentReportHolds(reportedAt: string | null | undefined, now: number): boolean {
  if (!reportedAt) return false
  const t = new Date(reportedAt).getTime()
  if (!Number.isFinite(t) || t > now + DAY) return false
  return now - t < PAYMENT_REPORT_HOLD_DAYS * DAY
}

/** The customer's optional note: one line, short, no markup. */
export function cleanPaymentNote(note: unknown): string | null {
  if (typeof note !== 'string') return null
  const s = note.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200)
  return s || null
}
