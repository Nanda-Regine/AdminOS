import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireContext } from '@/lib/auth/context'
import { checkRateLimit } from '@/lib/security/rateLimit'
import { trackEvent } from '@/lib/observe/server'

export const runtime = 'nodejs'

const schema = z.object({
  name: z.enum(['pageview']),
  path: z.string().max(200),
})

// POST /api/observe/event — our own page-view counter (consent-gated in the browser).
export async function POST(request: Request) {
  try {
    const ctx = await requireContext()
    const { success } = await checkRateLimit('api', `ev:${ctx.userId}`)
    if (!success) return new NextResponse(null, { status: 204 })
    const parsed = schema.safeParse(await request.json().catch(() => null))
    if (parsed.success) await trackEvent(parsed.data.name, { tenantId: ctx.tenantId, userId: ctx.userId, path: parsed.data.path })
  } catch { /* signed-out or failing: nothing to record */ }
  return new NextResponse(null, { status: 204 })
}
