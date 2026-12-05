import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { checkRateLimit } from '@/lib/security/rateLimit'
import { getClientIp, writeAuditLog } from '@/lib/security/audit'
import { passwordProblem } from '@/lib/people/invites'

// POST /api/auth/password-reset/confirm { tokenHash, password } — @public: the
// one-time token from the email is the credential. It is spent here, on the
// button press, never when the link is opened: mail scanners open links.

const schema = z.object({ tokenHash: z.string().min(10).max(500), password: z.string().min(1).max(200) })

const fail = (status: number, error: string) => NextResponse.json({ error }, { status })

export async function POST(request: Request) {
  const { success } = await checkRateLimit('onboarding', `reset-confirm:${getClientIp(request)}`)
  if (!success) return fail(429, 'Too many attempts. Please try again in an hour.')

  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return fail(400, 'Open the link in your email again and enter a new password.')
  // Checked before the token is spent, so a weak password can simply be retyped.
  const problem = passwordProblem(parsed.data.password)
  if (problem) return fail(400, problem)

  const supabase = await createClient()
  const { data, error } = await supabase.auth.verifyOtp({ type: 'recovery', token_hash: parsed.data.tokenHash })
  if (error || !data.user) return fail(400, 'This link has expired or was already used. Ask for a new one.')

  const { error: updateError } = await supabase.auth.updateUser({ password: parsed.data.password })
  if (updateError) {
    await supabase.auth.signOut()
    return fail(400, /different from the old/i.test(updateError.message)
      ? 'That is your old password. Ask for a new link and choose a different one.'
      : 'We could not change the password. Ask for a new link and try again.')
  }
  // Anyone else holding a session on this account is signed out.
  await supabase.auth.signOut({ scope: 'others' })

  await writeAuditLog({
    tenantId: (data.user.app_metadata?.tenant_id as string | undefined) ?? '',
    actor: data.user.id,
    action: 'auth.password_reset',
    resourceType: 'user',
    resourceId: data.user.id,
    ipAddress: getClientIp(request),
  })

  return NextResponse.json({ ok: true })
}
