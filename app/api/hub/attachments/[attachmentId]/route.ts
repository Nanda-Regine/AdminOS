import { NextResponse } from 'next/server'
import { withRoute } from '@/lib/api/withRoute'
import { attachmentUrl } from '@/lib/hub/server'

// GET — open a chat file. Redirects to a 5-minute signed link (web), or returns
// { url } with ?json=1 (the app opens it itself).
export const GET = withRoute({ action: 'hub.use' }, async ({ request, ctx, params }) => {
  const url = await attachmentUrl(ctx, params.attachmentId)
  if (new URL(request.url).searchParams.get('json') === '1') return { url }
  const res = NextResponse.redirect(url, 302)
  // Lets a photo already on screen be reused without fetching it again.
  res.headers.set('Cache-Control', 'private, max-age=240')
  return res
})
