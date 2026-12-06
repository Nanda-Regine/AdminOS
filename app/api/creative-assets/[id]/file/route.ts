import { NextResponse } from 'next/server'
import { requireContext, AuthError } from '@/lib/auth/context'
import { PermissionError } from '@/lib/auth/permissions'
import { filesBucket, keyBelongsTo } from '@/lib/storage/files'
import { parseRange } from '@/lib/storage/media'

export const runtime = 'nodejs'

// GET /api/creative-assets/:id/file — streams the hosted file. The database row
// is checked first (tenant, not deleted), the key must start with the caller's
// tenant id, and ranges are honoured so audio and video can seek.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireContext()
    ctx.require('manage_documents')
    const { id } = await params

    const { data: row } = await ctx.db
      .from('creative_assets')
      .select('r2_key, content_type, file_size_bytes')
      .eq('id', id)
      .eq('tenant_id', ctx.tenantId)
      .is('deleted_at', null)
      .maybeSingle()
    if (!row?.r2_key || !keyBelongsTo(row.r2_key, ctx.tenantId)) return new NextResponse('Not found', { status: 404 })

    const bucket = await filesBucket()
    if (!bucket) return new NextResponse('File storage is not available', { status: 503 })

    const size = Number(row.file_size_bytes ?? 0)
    const range = size > 0 ? parseRange(request.headers.get('range'), size) : null
    if (range === 'invalid') return new NextResponse(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })

    const object = await bucket.get(row.r2_key, range ? { range: { offset: range.start, length: range.end - range.start + 1 } } : undefined)
    if (!object) return new NextResponse('Not found', { status: 404 })

    const headers = new Headers({
      'Content-Type': row.content_type ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      ETag: object.httpEtag,
    })
    if (range) {
      headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
      headers.set('Content-Length', String(range.end - range.start + 1))
      return new NextResponse(object.body, { status: 206, headers })
    }
    headers.set('Content-Length', String(object.size))
    return new NextResponse(object.body, { status: 200, headers })
  } catch (e) {
    if (e instanceof AuthError) return new NextResponse('Unauthorized', { status: 401 })
    if (e instanceof PermissionError) return new NextResponse('Forbidden', { status: 403 })
    throw e
  }
}
