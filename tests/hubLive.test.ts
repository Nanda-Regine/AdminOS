import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HubLive } from '../lib/hub/liveObject.ts'

function fakeState() {
  const sockets: { tags: string[]; sent: string[]; send(m: string): void; close(): void }[] = []
  return {
    sockets,
    acceptWebSocket() {},
    getWebSockets(tag?: string) { return sockets.filter((s) => !tag || s.tags.includes(tag)) as unknown as WebSocket[] },
    setWebSocketAutoResponse() {},
    add(user: string) { const s = { tags: [user], sent: [] as string[], send(m: string) { this.sent.push(m) }, close() {} }; sockets.push(s); return s },
  }
}

const A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

test('a ping reaches only the named people, and carries no message text', async () => {
  const st = fakeState()
  const a1 = st.add(A), a2 = st.add(A), b = st.add(B)
  const obj = new HubLive(st as never)
  const res = await obj.fetch(new Request('https://hub-live/notify', { method: 'POST', body: JSON.stringify({ userIds: [A], channelId: 'chan-1' }) }))
  assert.deepEqual(await res.json(), { sent: 2 })
  assert.deepEqual(a1.sent, ['{"t":"changed","c":"chan-1"}'])
  assert.equal(a2.sent.length, 1)
  assert.equal(b.sent.length, 0)
})

test('connect needs a WebSocket upgrade and a user id', async () => {
  const obj = new HubLive(fakeState() as never)
  const res = await obj.fetch(new Request('https://hub-live/connect', { headers: { 'x-hub-user': A } }))
  assert.equal(res.status, 400)
  assert.equal((await obj.fetch(new Request('https://hub-live/other'))).status, 404)
})
