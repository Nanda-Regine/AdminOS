import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { runDueJobs } from '@/lib/scheduler/run'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * @public — called only by the Worker's own cron trigger (worker.ts) with the
 * shared CRON_SECRET; middleware.ts lists this path. Anything else gets 401.
 */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET
  const given = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const ok = Boolean(secret) && given.length === secret!.length && timingSafeEqual(Buffer.from(given), Buffer.from(secret!))
  if (!ok) return new NextResponse('Unauthorized', { status: 401 })
  try {
    return NextResponse.json(await runDueJobs())
  } catch {
    return NextResponse.json({ error: 'scheduler tick failed' }, { status: 500 })
  }
}
