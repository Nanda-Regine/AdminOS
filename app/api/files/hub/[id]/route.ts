import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { filesBucket, keyBelongsTo } from '@/lib/storage/files'
import { verifyLink } from '@/lib/storage/signedLink'

// GET /api/files/hub/[id]?t=<tenant>&exp=<unix>&d=<0|1>&sig=<hmac>
// Public by design: the signed link (issued by attachmentUrl after the chat's access
// checks, valid 5 minutes) is the credential. Re-reads the row so a deleted file or
// message stops being served at once.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const q = new URL(request.url).searchParams
  const tenantId = q.get('t') ?? ''
  const exp = Number(q.get('exp'))
  const download = q.get('d') === '1'
  const ok = /^[0-9a-f-]{36}$/i.test(id) && /^[0-9a-f-]{36}$/i.test(tenantId) &&
    await verifyLink(process.env.FILE_LINK_SECRET ?? '', { scope: 'hub', id, tenantId, exp, download }, q.get('sig') ?? '', Math.floor(Date.now() / 1000))
  if (!ok) return new NextResponse('Link expired', { status: 403 })

  const { data: a } = await supabaseAdmin.from('hub_attachments')
    .select('path, name, mime, storage, message_id, deleted_at')
    .eq('id', id).eq('tenant_id', tenantId).maybeSingle()
  if (!a || a.deleted_at || a.storage !== 'r2' || !keyBelongsTo(a.path as string, tenantId)) return new NextResponse('Not found', { status: 404 })
  if (a.message_id) {
    const { data: m } = await supabaseAdmin.from('hub_messages').select('deleted_at').eq('id', a.message_id).eq('tenant_id', tenantId).maybeSingle()
    if (!m || m.deleted_at) return new NextResponse('Not found', { status: 404 })
  }

  const bucket = await filesBucket()
  const obj = bucket ? await bucket.get(a.path as string) : null
  if (!obj) return new NextResponse('Not found', { status: 404 })
  const safeName = String(a.name ?? 'file').replace(/["\r\n\\]/g, '')
  return new NextResponse(obj.body, {
    headers: {
      'Content-Type': String(a.mime ?? 'application/octet-stream'),
      'Content-Length': String(obj.size),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${safeName}"`,
      'Cache-Control': 'private, max-age=240',
      'X-Content-Type-Options': 'nosniff',
      ETag: obj.httpEtag,
    },
  })
}
