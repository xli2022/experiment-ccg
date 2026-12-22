import { cards, ids, makeUnit, type Unit, type UnitId } from './units.ts'
import { fight, type Outcome } from './battle.ts'

export const PRICE = 3
export const GOLD = 10
export const GOAL = 5
export const LIVES = 3
export const SIZE = 5
export const MAX_LEVEL = 3
export type Offer = { id: UnitId; frozen: boolean }
export type Run = {
  seed: number
  rolls: number
  round: number
  wins: number
  lives: number
  gold: number
  squad: (Unit | null)[]
  shop: (Offer | null)[]
}
export type Phase = 'shop' | 'battle' | 'result'
export type Save = { run: Run; phase: Phase }

// Independent streams keep the rival fixed no matter how often the player rerolls.
function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}
function pick<T>(choices: T[], rng: () => number): T {
  return choices[Math.floor(rng() * choices.length)]
}
const offer = (id: UnitId) => ({ id, frozen: false })
export const compact = (squad: Run['squad']) => squad.filter((u): u is Unit => !!u)

export function newRun(seed: number, tutorial = true): Run {
  const run: Run = {
    round: 1, lives: LIVES, wins: 0, gold: GOLD, seed, rolls: 0,
    squad: Array<Unit | null>(SIZE).fill(null),
    shop: [offer('FireMage'), offer('DragonPup'), offer('DarkMage'), offer('Alligator'), offer('Valkyrie')],
  }
  return tutorial ? run : restock(run, true)
}

// Earlier builds saved the free starter pair on the first page load. Update
// only that untouched opening shop, preserving purchases and arranged squads.
export function resumeShop(run: Run): Run {
  if (run.round !== 1 || run.gold !== GOLD || run.rolls > 1 ||
      !run.shop.every(o => o && !o.frozen) || compact(run.squad).length !== 2) return run
  const [front, back] = run.squad
  if (front?.id !== 'Footman' || back?.id !== 'Archer' || front.level !== 1 || back.level !== 1) return run
  return { ...run, squad: Array<Unit | null>(SIZE).fill(null) }
}

export function mergeIndex(run: Run, id: UnitId) {
  return run.squad.findIndex(unit => unit?.id === id)
}

function restock(run: Run, newRound: boolean): Run {
  const rolls = run.rolls + 1
  const rng = random(run.seed + Math.imul(rolls, 0x9e3779b9))
  const used = new Set(run.shop.flatMap(o => o?.frozen ? [o.id] : []))
  const shop = run.shop.map(o => {
    if (o?.frozen) return { ...o, frozen: !newRound }
    const available = ids.filter(id => !used.has(id))
    const upgradeable = (id: UnitId) => run.squad.some(u => u?.id === id && u.level < MAX_LEVEL)
    const copies = available.filter(upgradeable)
    const improve = (newRound && !Array.from(used).some(upgradeable)) || rng() < 0.17
    const next = pick(improve && copies.length ? copies : available, rng)
    used.add(next)
    return offer(next)
  })
  return { ...run, rolls, shop }
}

export function canReroll(run: Run): boolean {
  // An empty squad must still be able to recruit after the roll.
  const reserve = run.squad.some(Boolean) ? 0 : PRICE
  return run.gold > reserve && run.shop.some(o => !o?.frozen)
}

export function reroll(run: Run): Run {
  if (!canReroll(run)) return run
  return restock({ ...run, gold: run.gold - 1 }, false)
}

export function freeze(run: Run, index?: number): Run {
  const frozen = run.shop.some(o => o && !o.frozen)
  return { ...run, shop: run.shop.map((o, i) => {
    if (!o || (index != null && index !== i)) return o
    return { ...o, frozen: index == null ? frozen : !o.frozen }
  }) }
}

export function recruit(run: Run, index: number, destination?: number): Run {
  const o = run.shop[index]
  if (!o || run.gold < PRICE) return run
  const squad = run.squad.slice()
  const merge = mergeIndex(run, o.id)
  const slot = merge >= 0 ? merge : destination ?? squad.indexOf(null)
  if (!Number.isInteger(slot) || slot < 0 || slot >= SIZE) return run
  const current = squad[slot]
  if (current) {
    if (slot !== merge) return run
    const boost = current.level < MAX_LEVEL ? 2 : 1
    squad[slot] = {
      ...current,
      level: Math.min(MAX_LEVEL, current.level + 1),
      attack: current.attack + boost,
      health: current.health + boost,
    }
  } else {
    squad[slot] = makeUnit(o.id)
  }
  const shop = run.shop.slice()
  shop[index] = null
  return { ...run, squad, shop, gold: run.gold - PRICE }
}

export function swap(run: Run, from: number, to: number): Run {
  if (!run.squad[from] || to === from || !Number.isInteger(to) || to < 0 || to >= SIZE) return run
  const squad = run.squad.slice()
  ;[squad[from], squad[to]] = [squad[to], squad[from]]
  return { ...run, squad }
}

