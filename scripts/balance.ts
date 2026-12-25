// Balance report. Run `npm run balance`, or name the parts you want:
//   npm run balance -- demo           bots play full runs against the Demo Squads
//   npm run balance -- pool           bots play full runs against each other, then every card and item is rated
//   npm run balance -- pool --try "Arclight 2/2 1, Cleric 2/4"   what-if stats: attack/health, then
//                                                                optionally the ability amount and copies
// Add --quick for a short pass. Every purchase and fight uses the shipped shop and combat rules.
import { cards, ids, itemIds, items, makeUnit, roster, TIERS, type ItemId, type Unit, type UnitId } from '../src/units.ts'
import {
  battleFor, compact, GOAL, mergeIndex, newRun, nextRound, OPENS, PRICE, score, shopMove, SIZE,
  type Run, type ShopMove,
} from '../src/game.ts'
import { demoSquad } from '../src/squads.ts'

const flag = (name: string) => process.argv.includes('--' + name)
const option = (name: string) => process.argv[process.argv.indexOf('--' + name) + 1]
const parts = process.argv.slice(2).filter((arg, i, all) => !arg.startsWith('-') && all[i - 1] !== '--try')
const wanted = (part: string) => !parts.length || parts.includes(part)
const quick = flag('quick')

const tried: UnitId[] = []
if (flag('try')) for (const change of option('try').split(',')) {
  const [id, stats, amount, count] = change.trim().split(/\s+/) as [UnitId, string, string?, string?]
  if (!cards[id]) throw new Error('Unknown unit ' + id)
  const [attack, health] = stats.split('/').map(Number)
  const skill = { ...cards[id].skill, amount: Number(amount ?? cards[id].skill.amount) }
  if (skill.kind === 'return' && count) skill.count = Number(count)
  cards[id] = { ...cards[id], attack, health, skill }
  tried.push(id)
}

