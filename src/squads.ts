import {
  canReroll, compact, mergeIndex, newRun, nextRound, OPENS, PRICE, recruit, reroll, sell, SIZE, tierAt, use, validSquad,
  type Run, type Save,
} from './game.ts'
import { cards, items, type Skill, type Unit } from './units.ts'

// Record permanent stats before training. battleFor applies training and all
// battle effects once, using each side's own formation.
export type Snapshot = { round: number; squad: Unit[] }
export type Opponent = Snapshot & { source: 'player' | 'demo' | 'saved' }
export type GameSave = Save & { opponent?: Opponent }
export const matchPath = '/api/match'

export function recordSquad(run: Run): Snapshot {
  return { round: run.round, squad: compact(run.squad).map(({ id, level, xp, health, attack, gear }) =>
    ({ id, level, xp, health, attack, ...(gear && { gear }) })) }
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

// Where a card usually does its best work, from lead (0) to anchor. Cards
// that hit hardest in their first clash lead. Cards that grow, or that feed on
// what happens ahead of them, stand at the back.
export const station: Record<Skill['kind'], number> = {
  pierce: 0, charge: 0, rally: 0, blast: 1, drill: 1, mentor: 2, guard: 3, return: 3, inspire: 3, protect: 3,
  muster: 3, pull: 4, shot: 4, weaken: 5, growth: 5, devour: 5, drain: 5, rage: 5, curse: 5, pack: 5, mourn: 5,
  veteran: 5, fortify: 6, train: 6, vengeance: 6, leech: 6, nurture: 6, outfit: 6, salvage: 6, tithe: 6,
}

function lineUp(run: Run): Run {
  const squad = compact(run.squad)
  const rank = (u: Unit) => station[cards[u.id].skill.kind]
  squad.sort((a, b) => rank(a) - rank(b))
  // Mentors and trainers need an ally ahead of them.
  if (squad.length > 1 && ['mentor', 'train'].includes(cards[squad[0].id].skill.kind)) squad.push(squad.shift()!)
  return { ...run, squad: [...squad, ...Array<null>(SIZE - squad.length).fill(null)] }
}

// Demo players use the same shop as everyone else. Each fills its squad,
// then merges matching cards and spends what is left of its allowance on
// items. When a tier opens, its first new card replaces the weakest unit, and
// in other rounds a clearly stronger card may. The number of purchases a round
// sets the difficulty of solo play.
const demos = [
  972349978, 4287575160, 4274629448, 454213573, 4032522957, 1256882297, 3953692196, 2147754097,
  2238328779, 73119248, 3341914671, 1623792066, 3403320889, 2177098308, 4163668179, 17453181,
]
const purchases = (round: number) => round > 4 && round % 4 === 1 ? 2 : 3
const worth = (u: Unit) => u.attack + u.health + 3 * (u.level - 1) + (u.gear ? 2 : 0)

// Supplies go to the most valuable unit, and gear to the best one without any.
function supply(run: Run, index: number): Run {
  const item = items[run.items[index]!.id]
  if (item.squad) return use(run, index)
  const pool = compact(run.squad).filter(u => !item.gear || !u.gear)
  if (!pool.length) return run
  return use(run, index, run.squad.indexOf(pool.reduce((a, b) => worth(b) > worth(a) ? b : a)))
}

function demoShop(start: Run): Run {
  let run = start
  let bought = 0
  if (!run.squad.includes(null)) {
    const weakest = compact(run.squad).reduce((a, b) => worth(b) < worth(a) ? b : a)
    const opening = run.round > 1 && OPENS.includes(run.round)
    const better = run.shop.findIndex(o => o && mergeIndex(run, o.id) < 0 && (opening
      ? cards[o.id].tier === tierAt(run.round) : cards[o.id].attack + cards[o.id].health >= worth(weakest) + 3))
    if (better >= 0) {
      const slot = run.squad.indexOf(weakest)
      run = recruit(sell(run, slot), better, slot)
      bought++
    }
  }
  for (; bought < purchases(run.round) && run.gold >= PRICE;) {
    // Fill empty slots with new cards, the highest tier first, before merging.
    const offers = (fresh: boolean) => run.shop.flatMap((o, i) => o && (mergeIndex(run, o.id) < 0) === fresh ? [i] : [])
    const tier = (i: number) => cards[run.shop[i]!.id].tier
    const fresh = offers(true).reduce((best, i) => best < 0 || tier(i) > tier(best) ? i : best, -1)
    const index = run.squad.includes(null) && fresh >= 0 ? fresh : offers(false)[0] ?? -1
    const supplied = run.items.reduce((next, ware, i) => next === run && ware ? supply(run, i) : next, run)
    if (index >= 0) run = recruit(run, index)
    else if (supplied !== run) run = supplied
    else if (run.gold > PRICE && canReroll(run)) { run = reroll(run); continue }
    else break
    bought++
  }
  return lineUp(run)
}

// A demo player's run as it stands after shopping in the given round. A draw
// advances the shop without ending the run on trophies. Squads stop growing
// after round 16, by when a run has usually been decided.
export function demoLine(seed: number, round: number): Run {
  let rival = demoShop(newRun(seed, false))
  for (let r = 2; r <= Math.min(16, round); r++) rival = demoShop(nextRound(rival, 'draw'))
  return rival
}

export function demoSquad(run: Run): Opponent {
  const pick = (run.seed ^ Math.imul(run.round, 0x85ebca6b)) >>> 0
  return { ...recordSquad(demoLine(demos[pick % demos.length], run.round)), source: 'demo', round: run.round }
}
