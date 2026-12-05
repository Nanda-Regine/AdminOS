import { NextResponse } from 'next/server'
import { z } from 'zod'
import { checkRateLimit } from '@/lib/security/rateLimit'
import { getClientIp, writeAuditLog } from '@/lib/security/audit'
import { verifyUnsubscribe } from '@/lib/email/unsubscribe'
import { recordEmailOptOut } from '@/lib/email/optOut'

// POST /api/unsubscribe?t=… — @public: the signed token in the link is the only
// credential. Used by the button on /unsubscribe and by mail apps' one-click
// unsubscribe (RFC 8058). POST only: link scanners fetch every URL in an email,
// so a GET must never change anything.

const query = z.object({ t: z.string().min(1).max(1000), from: z.literal('page').optional() })

export async function POST(request: Request) {
  const url = new URL(request.url)
  const parsed = query.safeParse(Object.fromEntries(url.searchParams))
  const target = parsed.success ? verifyUnsubscribe(parsed.data.t) : null
  if (!parsed.success || !target) {
    return NextResponse.json({ error: 'This unsubscribe link is not valid.' }, { status: 400 })
  }

  const { success } = await checkRateLimit('api', `unsubscribe:${getClientIp(request)}`)
  if (!success) return NextResponse.json({ error: 'Too many requests. Please try again in a minute.' }, { status: 429 })

  try {
    await recordEmailOptOut(target)
  } catch (e) {
    console.error('[unsubscribe] failed', target.tenantId, e)
    return NextResponse.json({ error: 'We could not save that just now. Please try again.' }, { status: 500 })
  }

  await writeAuditLog({
    tenantId: target.tenantId,
    actor: 'email-recipient',
    action: target.kind === 'owner' ? 'email.owner_unsubscribed' : 'email.contact_unsubscribed',
    resourceType: 'tenant',
    resourceId: target.tenantId,
    ipAddress: getClientIp(request),
  })

  if (parsed.data.from === 'page') return NextResponse.redirect(new URL('/unsubscribe?done=1', url), 303)
  return NextResponse.json({ ok: true })
}
