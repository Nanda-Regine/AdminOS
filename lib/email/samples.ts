/**
 * Every email filled with made-up details, for the preview page and the tests.
 */

import {
  authEmails, businessEmail, morningBriefEmail, setupGuideEmail, trialNudgeEmail, weekCheckInEmail, type Email,
} from './templates.ts'
import { SITE_URL } from './layout.ts'

export function sampleEmails(assetBase?: string): { group: string; name: string; email: Email }[] {
  const owner = { ownerName: 'Thandi', businessName: 'Thandi’s Bakery', unsubscribeUrl: `${SITE_URL}/unsubscribe?t=sample`, assetBase }
  const business = { name: 'Thandi’s Bakery', contactEmail: 'hello@example.co.za', address: '12 Oxford Street, East London' }
  const fill = (e: Email): Email =>
    ({ ...e, html: assetBase === undefined ? e.html : e.html.replaceAll(`${SITE_URL}/icons/`, `${assetBase}/icons/`) })

  return [
    { group: 'Your business writing to a customer', name: 'Invoice follow-up', email: businessEmail({
      subject: 'Invoice INV-0042 is due on Friday',
      body: 'Subject: Invoice INV-0042 is due on Friday\n\nHi Sipho,\n\nA friendly reminder that invoice INV-0042 for R100a0250.00 is due on Friday.\n\nKind regards,\nThandi',
      business,
    }) },
    { group: 'Your business writing to a customer', name: 'Proposal (marketing)', email: businessEmail({
      subject: 'Catering for your year-end function',
      body: 'Hi Sipho,\n\nWe would love to cater your year-end function. Reply and we will send a menu.\n\nThandi',
      business,
      unsubscribeUrl: `${SITE_URL}/unsubscribe?t=sample`,
    }) },
    { group: 'AdminOS to a business owner', name: 'Day 1: setup guide', email: setupGuideEmail(owner) },
    { group: 'AdminOS to a business owner', name: 'Day 3: morning brief', email: morningBriefEmail(owner) },
    { group: 'AdminOS to a business owner', name: 'Day 7: check-in', email: weekCheckInEmail(owner) },
    { group: 'AdminOS to a business owner', name: 'Trial ending', email: trialNudgeEmail({ ...owner, daysRemaining: 3, conversations: 14, invoices: 9, documents: 4 }) },
    ...Object.entries(authEmails()).map(([name, email]) => ({ group: 'Account emails', name, email })),
  ].map((s) => ({ ...s, email: fill(s.email) }))
}
