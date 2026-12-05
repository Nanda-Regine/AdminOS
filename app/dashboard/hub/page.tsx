export const dynamic = 'force-dynamic'

import { redirect, notFound } from 'next/navigation'
import { getContext } from '@/lib/auth/context'
import { can } from '@/lib/auth/roleMatrix'
import { isHubRole } from '@/lib/hub/rules'
import { TopBar } from '@/components/dashboard/TopBar'
import { HubClient } from './HubClient'

export const metadata = {
  title: 'Chat — AdminOS',
  description: 'Direct messages, team chats and announcements for your business.',
}

/**
 * Staff chat. Every member of the business may open it; which chats they can
 * read is decided per chat in lib/hub/server.ts. Loading, error and empty
 * states live in HubClient.
 */
export default async function HubPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const ctx = await getContext()
  if (!ctx) redirect('/login')
  if (!can(ctx, 'hub.use') || (!isHubRole(ctx.role) && !ctx.isSuperAdmin)) notFound()
  const { c } = await searchParams

  return (
    <>
      <TopBar title="Chat" subtitle="Your team, in one place" />
      <HubClient initialChannelId={c && /^[0-9a-f-]{36}$/i.test(c) ? c : null} />
    </>
  )
}
