/**
 * Our own file storage: Cloudflare R2 (bucket `adminos-files`, binding FILES).
 * Replaces Cloudinary. Keys always start with the tenant id, so one business's
 * key can never be another's, and every read goes through a route that checks
 * the database row first. Objects are never deleted when a record is soft
 * deleted (Rule #3).
 */
import { getCloudflareContext } from '@opennextjs/cloudflare'

export interface R2ObjectLike {
  body: ReadableStream
  size: number
  httpEtag: string
}
export interface R2BucketLike {
  put(key: string, value: ReadableStream | ArrayBuffer | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>
  get(key: string, options?: { range?: { offset: number; length: number } }): Promise<R2ObjectLike | null>
  delete(key: string): Promise<void>
}

export async function filesBucket(): Promise<R2BucketLike | null> {
  const { env } = await getCloudflareContext({ async: true })
  return ((env as unknown as Record<string, unknown>).FILES as R2BucketLike | undefined) ?? null
}

export function creativeKey(tenantId: string, ext: string): string {
  return `${tenantId}/creative/${crypto.randomUUID()}.${ext}`
}

/** A key is only ever served for the tenant whose id it starts with. */
export const keyBelongsTo = (key: string, tenantId: string) => key.startsWith(`${tenantId}/`)

/** Workers' FixedLengthStream: lets R2 take a stream of known length without buffering it. */
export function fixedLengthStream(length: number): { readable: ReadableStream; writable: WritableStream } {
  const Ctor = (globalThis as unknown as {
    FixedLengthStream?: new (n: number) => { readable: ReadableStream; writable: WritableStream }
  }).FixedLengthStream
  if (!Ctor) throw new Error('FixedLengthStream is only available on Cloudflare Workers')
  return new Ctor(length)
}
