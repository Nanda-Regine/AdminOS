import { NextResponse, after } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { checkRateLimit } from '@/lib/security/rateLimit'
import { getClientIp } from '@/lib/security/audit'
import { emailConfigured, sendEmail } from '@/lib/email/send'
import { passwordResetEmail } from '@/lib/email/templates'
import { SITE_URL, SUPPORT_EMAIL } from '@/lib/email/layout'
import { GENERATED_LOGIN_DOMAIN } from '@/lib/people/invites'

// POST /api/auth/password-reset { email } — @public: someone who cannot sign in.
// The answer is the same whether or not the account exists, and the lookup and
// send happen after the response, so timing gives nothing away either.
// The email goes through Resend with our own template, so it does not depend on
// Supabase's mailer settings.

const schema = z.object({ email: z.string().trim().toLowerCase().email().max(200) })

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 })
  const { email } = parsed.data

  const byIp = await checkRateLimit('onboarding', `reset-ip:${getClientIp(request)}`)
  const byEmail = await checkRateLimit('onboarding', `reset-email:${email}`)
  if (!byIp.success || !byEmail.success) {
    return NextResponse.json({ error: 'Too many requests. Please try again in an hour.' }, { status: 429 })
  }
  if (!emailConfigured()) {
    return NextResponse.json({ error: `We cannot send email right now. Write to ${SUPPORT_EMAIL} for help.` }, { status: 503 })
  }

  // Staff logins without a real mailbox are reset by a new code from the employer.
  if (!email.endsWith(`@${GENERATED_LOGIN_DOMAIN}`)) {
    after(async () => {
      const { data, error } = await supabaseAdmin.auth.admin.generateLink({ type: 'recovery', email })
      if (error || !data.properties?.hashed_token) return // no such account
      const url = `${SITE_URL}/reset-password?token_hash=${encodeURIComponent(data.properties.hashed_token)}`
      await sendEmail({ to: email, ...passwordResetEmail(url), replyTo: SUPPORT_EMAIL })
        .catch((e) => console.error('[password-reset] send failed', e))
    })
  }

  return NextResponse.json({ ok: true })
}
