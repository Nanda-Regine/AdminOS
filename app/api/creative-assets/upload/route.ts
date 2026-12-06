import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireContext, AuthError } from '@/lib/auth/context'
import { PermissionError } from '@/lib/auth/permissions'
import { checkRateLimit } from '@/lib/security/rateLimit'
import { dbError } from '@/lib/api/guard'
import { filesBucket, creativeKey, fixedLengthStream } from '@/lib/storage/files'
import { sniffMedia, MAX_MEDIA_BYTES } from '@/lib/storage/media'

export const runtime = 'nodejs'

const meta = z.object({
  title: z.string().trim().min(1).max(200),
  category: z.enum(['audio', 'voice_over', 'soundtrack', 'video_long', 'video_short', 'finished_work']),
  contact_id: z.string().uuid().optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  name: z.string().max(300).default('file'),
})

// PUT /api/creative-assets/upload?title=…&category=…  (body = the raw file)
// The file streams straight into R2 (a Worker has ~128 MB of memory, so a
// 100 MB video must never be buffered), and the database row is written in the
// same request, so there is no half-finished upload to clean up by hand.
export async function PUT(request: Request) {
  try {
    const ctx = await requireContext()
    ctx.require('manage_documents')

    const { success } = await checkRateLimit('api', ctx.tenantId)
    if (!success) return new NextResponse('Too Many Requests', { status: 429 })

    const bucket = await filesBucket()
    if (!bucket) return NextResponse.json({ error: 'File storage is not set up for this environment' }, { status: 503 })

    const q = new URL(request.url).searchParams
    const parsed = meta.safeParse({
      title: q.get('title'), category: q.get('category'), contact_id: q.get('contact_id') || null,
      notes: q.get('notes') || null, name: q.get('name') ?? 'file',
    })
    if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

    const length = Number(request.headers.get('content-length'))
    if (!Number.isFinite(length) || length <= 0) return NextResponse.json({ error: 'Send the file with a known size.' }, { status: 411 })
    if (length > MAX_MEDIA_BYTES) {
      return NextResponse.json({ error: `Files up to ${MAX_MEDIA_BYTES / 1024 / 1024} MB can be uploaded. Link larger files instead.` }, { status: 413 })
    }
    if (!request.body) return NextResponse.json({ error: 'No file received.' }, { status: 400 })

    // Read just enough of the start of the file to know what it really is.
    const reader = request.body.getReader()
    const head: Uint8Array[] = []
    let have = 0
    while (have < 32) {
      const { value, done } = await reader.read()
      if (done) break
      head.push(value)
      have += value.length
    }
    const first = new Uint8Array(have)
    let at = 0
    for (const c of head) { first.set(c, at); at += c.length }

    const type = sniffMedia(first, parsed.data.name)
    if (!type) {
      await reader.cancel().catch(() => {})
      return NextResponse.json({ error: 'That file type is not supported. Use audio, video, images or PDF.' }, { status: 415 })
    }

    const key = creativeKey(ctx.tenantId, type.ext)
    const rest = new ReadableStream<Uint8Array>({
      start(controller) { if (first.length) controller.enqueue(first) },
      async pull(controller) {
        const { value, done } = await reader.read()
        if (done) controller.close()
        else controller.enqueue(value)
      },
      cancel() { return reader.cancel() },
    })
    const fixed = fixedLengthStream(length)
    const piping = rest.pipeTo(fixed.writable)
    try {
      await bucket.put(key, fixed.readable, { httpMetadata: { contentType: type.mime } })
      await piping
    } catch {
      await bucket.delete(key).catch(() => {})
      return NextResponse.json({ error: 'The upload was interrupted. Please try again.' }, { status: 502 })
    }

    const { data, error } = await ctx.db
      .from('creative_assets')
      .insert({
        tenant_id: ctx.tenantId,
        contact_id: parsed.data.contact_id ?? null,
        title: parsed.data.title,
        category: parsed.data.category,
        notes: parsed.data.notes ?? null,
        storage_mode: 'hosted',
        r2_key: key,
        content_type: type.mime,
        file_size_bytes: length,
        created_by: ctx.userId,
      })
      .select()
      .single()
    if (error) {
      await bucket.delete(key).catch(() => {})
      return dbError(error)
    }
    return NextResponse.json({ asset: data }, { status: 201 })
  } catch (e) {
    if (e instanceof AuthError) return new NextResponse('Unauthorized', { status: 401 })
    if (e instanceof PermissionError) return new NextResponse('Forbidden', { status: 403 })
    throw e
  }
}
