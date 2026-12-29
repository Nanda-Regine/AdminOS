/**
 * HubLive — one Durable Object per business, holding the open chat WebSockets of
 * its signed-in people (Dec 29 2026). In-house live delivery on our own Cloudflare
 * account: when a message is posted, the server tells this object which people to
 * ping, and it sends each of their open sockets {"t":"changed","c":"<channel>"}.
 * The ping carries NO message content: the browser then fetches the chat through
 * the normal authenticated API, so every privacy rule in lib/hub/rules still
 * decides what anyone sees. Uses the hibernation API, so idle sockets cost nothing.
 *
 * Bundled by wrangler from worker.ts (not by Next). No Next imports here.
 */
interface DOState {
  acceptWebSocket(ws: WebSocket, tags?: string[]): void
  getWebSockets(tag?: string): WebSocket[]
  setWebSocketAutoResponse(pair: unknown): void
}

const MAX_SOCKETS_PER_USER = 8

export class HubLive {
  private state: DOState
  constructor(state: DOState) {
    this.state = state
    // Answer the browser's keep-alive without waking the object.
    const Pair = (globalThis as unknown as { WebSocketRequestResponsePair?: new (a: string, b: string) => unknown }).WebSocketRequestResponsePair
    if (Pair) this.state.setWebSocketAutoResponse(new Pair('ping', 'pong'))
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/connect') {
      const userId = request.headers.get('x-hub-user') ?? ''
      if (!/^[0-9a-f-]{36}$/i.test(userId) || request.headers.get('Upgrade') !== 'websocket') return new Response('Bad request', { status: 400 })
      // Too many tabs for one person: close the oldest.
      const open = this.state.getWebSockets(userId)
      for (const old of open.slice(0, Math.max(0, open.length - MAX_SOCKETS_PER_USER + 1))) { try { old.close(4000, 'Too many tabs') } catch { /* gone */ } }
      const Pair = (globalThis as unknown as { WebSocketPair: new () => Record<0 | 1, WebSocket> }).WebSocketPair
      const pair = new Pair()
      this.state.acceptWebSocket(pair[1], [userId])
      return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit & { webSocket: WebSocket })
    }
    if (url.pathname === '/notify' && request.method === 'POST') {
      const body = await request.json().catch(() => null) as { userIds?: unknown; channelId?: unknown } | null
      const ids = Array.isArray(body?.userIds) ? (body!.userIds as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 500) : []
      const channelId = typeof body?.channelId === 'string' ? body.channelId : ''
      const msg = JSON.stringify({ t: 'changed', c: channelId })
      let sent = 0
      for (const id of ids) for (const ws of this.state.getWebSockets(id)) { try { ws.send(msg); sent++ } catch { /* closed */ } }
      return Response.json({ sent })
    }
    return new Response('Not found', { status: 404 })
  }

  async webSocketMessage(): Promise<void> { /* clients only listen */ }
  async webSocketClose(ws: WebSocket, code: number): Promise<void> { try { ws.close(code, 'closed') } catch { /* already closed */ } }
  async webSocketError(ws: WebSocket): Promise<void> { try { ws.close(1011, 'error') } catch { /* already closed */ } }
}
