import { z } from 'zod'
import { withRoute, badRequest } from '@/lib/api/withRoute'
import { addAttachment } from '@/lib/hub/server'
import { MAX_ATTACHMENT_BYTES } from '@/lib/hub/files'

const uploadSchema = z.object({
  file: z.instanceof(Blob, { message: 'No file received.' })
    .refine((f) => f.size > 0, 'The file is empty.')
    .refine((f) => f.size <= MAX_ATTACHMENT_BYTES, 'Files can be at most 8 MB.'),
  name: z.string().trim().min(1).max(255),
  duration: z.coerce.number().int().min(0).max(3600).optional(),
})

// POST — multipart upload (fields "file", "name", optional "duration" seconds
// for voice notes). Returns the attachment to include in the next message.
export const POST = withRoute({
  action: 'hub.use',
  rateLimit: 'chat',
  status: 201,
}, async ({ request, ctx, params }) => {
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    throw badRequest('Send the file as a multipart upload.')
  }
  const file = form.get('file')
  const parsed = uploadSchema.safeParse({
    file,
    name: form.get('name') ?? (file as File | null)?.name,
    duration: form.get('duration') ?? undefined,
  })
  if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'No file received.')
  return addAttachment(ctx, params.id, parsed.data.file, parsed.data.name, parsed.data.duration ?? null)
})
