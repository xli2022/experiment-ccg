import { compact, newRun, nextRound, recruit, validSquad, type Run, type Save } from './game.ts'
import type { Unit } from './units.ts'

// Record permanent stats before training. battleFor applies training and all
// battle effects once, using each side's own formation.
export type Snapshot = { round: number; squad: Unit[] }
export type Opponent = Snapshot & { source: 'player' | 'demo' | 'saved' }
export type GameSave = Save & { opponent?: Opponent }
export const matchPath = '/api/match'

export function recordSquad(run: Run): Snapshot {
  return { round: run.round, squad: compact(run.squad).map(({ id, level, health, attack }) =>
    ({ id, level, health, attack })) }
}

export function opponentName({ source }: Opponent) {
  return { player: 'Player Squad', demo: 'Demo Squad', saved: 'Saved Squad' }[source]
}

export function validSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== 'object') return false
  const r = value as Snapshot
  return Number.isSafeInteger(r.round) && r.round >= 1 && r.round <= 9999 &&
    Array.isArray(r.squad) && r.squad.length > 0 && validSquad(r.squad, r.round)
}

// Demo players also start empty. Each buys three cards in round one, then
// two more and one upgrade in round two, spending nine gold in each shop.
const demos: [seed: number, opening: number[], expansion: number[]][] = [
  [32,   [4,0,2], [1,2]],
  [45,   [0,1,2], [1,3]],
  [1318, [3,2,1], [2,4]],
  [1961, [0,4,2], [1,2]],
  [5176, [2,1,3], [2,3]],
  [5819, [1,2,0], [1,2]],
  [7105, [1,2,0], [1,4]],
  [9034, [4,2,0], [1,2]],
]

export function demoSquad(run: Run): Opponent {
  const pick = (run.seed ^ Math.imul(run.round, 0x85ebca6b)) >>> 0
  const [seed, opening, expansion] = demos[pick % demos.length]
  let rival = newRun(seed, false)
  for (const index of opening) rival = recruit(rival, index)
  // A draw advances the shop without ending the run on trophies. The first
  // offer upgrades an existing card until the squad is maxed in round 11.
  for (let round = 2; round <= Math.min(11, run.round); round++) {
    rival = recruit(nextRound(rival, 'draw'), 0)
    if (round === 2) for (const index of expansion) rival = recruit(rival, index)
  }
  return { ...recordSquad(rival), source: 'demo', round: run.round }
}
