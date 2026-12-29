import { supabaseAdmin } from '@/lib/supabase/admin'
import { filesBucket } from '@/lib/storage/files'
import { HUB_BUCKET } from '@/lib/hub/files'

/**
 * Copies chat files saved before Dec 29 2026 from Supabase Storage to our R2
 * bucket, a few per run, and points each row at the copy. The Supabase object
 * is left in place (no hard deletes; remove the bucket by hand once it is empty
 * of rows that still say 'supabase'). Safe to run twice: the row only flips when
 * it still says 'supabase'.
 */
export async function copyHubAttachmentsToR2(limit = 25): Promise<{ copied: number; failed: number; left: number }> {
  if (!process.env.FILE_LINK_SECRET) return { copied: 0, failed: 0, left: -1 } // R2 links need the secret
  const bucket = await filesBucket().catch(() => null)
  if (!bucket) return { copied: 0, failed: 0, left: -1 }

  const { data: rows, error } = await supabaseAdmin.from('hub_attachments')
    .select('id, tenant_id, channel_id, path, mime').eq('storage', 'supabase').order('created_at').limit(limit)
  if (error) throw new Error(`hub_attachments read: ${error.message}`)

  let copied = 0, failed = 0
  for (const r of rows ?? []) {
    try {
      const { data: blob, error: dlErr } = await supabaseAdmin.storage.from(HUB_BUCKET).download(r.path as string)
      if (dlErr || !blob) throw new Error(dlErr?.message ?? 'missing object')
      const ext = String(r.path).split('.').pop() || 'bin'
      const key = `${r.tenant_id}/hub/${r.channel_id}/${r.id}.${ext}`
      await bucket.put(key, await blob.arrayBuffer(), { httpMetadata: { contentType: r.mime as string } })
      const { error: upErr } = await supabaseAdmin.from('hub_attachments')
        .update({ storage: 'r2', path: key }).eq('id', r.id).eq('storage', 'supabase')
      if (upErr) throw new Error(upErr.message)
      copied++
    } catch (e) {
      failed++
      console.error('[hub-r2-copy]', r.id, (e as Error).message)
    }
  }
  const { count } = await supabaseAdmin.from('hub_attachments').select('id', { count: 'exact', head: true }).eq('storage', 'supabase')
  return { copied, failed, left: count ?? 0 }
}