export function canSell(run: Run, slot: number): boolean {
  const unit = run.squad[slot]
  const replacementCost = PRICE + (run.shop.some(Boolean) ? 0 : 1)
  return !!unit && (compact(run.squad).length > 1 || run.gold + unit.level >= replacementCost)
}

export function sell(run: Run, slot: number): Run {
  const unit = run.squad[slot]
  if (!unit || !canSell(run, slot)) return run
  const squad = run.squad.slice()
  squad[slot] = null
  return { ...run, squad, gold: run.gold + unit.level }
}

const bands = ['Iron Vow', 'Dusk Guard', 'Ember Court', 'Storm Legion', 'Royal Guard', 'Crimson Hand', 'Moonwatch']
export const rivalName = (round: number) => bands[(round - 1) % bands.length]

export function rival(run: Run): Unit[] {
  const rng = random(run.seed ^ Math.imul(run.round, 0x85ebca6b))
  const available = ids.slice()
  const team = Array.from({ length: run.round === 1 ? 4 : SIZE }, () => {
    const id = pick(available, rng)
    available.splice(available.indexOf(id), 1)
    return makeUnit(id)
  })
  const difficulty = [0, 1, 3, 4, 6, 7]
  let stars = difficulty[run.round - 1] ?? 7
  while (stars-- > 0) {
    const u = pick(team.filter(u => u.level < MAX_LEVEL), rng)
    team[team.indexOf(u)] = makeUnit(u.id, u.level + 1)
  }
  return team.sort((a, b) => b.health - a.health)
}

function train(slots: Run['squad']): Run['squad'] {
  const squad = slots.map(u => u && { ...u })
  const line = compact(squad)
  for (const [i, unit] of line.entries()) {
    const skill = cards[unit.id].skill
    if (skill.kind === 'train' && i > 0) line[i - 1].health += skill.amount * unit.level
  }
  return squad
}

export const battleFor = (run: Run, other: Run['squad'] = rival(run)) =>
  fight(compact(train(run.squad)), compact(train(other)))

export function score(run: Run, outcome: Outcome) {
  const wins = run.wins + Number(outcome === 'win')
  const lives = run.lives - Number(outcome === 'loss')
  return { wins, lives, finished: wins >= GOAL || lives === 0 }
}

// Players and bundled demo recordings use the same shop actions.
export type ShopMove =
  | ['buy', number] | ['buy', number, number] | ['sell', number] | ['swap', number, number]
  | ['freeze'] | ['freeze', number] | ['roll']

export function shopMove(run: Run, move: ShopMove): Run {
  switch (move[0]) {
    case 'buy': return recruit(run, move[1], move[2])
    case 'sell': return sell(run, move[1])
    case 'swap': return swap(run, move[1], move[2])
    case 'freeze': return freeze(run, move[1])
    case 'roll': return reroll(run)
  }
}

export function nextRound(run: Run, outcome: Outcome): Run {
  const { wins, lives, finished } = score(run, outcome)
  if (finished) return run
  return restock({ ...run, squad: train(run.squad), gold: GOLD, wins, lives, round: run.round + 1 }, true)
}

function uniqueCards(cards: { id: UnitId }[]) {
  return new Set(cards.map(card => card.id)).size === cards.length
}

// A saved roster and a submitted squad share the same permanent stat limits.
// Extra max-level copies add +1/+1. Only previous rounds can add training.
function validUnit(u: Unit, round: number) {
  if (!u || !ids.includes(u.id) || !Number.isInteger(u.level) || u.level < 1 || u.level > MAX_LEVEL) return false
  if (Object.keys(u).length !== 4 || !Number.isSafeInteger(u.attack) || !Number.isSafeInteger(u.health)) return false
  const base = makeUnit(u.id, u.level)
  const extra = u.attack - base.attack
  return extra >= 0 && extra <= round * SIZE && (extra === 0 || u.level === MAX_LEVEL) &&
    u.health >= base.health + extra && u.health <= base.health + extra + (round - 1) * MAX_LEVEL
}

export function validSquad(squad: Unit[], round: number) {
  return squad.length <= SIZE && squad.every(u => validUnit(u, round)) && uniqueCards(squad)
}

export function validSave(value: Save): boolean {
  if (!value?.run || !['shop', 'battle', 'result'].includes(value.phase)) return false
  const r = value.run
  const integer = (n: number) => Number.isSafeInteger(n) && n >= 0
  return [r.round, r.wins, r.lives, r.seed, r.rolls, r.gold].every(integer) &&
    r.round > 0 && r.wins < GOAL && r.lives > 0 && r.lives <= LIVES &&
    Array.isArray(r.shop) && r.shop.length === SIZE &&
    r.shop.every(o => o === null || (o && ids.includes(o.id) && typeof o.frozen === 'boolean')) &&
    uniqueCards(r.shop.filter(o => o !== null)) &&
    Array.isArray(r.squad) && r.squad.length === SIZE &&
    validSquad(r.squad.filter(u => u !== null), r.round) &&
    (r.squad.some(Boolean) ||
      (value.phase === 'shop' && r.gold >= PRICE + (r.shop.some(Boolean) ? 0 : 1)))
}