let state = 0x2545f491
const rng = () => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0
  return state / 2 ** 32
}
const pick = <T>(list: T[]) => list[Math.floor(rng() * list.length)]
const shuffle = <T>(list: T[]) => {
  const out = list.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
const squadRun = (squad: (Unit | null)[], round = 1): Run => ({ ...newRun(1, false), squad, round })
const points = { win: 1, draw: .5, loss: 0 }
const pct = (n: number) => (100 * n).toFixed(1).padStart(5) + '%'
const signed = (n: number) => ((n < 0 ? '−' : '+') + Math.abs(100 * n).toFixed(1)).padStart(6)
const total = (list: number[]) => list.reduce((a, b) => a + b, 0)
const play = (run: Run, moves: ShopMove[]) => moves.reduce((next, move) => shopMove(next, move), run)

// Bots. A bot scores a squad by fighting a sample of squads from the same
// round. It buys whatever improves that score most, selling one of its two
// weakest units to make room, and rerolls while it can still afford a
// purchase afterwards. A careful bot also rearranges its line. Gold and
// growth that arrive in later rounds are invisible to a fight, so they are
// valued by rule of thumb.
type Pool = Map<number, Unit[][]>

const outlook: Partial<Record<(typeof cards)[UnitId]['skill']['kind'], number>> = {
  tithe: .04, train: .03, drill: .03, nurture: .03, pack: .03, mourn: .02, veteran: .02, outfit: .03, salvage: .02,
}
const worth = (u: Unit) => u.attack + u.health + 3 * (u.level - 1) + (u.gear ? 2 : 0)

function strength(squad: (Unit | null)[], rivals: Unit[][]) {
  const line = compact(squad)
  let wins = 0
  for (const rival of rivals) wins += points[battleFor(squadRun(squad), rival).outcome]
  // Stats break ties between squads that beat the same rivals.
  return wins / rivals.length + total(line.map(worth)) * .002 +
    total(line.map(u => (outlook[cards[u.id].skill.kind] ?? 0) * u.level))
}

function arrange(run: Run, rivals: Unit[][]): Run {
  let best = run
  let value = strength(run.squad, rivals)
  for (let a = 0; a < SIZE; a++) for (let b = a + 1; b < SIZE; b++) {
    const next = shopMove(best, ['swap', best.squad[a] ? a : b, best.squad[a] ? b : a])
    const score = strength(next.squad, rivals)
    if (score > value) { best = next; value = score }
  }
  return best
}

type Option = { run: Run; unit?: UnitId; item?: ItemId; merged: boolean }
type Choice = Option & { gain: number }
function choices(run: Run): Option[] {
  const out: Option[] = []
  const filled = run.squad.flatMap((u, slot) => u ? [{ u, slot }] : [])
  const weakest = filled.toSorted((a, b) => worth(a.u) - worth(b.u)).slice(0, 2)
  for (const [i, offer] of run.shop.entries()) {
    if (!offer) continue
    const merged = mergeIndex(run, offer.id) >= 0
    if (merged || run.squad.includes(null)) out.push({ run: play(run, [['buy', i]]), unit: offer.id, merged })
    else for (const { slot } of weakest) out.push({ run: play(run, [['sell', slot], ['buy', i, slot]]), unit: offer.id, merged })
  }
  for (const [i, ware] of run.items.entries()) {
    if (!ware) continue
    if (items[ware.id].squad) out.push({ run: play(run, [['use', i]]), item: ware.id, merged: false })
    else for (const { slot } of filled) out.push({ run: play(run, [['use', i, slot]]), item: ware.id, merged: false })
  }
  return out.filter(choice => choice.run.gold < run.gold && compact(choice.run.squad).length >= filled.length)
}

function shopTurn(start: Run, rivals: Unit[][], skill: number, bought: (choice: Choice) => void): Run {
  let run = start
  for (let guard = 0; guard < 40; guard++) {
    const base = strength(run.squad, rivals)
    let best: Choice | null = null
    for (const choice of choices(run)) {
      const gain = strength(choice.run.squad, rivals) - base + (rng() - .5) * (1 - skill) * .5
      if (!best || gain > best.gain) best = { ...choice, gain }
    }
    const short = compact(run.squad).length < SIZE
    const spare = run.gold > PRICE
    if (best && (best.gain > .03 || (short && best.unit) || (!spare && best.gain > 0))) {
      bought(best)
      run = best.run
    } else {
      const rolled = spare ? shopMove(run, ['roll']) : run
      if (rolled === run) break
      run = rolled
    }
  }
  return skill > .5 ? arrange(run, rivals) : run
}

type Row = {
  games: number; win: number; draw: number; stars: number; stats: number; gear: number
  buys: number[]; wares: number; merges: number; slots: number[]
}
type Tally = { games: number; score: number }
function season(players: number, skill: number, against: 'pool' | 'demo') {
  const pool: Pool = new Map()
  const rounds: Row[] = []
  const seen = new Map<UnitId, Tally>()
  const used = new Map<ItemId, number>()
  let champions = 0
  let length = 0
  for (let p = 0; p < players; p++) {
    let run = newRun(Math.floor(rng() * 2 ** 32), false)
    for (;;) {
      const peers = pool.get(run.round) ?? []
      const demo = () => demoSquad({ ...run, seed: Math.floor(rng() * 2 ** 32) }).squad
      const sample = against === 'pool' && peers.length >= 6 ? shuffle(peers).slice(0, 6) : Array.from({ length: 6 }, demo)
      const row = rounds[run.round] ??= {
        games: 0, win: 0, draw: 0, stars: 0, stats: 0, gear: 0, wares: 0, merges: 0,
        buys: Array(TIERS).fill(0), slots: Array(TIERS).fill(0),
      }
      run = shopTurn(run, sample, skill, choice => {
        if (choice.unit) row.buys[cards[choice.unit].tier - 1]++
        if (choice.item) {
          row.wares++
          used.set(choice.item, (used.get(choice.item) ?? 0) + 1)
        }
        row.merges += Number(choice.merged)
      })
      const squad = compact(run.squad)
      for (const u of squad) row.slots[cards[u.id].tier - 1]++
      const rival = against === 'pool' && peers.length ? pick(peers) : demoSquad(run).squad
      const result = battleFor(run, rival).outcome
      if (!pool.has(run.round)) pool.set(run.round, [])
      const list = pool.get(run.round)!
      const entry = squad.map(u => ({ ...u }))
      if (list.length < 300) list.push(entry)
      else list[Math.floor(rng() * 300)] = entry
      row.games++
      row.win += Number(result === 'win')
      row.draw += Number(result === 'draw')
      row.stars += total(squad.map(u => u.level)) / squad.length
      row.stats += total(squad.map(u => u.attack + u.health)) / squad.length
      row.gear += squad.filter(u => u.gear).length / squad.length
      // Count picks once the pool has formed, so early demo fights do not skew them.
      if (p >= players / 4) for (const u of squad) {
        const tally = seen.get(u.id) ?? { games: 0, score: 0 }
        tally.games++
        tally.score += points[result]
        seen.set(u.id, tally)
      }
      const { wins, finished } = score(run, result)
      if (finished || run.round >= 40) {
        champions += Number(wins >= GOAL)
        length += run.round
        break
      }
      run = nextRound(run, result)
    }
  }
  return { rounds, seen, used, pool, champions: champions / players, length: length / players }
}

// What a change adds to squads the careful bot actually built: try it on each
// slot of a squad from one round, keep the slot that helps that squad most,
// and compare the squad's score against its peers before and after.
function rate(pool: Pool, round: number, change: (squad: Unit[], slot: number) => (Unit | null)[] | null) {
  const size = Math.min(SIZE, round + 2)
  const full = (pool.get(round) ?? []).filter(s => s.length === size)
  const squads = shuffle(full).slice(0, quick ? 25 : 60)
  const rivals = shuffle(full).slice(0, quick ? 8 : 16)
  if (squads.length < 10) return null
  const mean = (squad: (Unit | null)[]) => total(rivals.map(r => points[battleFor(squadRun(squad), r).outcome])) / rivals.length
  const slots = Array(size).fill(0)
  let gain = 0, helped = 0, count = 0
  for (const squad of squads) {
    const base = mean(squad)
    let best = -Infinity, place = 0
    for (let slot = 0; slot < size; slot++) {
      const next = change(squad.map(u => ({ ...u })), slot)
      const delta = next ? mean(next) - base : -Infinity
      if (delta > best) { best = delta; place = slot }
    }
    if (best === -Infinity) continue
    count++
    gain += best
    helped += Number(best > 0)
    slots[place]++
  }
  return count ? { best: gain / count, helped: helped / count, slot: slots.indexOf(Math.max(...slots)) + 1 } : null
}

function ratings(pool: Pool, seen: Map<UnitId, Tally>) {
  const games = total([...seen.values()].map(t => t.games))
  console.log('\nCARDS: what a fresh copy adds when it replaces a unit in a careful bot’s squad, in points of win rate,')
  console.log('the share of squads it improves, its usual slot (1 = lead), and how often the bot fields it.')
  console.log('A card that works in the shop adds little in a fight: read its share and score instead.')
  for (let tier = 1; tier <= TIERS; tier++) {
    const open = OPENS[tier - 1]
    console.log(`\nTIER ${tier}           ability    stats      round ${String(open).padEnd(2)} helps slot   round ${String(open + 4).padEnd(2)} helps slot  fielded   score`)
    const rows = ids.filter(id => cards[id].tier === tier).map(id => {
      const swap = (squad: Unit[], slot: number) => squad.some(u => u.id === id) ? null : squad.toSpliced(slot, 1, makeUnit(id))
      return { id, now: rate(pool, open, swap), later: rate(pool, open + 4, swap), tally: seen.get(id) }
    }).sort((a, b) => (b.now?.best ?? 0) - (a.now?.best ?? 0))
    for (const { id, now, later, tally } of rows) {
      const c = cards[id]
      const cell = (r: typeof now) => r ? signed(r.best) + pct(r.helped).padStart(8) + String(r.slot).padStart(4) + '   ' : '           —           '
      console.log(roster[id].name.padEnd(17), c.skill.kind.padEnd(10), `${c.attack}/${c.health} ×${c.skill.amount}`.padEnd(9),
        cell(now), cell(later), ((tally?.games ?? 0) / games * ids.length).toFixed(2).padStart(5),
        (tally?.games ? pct(tally.score / tally.games) : '    —').padStart(9), tried.includes(id) ? ' ← tried' : '')
    }
  }
  console.log('fielded: squad slots held, where 1.00 is an even share of all 48 cards')
}

function wares(pool: Pool, used: Map<ItemId, number>) {
  const bought = total([...used.values()])
  console.log('\nITEMS: what one adds to a careful bot’s squad on its best unit, and its share of the bot’s item purchases')
  console.log('item           tier  at opening  helps  four rounds on  helps   share')
  for (const id of itemIds) {
    const item = items[id]
    const open = Math.max(2, OPENS[item.tier - 1])
    const give = (squad: Unit[], slot: number) => {
      if (item.squad ? slot > 0 : squad[slot].gear) return null
      const shop = { ...squadRun(squad, 20), gold: PRICE, items: [{ id, frozen: false }] }
      return play(shop, [item.squad ? ['use', 0] : ['use', 0, slot]]).squad
    }
    const [now, later] = [rate(pool, open, give), rate(pool, open + 4, give)]
    const cell = (r: typeof now) => r ? signed(r.best) + pct(r.helped).padStart(10) : '               —'
    console.log(item.name.padEnd(14), String(item.tier).padEnd(5), cell(now), '  ', cell(later), '  ', pct((used.get(id) ?? 0) / bought))
  }
}

function runs(against: 'pool' | 'demo') {
  for (const [label, skill] of [['careful', 1], ['casual', .3]] as const) {
    const s = season(quick ? 80 : 300, skill, against)
    console.log(`\n${label.toUpperCase()} BOT vs ${against === 'demo' ? 'DEMO SQUADS' : 'OTHER BOTS'}: ` +
      `${pct(s.champions)} of runs reach ${GOAL} trophies, ${s.length.toFixed(1)} rounds on average`)
    console.log('round  runs   wins  draws  stars  stats   gear  merges  items    bought by tier        squad by tier')
    const share = (counts: number[]) => counts.map(n => (100 * n / (total(counts) || 1)).toFixed(0).padStart(3)).join('')
    s.rounds.forEach((r, round) => {
      if (!r || r.games < 10) return
      const bought = total(r.buys) + r.wares || 1
      console.log(String(round).padStart(4), String(r.games).padStart(6), pct(r.win / r.games), pct(r.draw / r.games),
        (r.stars / r.games).toFixed(2).padStart(6), (r.stats / r.games).toFixed(1).padStart(6), pct(r.gear / r.games).padStart(6),
        pct(r.merges / bought).padStart(7), pct(r.wares / bought).padStart(6), '  ', share(r.buys), '   ', share(r.slots))
    })
    console.log('stars, stats and gear are per unit; merges and items are shares of purchases; tiers are percentages')
    if (against === 'pool' && skill === 1) {
      ratings(s.pool, s.seen)
      wares(s.pool, s.used)
    }
  }
}

if (wanted('demo')) runs('demo')
if (wanted('pool')) runs('pool')
