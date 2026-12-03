/**
 * Every email AdminOS writes, as subject + html + text. Pure: no database, no
 * sending — so the preview page, the tests and the live senders share them.
 */

import { renderEmail, SITE_URL, SUPPORT_EMAIL, type EmailContent } from './layout.ts'

export interface Email { subject: string; html: string; text: string }

type Common = Pick<EmailContent, 'unsubscribeUrl' | 'assetBase'>

const build = (subject: string, content: EmailContent): Email => ({ subject, ...renderEmail(content) })
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`

// ── Lifecycle mail to business owners (marketing: always unsubscribable) ────

export function setupGuideEmail(o: Common & { ownerName: string; businessName: string }): Email {
  return build(`${o.businessName} is on AdminOS — let's set it up`, {
    ...o,
    preheader: 'Three small steps and your business is ready.',
    heading: `Welcome, ${o.ownerName}!`,
    paragraphs: ['Hi, I am Nia. Your AdminOS workspace is ready. Start with these three:'],
    list: [
      'Add your business details, so invoices carry the right name and bank account.',
      'Create your first invoice.',
      'Add your team, so leave, payslips and tasks have a home.',
    ],
    cta: { label: 'Open my dashboard', url: `${SITE_URL}/dashboard` },
  })
}

export function morningBriefEmail(o: Common & { ownerName: string }): Email {
  return build('Your morning brief is on your dashboard', {
    ...o,
    preheader: 'See what needs you today.',
    heading: `Good morning, ${o.ownerName}`,
    paragraphs: ['Your dashboard opens with a short brief of your business: what is owed, what is due and what needs you. The more you capture in AdminOS, the more useful it gets.'],
    cta: { label: 'See my brief', url: `${SITE_URL}/dashboard` },
  })
}

export function weekCheckInEmail(o: Common & { ownerName: string; businessName: string }): Email {
  return build(`How is AdminOS working for ${o.businessName}?`, {
    ...o,
    preheader: 'One week in. What should be better?',
    heading: 'One week in — how are we doing?',
    paragraphs: [`Hi ${o.ownerName}, tell us what is working and what gets in your way. Just reply to this email; a person reads it.`],
    cta: { label: 'Write to us', url: `mailto:${SUPPORT_EMAIL}` },
  })
}

export function trialNudgeEmail(o: Common & {
  ownerName: string; businessName: string; daysRemaining: number
  conversations: number; invoices: number; documents: number
}): Email {
  const left = days(o.daysRemaining)
  const subject = o.daysRemaining <= 2
    ? `Last call: your AdminOS trial ends in ${left}`
    : o.daysRemaining <= 5
      ? `${left} left to keep AdminOS on for ${o.businessName}`
      : `${left} left on your AdminOS trial`
  return build(subject, {
    ...o,
    preheader: `What ${o.businessName} has in AdminOS so far.`,
    heading: `${left} left on your trial`,
    paragraphs: [`Hi ${o.ownerName}, here is what ${o.businessName} has in AdminOS so far:`],
    list: [
      `Customer conversations: ${o.conversations}`,
      `Invoices: ${o.invoices}`,
      `Documents: ${o.documents}`,
    ],
    cta: { label: 'Choose a plan', url: `${SITE_URL}/dashboard/settings/billing` },
  })
}

// ── A business writing to its own contact ───────────────────────────────────

/** Email Studio drafts start with a "Subject: …" line; it must not be sent twice. */
export function stripSubjectLine(body: string): string {
  return body.replace(/^\s*(\*\*)?subject:(\*\*)?[^\n]*\n+/i, '').trim()
}

export function businessEmail(o: {
  subject: string
  body: string
  business: NonNullable<EmailContent['business']>
  unsubscribeUrl?: string
}): Email {
  const paragraphs = stripSubjectLine(o.body).split(/\r?\n\s*\r?\n/).map((x) => x.trim()).filter(Boolean)
  return build(o.subject, {
    preheader: paragraphs[1] ?? paragraphs[0] ?? o.subject,
    paragraphs,
    business: o.business,
    unsubscribeUrl: o.unsubscribeUrl,
  })
}

/** Sent by AdminOS itself (app/api/auth/password-reset), not by Supabase. */
export function passwordResetEmail(url: string): Email {
  return build('Reset your AdminOS password', {
    preheader: 'Choose a new password.',
    heading: 'Reset your password',
    paragraphs: ['Tap the button to choose a new password. The link works once and expires soon.'],
    cta: { label: 'Choose a new password', url },
    note: IGNORE,
  })
}

// ── Account mail, sent by Supabase Auth ─────────────────────────────────────
// `{{ .ConfirmationURL }}` and friends are Supabase's own template variables.
// scripts/build-auth-emails.mjs writes these to supabase/templates/.

const IGNORE = 'If you did not ask for this, you can ignore this email. Nothing changes.'

function account(subject: string, heading: string, paragraph: string, label: string | null, note = IGNORE): Email {
  return build(subject, {
    preheader: heading,
    heading,
    paragraphs: label ? [paragraph] : [paragraph, '{{ .Token }}'],
    cta: label ? { label, url: '{{ .ConfirmationURL }}' } : undefined,
    note,
  })
}

/** Keys are the file names; Supabase's template names are noted beside each. */
export function authEmails(): Record<string, Email> {
  return {
    confirmation: account('Confirm your email for AdminOS', 'Confirm your email',
      'Tap the button to confirm this address and finish creating your AdminOS account.', 'Confirm my email'), // Confirm signup
    invite: account('You have been invited to AdminOS', 'You are invited',
      'Someone set up an AdminOS account for you. Tap the button to accept and get started.', 'Accept invite',
      'If you were not expecting this invitation, you can ignore this email.'), // Invite user
    recovery: account('Reset your AdminOS password', 'Reset your password',
      'Tap the button to choose a new password. The link works once and expires soon.', 'Choose a new password'), // Reset password
    magic_link: account('Your AdminOS sign-in link', 'Sign in to AdminOS',
      'Tap the button to sign in. The link works once and expires soon.', 'Sign me in'), // Magic link
    email_change: account('Confirm your new AdminOS email', 'Confirm your new email',
      'Tap the button to confirm the change from {{ .Email }} to {{ .NewEmail }}.', 'Confirm the change',
      `If you did not ask for this, write to ${SUPPORT_EMAIL}.`), // Change email address
    reauthentication: account('Your AdminOS security code', 'Your security code',
      'Enter this code in AdminOS to continue:', null), // Reauthentication
  }
}
