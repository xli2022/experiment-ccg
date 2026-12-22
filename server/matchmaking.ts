import type { IncomingMessage, ServerResponse } from 'node:http'
import { matchPath, validSnapshot, type Snapshot } from '../src/squads.ts'

const maxBytes = 4096
const maxRounds = 128
const maxPlayers = 512

// Each game server owns a short-lived pool. No history or battle events.
// Keep one entry per player per round. Indexing by player also lets us skip
// ourselves without excluding other players with exactly the same squad.
export function createMatchmaker() {
  const rounds = new Map<number, Map<string, Snapshot['squad']>>()

  function match(player: string, { round, squad }: Snapshot): Snapshot | null {
    const pool = rounds.get(round) ?? new Map<string, Snapshot['squad']>()
    pool.delete(player)
    const options = Array.from(pool.values())
    const opponent = options[Math.floor(Math.random() * options.length)]
    pool.set(player, squad)
    if (pool.size > maxPlayers) pool.delete(pool.keys().next().value!)

    rounds.delete(round)
    rounds.set(round, pool)
    if (rounds.size > maxRounds) rounds.delete(rounds.keys().next().value!)
    return opponent ? { round, squad: opponent } : null
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const respond = (status: number, body: Snapshot | null = null) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      return respond(405)
    }
    if (req.headers['sec-fetch-site'] === 'cross-site') return respond(403)
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') return respond(415)
    if (Number(req.headers['content-length']) > maxBytes) return respond(413)

    let input: unknown
    try {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > maxBytes) return respond(413)
        chunks.push(chunk)
      }
      input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return respond(400)
    }
    if (!validSnapshot(input) || !('player' in input) || typeof input.player !== 'string' ||
        !/^[a-f0-9]{32}$/.test(input.player) || Object.keys(input).length !== 3) return respond(400)
    respond(200, match(input.player, input))
  }

  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url === matchPath) void handle(req, res)
    else next()
  }
}
