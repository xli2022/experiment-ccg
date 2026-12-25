import {
  CAP, cards, gain, grade, ids, itemIds, items, levelOf, makeUnit, roster, tierLabel, TIERS, XP,
  type ItemId, type Unit, type UnitId,
} from './units.ts'
import { fight, type Outcome } from './battle.ts'

export const PRICE = 3
export const GOLD = 10
export const GOAL = 10
export const LIVES = 5
export const SIZE = 5
export const MAX_LEVEL = XP.length
// The round in which each tier of cards and items joins the shop.
export const OPENS = [1, 3, 5, 7, 9, 11]
export const tierAt = (round: number) => OPENS.findLastIndex(opening => round >= opening) + 1
// The shop grows during a run: a second item, then a fourth card.
export const GROWS = { items: 3, units: 5 }
export const unitSlots = (round: number) => round >= GROWS.units ? 4 : 3
export const itemSlots = (round: number) => round >= GROWS.items ? 2 : 1
const stocked = (round: number) => ids.filter(id => cards[id].tier <= tierAt(round))
const shelved = (round: number) => itemIds.filter(id => items[id].tier <= tierAt(round))
// Leveling up is rewarded with a card one tier above the shop's.
const rewardTier = (round: number) => Math.min(TIERS, tierAt(round) + 1)
export type Offer = { id: UnitId; frozen: boolean }
export type Ware = { id: ItemId; frozen: boolean }
export type Run = {
  seed: number
  rolls: number
  round: number
  wins: number
  lives: number
  gold: number
  squad: (Unit | null)[]
  shop: (Offer | null)[]
  items: (Ware | null)[]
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
const offer = (id: UnitId): Offer => ({ id, frozen: false })
const title = (unit: Unit) => roster[unit.id].name
export const compact = (squad: Run['squad']) => squad.filter((u): u is Unit => !!u)

export function newRun(seed: number, tutorial = true): Run {
  const run: Run = {
    round: 1, lives: LIVES, wins: 0, gold: GOLD, seed, rolls: 0,
    squad: Array<Unit | null>(SIZE).fill(null),
    shop: [offer('Footman'), offer('FireMage'), offer('Alligator')],
    items: [{ id: 'Rations', frozen: false }],
  }
  return tutorial ? run : restock(run, true)
}

// Some abilities need a neighbor. Name what is missing so the shop can say
// so before the battle instead of after it.
export function idle(squad: Run['squad'], slot: number): string {
  const unit = squad[slot]
  const line = compact(squad)
  if (!unit || line.length < 2) return ''
  const kind = cards[unit.id].skill.kind
  const place = line.indexOf(unit)
  if ((kind === 'mentor' || kind === 'train') && place === 0) return 'No ally ahead'
  if ((kind === 'rally' || kind === 'drill') && place === line.length - 1) return 'No ally behind'
  return ''
}

export function mergeIndex(run: Run, id: UnitId) {
  return run.squad.findIndex(unit => unit?.id === id)
}

function restock(run: Run, newRound: boolean): Run {
  const rolls = run.rolls + 1
  const rng = random(run.seed + Math.imul(rolls, 0x9e3779b9))
  const used = new Set(run.shop.flatMap(o => o?.frozen ? [o.id] : []))
  const pool = stocked(run.round)
  const slots = Array.from({ length: unitSlots(run.round) }, (_, i) => run.shop[i] ?? null)
  // The round a tier opens, its first shop always shows one of the new cards.
  const debut = newRound && run.round > 1 && OPENS.includes(run.round)
    ? slots.findLastIndex(o => !o?.frozen) : -1
  const shop = slots.map((o, i) => {
    if (o?.frozen) return { ...o, frozen: !newRound }
    const available = pool.filter(id => !used.has(id))
    const upgradeable = (id: UnitId) => run.squad.some(u => u?.id === id && u.level < MAX_LEVEL)
    const copies = available.filter(upgradeable)
    const improve = (newRound && !Array.from(used).some(upgradeable)) || rng() < 0.17
    const next = i === debut ? pick(available.filter(id => cards[id].tier === tierAt(run.round)), rng)
      : pick(improve && copies.length ? copies : available, rng)
    used.add(next)
    return offer(next)
  })
  const shelf = shelved(run.round)
  const taken = new Set(run.items.flatMap(o => o?.frozen ? [o.id] : []))
  const wares = Array.from({ length: itemSlots(run.round) }, (_, i): Ware => {
    const o = run.items[i]
    if (o?.frozen) return { ...o, frozen: !newRound }
    const fresh = shelf.filter(id => !taken.has(id))
    const next = pick(fresh.length ? fresh : shelf, rng)
    taken.add(next)
    return { id: next, frozen: false }
  })
  return { ...run, rolls, shop, items: wares }
}

export function canReroll(run: Run): boolean {
  // An empty squad must still be able to recruit after the roll.
  const reserve = run.squad.some(Boolean) ? 0 : PRICE
  return run.gold > reserve && [...run.shop, ...run.items].some(o => !o?.frozen)
}

export function reroll(run: Run): Run {
  if (!canReroll(run)) return run
  return restock({ ...run, gold: run.gold - 1 }, false)
}

// Freeze or thaw one card, one item, or the whole shop.
export function freeze(run: Run, index?: number, item = false): Run {
  const frozen = [...run.shop, ...run.items].some(o => o && !o.frozen)
  const set = <T extends { frozen: boolean }>(list: (T | null)[], mine: boolean) => list.map((o, i) => {
    if (!o || (index != null && (!mine || index !== i))) return o
    return { ...o, frozen: index == null ? frozen : !o.frozen }
  })
  return { ...run, shop: set(run.shop, !item), items: set(run.items, item) }
}

// The card that takes the place of the copy that leveled a unit up.
function reward(run: Run, index: number): Offer | null {
  const shown = new Set(run.shop.flatMap(o => o ? [o.id] : []))
  const pool = ids.filter(id => cards[id].tier === rewardTier(run.round) && !shown.has(id))
  const merged = compact(run.squad).reduce((n, u) => n + u.xp, 0)
  const rng = random(run.seed ^ Math.imul(run.rolls * 64 + merged * 8 + index + 1, 0x85ebca6b))
  rng()
  return pool.length ? offer(pick(pool, rng)) : null
}

// Shop actions report what abilities did in `notes`, for the player to read.
export function recruit(run: Run, index: number, destination?: number, notes: string[] = []): Run {
  const o = run.shop[index]
  if (!o || run.gold < PRICE) return run
  const squad = run.squad.map(u => u && { ...u })
  const merge = mergeIndex(run, o.id)
  const slot = merge >= 0 ? merge : destination ?? squad.indexOf(null)
  if (!Number.isInteger(slot) || slot < 0 || slot >= SIZE) return run
  let unit = squad[slot]
  let promoted = false
  if (unit) {
    if (slot !== merge) return run
    unit.xp = Math.min(XP.at(-1)!, unit.xp + 1)
    promoted = levelOf(unit.xp) > unit.level
    unit.level = levelOf(unit.xp)
    gain(unit, 1, 1)
  } else {
    unit = squad[slot] = makeUnit(o.id)
  }
  const shop = run.shop.slice()
  const prize = promoted ? reward(run, index) : null
  shop[index] = prize
  if (promoted) notes.push(`${title(unit)} reached level ${unit.level}.` +
    (prize ? ` A ${tierLabel(cards[prize.id].tier)} card joins the shop.` : ''))

  const line = compact(squad)
  const others = line.filter(u => u !== unit)
  const skill = cards[unit.id].skill
  const n = grade(unit) * skill.amount
  if (skill.kind === 'veteran' && promoted && others.length) {
    const boost = n - skill.amount
    for (const ally of others) gain(ally, boost, boost)
    notes.push(`Allies gain +${boost}/+${boost}.`)
  }
  const ahead = line[line.indexOf(unit) - 1]
  if (skill.kind === 'muster' && ahead) {
    gain(ahead, n, n)
    notes.push(`${title(unit)} gives ${title(ahead)} +${n}/+${n}.`)
  }
  for (const ally of others) {
    const trait = cards[ally.id].skill
    if (trait.kind !== 'pack' || roster[ally.id].family !== roster[unit.id].family) continue
    const boost = grade(ally) * trait.amount
    gain(ally, boost, boost)
    notes.push(`${title(ally)} gains +${boost}/+${boost}.`)
  }
  return { ...run, squad, shop, gold: run.gold - PRICE }
}

// Give an item to the unit in a squad slot. An item for the whole squad needs no slot.
export function use(run: Run, index: number, slot?: number, notes: string[] = []): Run {
  const ware = run.items[index]
  if (!ware || run.gold < PRICE) return run
  const item = items[ware.id]
  const squad = run.squad.map(u => u && { ...u })
  const target = slot == null ? null : squad[slot]
  const served = item.squad ? compact(squad) : target ? [target] : []
  if (!served.length || (item.gear && served[0].gear === ware.id)) return run
  for (const unit of served) {
    if (item.gear) unit.gear = ware.id
    if (item.boost) gain(unit, item.boost, item.boost)
  }
  for (const ally of compact(squad)) {
    const trait = cards[ally.id].skill
    if (trait.kind !== 'outfit' || item.squad || !target) continue
    const boost = grade(ally) * trait.amount
    gain(target, boost, boost)
    notes.push(`${title(ally)} adds +${boost}/+${boost}.`)
  }
  const wares = run.items.slice()
  wares[index] = null
  return { ...run, squad, items: wares, gold: run.gold - PRICE }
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

export function sell(run: Run, slot: number, notes: string[] = []): Run {
  const unit = run.squad[slot]
  if (!unit || !canSell(run, slot)) return run
  const squad = run.squad.map(u => u && { ...u })
  squad[slot] = null
  const others = compact(squad)
  const skill = cards[unit.id].skill
  const n = grade(unit) * skill.amount
  if (skill.kind === 'salvage' && others.length) {
    for (const ally of others) gain(ally, 0, n)
    notes.push(`Allies gain +${n} health.`)
  }
  for (const ally of others) {
    const trait = cards[ally.id].skill
    if (trait.kind !== 'mourn') continue
    const boost = grade(ally) * trait.amount
    gain(ally, boost, boost)
    notes.push(`${title(ally)} gains +${boost}/+${boost}.`)
  }
  return { ...run, squad, gold: run.gold + unit.level }
}

const bands = ['Iron Vow', 'Dusk Guard', 'Ember Court', 'Storm Legion', 'Royal Guard', 'Crimson Hand', 'Moonwatch']
export const rivalName = (round: number) => bands[(round - 1) % bands.length]

// A stand-in opponent for a battle saved without one.
export function rival(run: Run): Unit[] {
  const rng = random(run.seed ^ Math.imul(run.round, 0x85ebca6b))
  const available = stocked(run.round)
  const team = Array.from({ length: run.round === 1 ? 3 : SIZE }, () => {
    const id = pick(available, rng)
    available.splice(available.indexOf(id), 1)
    return makeUnit(id)
  })
  let levels = Math.min(2 * SIZE, Math.floor(run.round * .6))
  while (levels-- > 0) {
    const u = pick(team.filter(u => u.level < MAX_LEVEL), rng)
    team[team.indexOf(u)] = makeUnit(u.id, u.level + 1)
  }
  return team.sort((a, b) => b.health - a.health)
}

// What trainers do before each battle. Both sides train from their own
// formation, and the player's squad keeps the result.
function prepare(slots: Run['squad']): Run['squad'] {
  const squad = slots.map(u => u && { ...u })
  const line = compact(squad)
  for (const [i, unit] of line.entries()) {
    const skill = cards[unit.id].skill
    const n = grade(unit) * skill.amount
    if (skill.kind === 'train' && i > 0) gain(line[i - 1], n, n)
    if (skill.kind === 'drill' && line[i + 1]) gain(line[i + 1], n, n)
    if (skill.kind === 'nurture') for (const ally of line) if (ally !== unit) gain(ally, 0, n)
  }
  return squad
}

export const battleFor = (run: Run, other: Run['squad'] = rival(run)) =>
  fight(compact(prepare(run.squad)), compact(prepare(other)))

export function score(run: Run, outcome: Outcome) {
  const wins = run.wins + Number(outcome === 'win')
  const lives = run.lives - Number(outcome === 'loss')
  return { wins, lives, finished: wins >= GOAL || lives === 0 }
}

// Players and demo squads use the same shop actions.
export type ShopMove =
  | ['buy', number] | ['buy', number, number] | ['use', number] | ['use', number, number]
  | ['sell', number] | ['swap', number, number]
  | ['freeze'] | ['freeze', number] | ['hold', number] | ['roll']

export function shopMove(run: Run, move: ShopMove, notes?: string[]): Run {
  switch (move[0]) {
    case 'buy': return recruit(run, move[1], move[2], notes)
    case 'use': return use(run, move[1], move[2], notes)
    case 'sell': return sell(run, move[1], notes)
    case 'swap': return swap(run, move[1], move[2])
    case 'freeze': return freeze(run, move[1])
    case 'hold': return freeze(run, move[1], true)
    case 'roll': return reroll(run)
  }
}

export function nextRound(run: Run, outcome: Outcome): Run {
  const { wins, lives, finished } = score(run, outcome)
  if (finished) return run
  const squad = prepare(run.squad)
  const income = compact(squad).reduce((gold, unit) => {
    const skill = cards[unit.id].skill
    return gold + (skill.kind === 'tithe' ? grade(unit) * skill.amount : 0)
  }, 0)
  return restock({ ...run, squad, gold: GOLD + income, wins, lives, round: run.round + 1 }, true)
}

function unique(list: { id: string }[]) {
  return new Set(list.map(entry => entry.id)).size === list.length
}

// A saved roster and a submitted squad share the same limits. Experience sets
// the level and the least a card can have gained, and the cap is the most.
// Cards and gear must come from tiers the shop has offered by that round,
// counting the card a level-up rewards.
function validUnit(u: Unit, round: number) {
  if (!u || !ids.includes(u.id)) return false
  const geared = u.gear !== undefined
  if (geared && !(itemIds.includes(u.gear!) && items[u.gear!].gear && items[u.gear!].tier <= tierAt(round))) return false
  if (Object.keys(u).length !== (geared ? 6 : 5)) return false
  if (![u.level, u.xp, u.attack, u.health].every(Number.isSafeInteger)) return false
  if (u.xp < 0 || u.xp > XP.at(-1)! || u.level !== levelOf(u.xp)) return false
  const { tier, attack, health } = cards[u.id]
  return tier <= rewardTier(round) &&
    u.attack >= attack + u.xp && u.attack <= CAP && u.health >= health + u.xp && u.health <= CAP
}

export function validSquad(squad: Unit[], round: number) {
  return squad.length <= SIZE && squad.every(u => validUnit(u, round)) && unique(squad)
}

export function validSave(value: Save): boolean {
  if (!value?.run || !['shop', 'battle', 'result'].includes(value.phase)) return false
  const r = value.run
  const integer = (n: number) => Number.isSafeInteger(n) && n >= 0
  const shelf = <T extends string>(list: ({ id: T; frozen: boolean } | null)[], size: number, legal: (id: T) => boolean) =>
    Array.isArray(list) && list.length === size &&
    list.every(o => o === null || (o && legal(o.id) && typeof o.frozen === 'boolean'))
  return [r.round, r.wins, r.lives, r.seed, r.rolls, r.gold].every(integer) &&
    r.round > 0 && r.wins < GOAL && r.lives > 0 && r.lives <= LIVES &&
    shelf(r.shop, unitSlots(r.round), id => ids.includes(id) && cards[id].tier <= rewardTier(r.round)) &&
    unique(r.shop.filter(o => o !== null)) &&
    shelf(r.items, itemSlots(r.round), id => shelved(r.round).includes(id)) &&
    Array.isArray(r.squad) && r.squad.length === SIZE &&
    validSquad(r.squad.filter(u => u !== null), r.round) &&
    (r.squad.some(Boolean) ||
      (value.phase === 'shop' && r.gold >= PRICE + (r.shop.some(Boolean) ? 0 : 1)))
}
