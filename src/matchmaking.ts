import { demoSquad, matchPath, recordSquad, validSnapshot, type Opponent } from './squads.ts'
import type { Run } from './game.ts'
import { readStored, writeStored } from './storage.ts'

let sessionId: string | undefined

function playerId() {
  if (sessionId) return sessionId
  const id = readStored('player.v1')
  if (id && /^[a-f0-9]{32}$/.test(id)) return sessionId = id
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  sessionId = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('')
  writeStored('player.v1', sessionId)
  return sessionId
}

// One request per battle. The selected opponent is then saved as part
// of the battle so a reload never publishes twice or changes the matchup.
export async function findOpponent(run: Run): Promise<Opponent> {
  if (location.protocol === 'file:') return demoSquad(run)
  const cancel = new AbortController()
  const timer = window.setTimeout(() => cancel.abort(), 2500)
  try {
    const response = await fetch(matchPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ player: playerId(), ...recordSquad(run) }),
      signal: cancel.signal,
      credentials: 'omit',
      redirect: 'error',
    })
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      const other: unknown = await response.json()
      if (validSnapshot(other) && other.round === run.round) {
        return { source: 'player', round: other.round, squad: other.squad }
      }
    }
  } catch { /* A missing or unreachable server must not block a battle. */ }
  finally { window.clearTimeout(timer) }
  return demoSquad(run)
}
