import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createMatchmaker } from '../server/matchmaking.ts'
import { matchPath, recordSquad } from '../src/squads.ts'
import { newRun, recruit, swap } from '../src/game.ts'

const team = recruit(recruit(newRun(17), 0), 1)
const first = recordSquad(team)
const second = recordSquad(swap(team, 0, 1))
const a = 'a'.repeat(32)
const b = 'b'.repeat(32)

async function pool(t: { after: (fn: () => void) => void }) {
  const middleware = createMatchmaker()
  const server = createServer((req, res) => middleware(req, res, () => res.writeHead(404).end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = `http://127.0.0.1:${address.port}${matchPath}`
  const send = (data: unknown, type = 'application/json') => fetch(url, {
    method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(data),
  })
  async function match(player: string, data = first) {
    const res = await send({ player, ...data })
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    return res.json()
  }
  return { url, send, match }
}

test('match only other players on the same round and replace their old squad', async t => {
  const { match } = await pool(t)
  assert.equal(await match(a), null)
  assert.equal(await match(a, second), null)
  assert.equal(await match(b, { ...first, round: 2 }), null)
  assert.deepEqual(await match(b), second)
  assert.deepEqual(await match(a, second), first)
  assert.deepEqual(await match(a, { ...second, round: 2 }), { ...first, round: 2 })
  const restarted = await pool(t)
  assert.equal(await restarted.match(a), null)
})

test('identical squads from distinct players can match, even on concurrent submission', async t => {
  const { match } = await pool(t)
  const results = await Promise.all([match(a), match(b)])
  assert.deepEqual(results.filter(Boolean), [first])
  assert.deepEqual(await match(b), first)
})

test('invalid submissions do not enter the pool', async t => {
  const { url, send, match } = await pool(t)
  assert.equal((await fetch(url)).status, 405)
  assert.equal((await send(first, 'text/plain')).status, 415)
  assert.equal((await send('x'.repeat(4097))).status, 413)
  for (const value of [{}, first, { ...first, player: [] }, { ...first, player: 'x' },
    { ...first, player: a, extra: true }, { ...first, player: a, squad: [] },
    { ...first, player: a, squad: [{ ...first.squad[0], attack: 100 }] }]) {
    assert.equal((await send(value)).status, 400)
  }
  assert.equal(await match(b), null)
})
