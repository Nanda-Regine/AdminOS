/**
 * Server side of live chat delivery (see lib/hub/liveObject). Best effort: if the
 * Durable Object binding or the signing secret is missing, browsers keep polling.
 */
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { LINK_TTL_SECONDS, signLink } from '@/lib/storage/signedLink'

interface DONamespaceLike {
  idFromName(name: string): unknown
  get(id: unknown): { fetch(url: string, init?: RequestInit): Promise<Response> }
}

async function liveNamespace(): Promise<DONamespaceLike | null> {
  try {
    const { env } = await getCloudflareContext({ async: true })
    return ((env as unknown as Record<string, unknown>).HUB_LIVE as DONamespaceLike | undefined) ?? null
  } catch { return null }
}

/** Ping these people's open chat screens that `channelId` changed. Never throws. */
export async function liveNotify(tenantId: string, userIds: string[], channelId: string): Promise<void> {
  if (!userIds.length) return
  const ns = await liveNamespace()
  if (!ns) return
  try {
    await ns.get(ns.idFromName(tenantId)).fetch('https://hub-live/notify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userIds: Array.from(new Set(userIds)), channelId }),
    })
  } catch (e) {
    console.error('[hub-live] notify failed', (e as Error).message)
  }
}

/** A 5-minute ticket to open the live socket, or null when live delivery is off. */
export async function liveTicket(tenantId: string, userId: string, host: string): Promise<string | null> {
  const secret = process.env.FILE_LINK_SECRET ?? ''
  if (secret.length < 32 || !(await liveNamespace())) return null
  const exp = Math.floor(Date.now() / 1000) + LINK_TTL_SECONDS
  const sig = await signLink(secret, { scope: 'hub-live', id: userId, tenantId, exp, download: false })
  return `wss://${host}/hub-live?u=${userId}&t=${tenantId}&exp=${exp}&sig=${sig}`
}
