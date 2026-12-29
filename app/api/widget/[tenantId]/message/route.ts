import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { sanitizeForAI } from '@/lib/security/sanitize'
import { checkRateLimit } from '@/lib/security/rateLimit'
import { recordVisitorMessage, repliesAfter } from '@/lib/widget/service'

// POST /api/widget/[tenantId]/message — visitor sends a message
// GET  /api/widget/[tenantId]/message?session_id=X&after=Y — poll for replies (AI or a person, from Inbox)
//
// No authentication required — this is the public-facing widget endpoint, so it is
// rate-limited per tenant + visitor IP to prevent spam / abuse.

const MAX_MESSAGE_LENGTH = 500

export async function POST(request: Request, { params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params

  // Rate limit before any DB work — public endpoint, keyed by tenant + caller IP.
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const { success } = await checkRateLimit('api', `widget:${tenantId}:${ip}`)
  if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  // Validate tenant
  const { data: tenant } = await supabaseAdmin
    .from('tenants')
    .select('id')
    .eq('id', tenantId)
    .single()

  if (!tenant) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  let body: { session_id: string; message: string; visitor_name?: string; last_message_id?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  if (!body.session_id || typeof body.session_id !== 'string') {
    return NextResponse.json({ error: 'session_id required' }, { status: 400 })
  }

  if (!body.message || typeof body.message !== 'string') {
    return NextResponse.json({ error: 'message required' }, { status: 400 })
  }

  // Sanitize message content before storing
  const safeMessage   = sanitizeForAI(body.message).slice(0, MAX_MESSAGE_LENGTH)
  const safeName      = body.visitor_name
    ? sanitizeForAI(body.visitor_name).slice(0, 80)
    : 'Website Visitor'

  // Into the Inbox as a website conversation; the AI first reply and the owner's
  // notification run from the event queue (lib/widget/service).
  try {
    const { messageId } = await recordVisitorMessage({ tenantId, sessionId: body.session_id.slice(0, 80), visitorName: safeName, text: safeMessage })
    return NextResponse.json({ ok: true, message_id: messageId })
  } catch (e) {
    console.error('[widget] store failed', (e as Error).message)
    return NextResponse.json({ error: 'Failed to store message' }, { status: 500 })
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await params

  const url       = new URL(request.url)
  const sessionId = url.searchParams.get('session_id')
  const after     = url.searchParams.get('after')

  if (!sessionId) return NextResponse.json({ error: 'session_id required' }, { status: 400 })
  if (!/^[0-9a-f-]{36}$/i.test(tenantId)) return NextResponse.json({ replies: [] })

  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const { success } = await checkRateLimit('api', `widget-poll:${tenantId}:${ip}`)
  if (!success) return NextResponse.json({ replies: [] }, { status: 429 })

  // Replies from the AI or a person in the Inbox, after the visitor's last seen message.
  const replies = await repliesAfter(tenantId, sessionId.slice(0, 80), after).catch(() => [])
  return NextResponse.json({ replies })
}
