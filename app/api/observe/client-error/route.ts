import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireContext, AuthError } from '@/lib/auth/context'
import { checkRateLimit } from '@/lib/security/rateLimit'
import { captureError } from '@/lib/observe/server'

export const runtime = 'nodejs'

const schema = z.object({
  message: z.string().min(1).max(500),
  stack: z.string().max(2000).optional(),
  path: z.string().max(200),
})

// POST /api/observe/client-error — a signed-in browser reporting a crash.
export async function POST(request: Request) {
  try {
    const ctx = await requireContext()
    const { success } = await checkRateLimit('api', `err:${ctx.userId}`)
    if (!success) return new NextResponse(null, { status: 204 })
    const parsed = schema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return new NextResponse(null, { status: 204 })
    const err = new Error(parsed.data.message)
    err.stack = parsed.data.stack
    await captureError(err, { source: 'web', route: parsed.data.path, tenantId: ctx.tenantId })
    return new NextResponse(null, { status: 204 })
  } catch (e) {
    if (e instanceof AuthError) return new NextResponse(null, { status: 204 })
    return new NextResponse(null, { status: 204 })
  }
}
