import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { CAP, cards, ids, itemIds, items, makeUnit, roster, skillText, type ItemId, type UnitId } from '../src/units.ts'
import {
  battleFor, canReroll, canSell, compact, freeze, GOAL, GOLD, itemSlots, LIVES, mergeIndex, newRun, nextRound, OPENS,
  recruit, reroll, rival, score, sell, shopMove, swap, tierAt, unitSlots, use, validSave, type Run,
} from '../src/game.ts'

// A run with a chosen squad, shop and items, and gold to spend.
function scene(squad: UnitId[], shop: UnitId[] = [], wares: ItemId[] = [], round = 1): Run {
  return {
    ...newRun(11), round, gold: 30,
    squad: [...squad.map(id => makeUnit(id)), ...Array(5 - squad.length).fill(null)],
    shop: shop.map(id => ({ id })),
    items: wares.map(id => ({ id })),
  }
}
const stats = (run: Run) => run.squad.map(u => u && [u.attack, u.health])
const base = (id: UnitId, attack = 0, health = attack) => [cards[id].attack + attack, cards[id].health + health]

test('the 48 regular cards have skills, labels and exactly one portrait each', () => {
  assert.equal(ids.length, 48)
  assert.deepEqual(readdirSync('public/units').sort(), ids.map(id => id + '.webp').sort())
  assert.deepEqual(Object.keys(cards).sort(), [...ids].sort())
  for (const id of ids) {
    assert.ok(roster[id].name)
    assert.ok(skillText(makeUnit(id)).length > 10)
  }
  assert.equal(ids.filter(id => ['Diana', 'Molten', 'Overseer', 'Thorne'].includes(id)).length, 0)
})

test('each faction has two cards in each of the six tiers, and a tier opens every two rounds', () => {
  for (const family of new Set(ids.map(id => roster[id].family))) {
    for (const tier of [1, 2, 3, 4, 5, 6])
      assert.equal(ids.filter(id => roster[id].family === family && cards[id].tier === tier).length, 2, `${family} tier ${tier}`)
  }
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 40].map(tierAt), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6])
  assert.deepEqual([1, 2, 3, 4, 5, 40].map(unitSlots), [3, 3, 3, 3, 4, 4])
  assert.deepEqual([1, 2, 3, 40].map(itemSlots), [1, 1, 2, 2])
})

test('the shop grows, stocks only open tiers and shows a new card the round a tier opens', () => {
  for (let seed = 0; seed < 40; seed++) {
    let run = newRun(seed * 7919, seed % 2 === 0)
    for (let round = 1; round <= 12; round++) {
      assert.equal(run.round, round)
      const newest = tierAt(round)
      const tiers = () => run.shop.map(o => cards[o!.id].tier)
      if (round > 1 && OPENS.includes(round)) assert.ok(tiers().some(tier => tier === newest), `seed ${seed} round ${round}`)
      for (let roll = 0; roll < 4; roll++) {
        assert.equal(run.shop.length, unitSlots(round))
        assert.equal(run.items.length, itemSlots(round))
        assert.ok(tiers().every(tier => tier <= newest), `seed ${seed} round ${round}`)
        assert.ok(run.items.every(o => items[o!.id].tier <= newest), `seed ${seed} round ${round}`)
        assert.equal(new Set(run.shop.map(o => o!.id)).size, run.shop.length)
        run = reroll(run)
      }
      run = recruit(recruit(run, 0), 1)
      assert.ok(validSave({ run, phase: 'shop' }))
      run = nextRound(run, 'draw')
    }
  }
  // With every offer frozen there is no slot for the new card, and the shop is kept.
  const held = freeze(nextRound(recruit(newRun(3), 0), 'draw'))
  const opened = nextRound(held, 'draw')
  assert.equal(opened.round, OPENS[1])
  assert.deepEqual(opened.shop.map(o => o?.id), held.shop.map(o => o?.id))
  assert.equal(opened.items[0]?.id, held.items[0]?.id)
  assert.equal(opened.items.length, 2)
})

test('every new run opens with an empty squad, three cards, an item and gold for three purchases', () => {
  for (const tutorial of [true, false]) {
    const run = newRun(52, tutorial)
    assert.deepEqual(run.squad, [null, null, null, null, null])
    assert.equal(run.shop.filter(Boolean).length, 3)
    assert.equal(run.items.filter(Boolean).length, 1)
    assert.equal(run.gold, 10)
    assert.ok(validSave({ run, phase: 'shop' }))
    assert.ok(!validSave({ run, phase: 'battle' }))
    assert.ok(!validSave({ run, phase: 'result' }))
    assert.equal(recruit(run, 2).squad[0]?.id, run.shop[2]?.id)
  }
  assert.deepEqual(newRun(52).shop.map(o => o?.id), ['Footman', 'FireMage', 'Alligator'])
  assert.deepEqual(newRun(52).items.map(o => o?.id), ['Rations'])
})

test('recruitment, placement, movement and selling preserve the starting state', () => {
  const start = newRun(9)
  const bought = recruit(start, 0, 4)
  assert.equal(bought.gold, GOLD - 3)
  assert.equal(bought.squad[4]?.id, 'Footman')
  assert.equal(bought.shop[0], null)
  assert.equal(recruit(bought, 0), bought)
  assert.equal(recruit(bought, 1, 4), bought)
  const moved = swap(bought, 4, 1)
  assert.equal(moved.squad[1]?.id, 'Footman')
  assert.equal(moved.squad[4], null)
  const sold = sell(moved, 1)
  assert.equal(sold.gold, GOLD - 2)
  assert.deepEqual(compact(sold.squad), compact(start.squad))
  assert.deepEqual(start, newRun(9))
})

test('copies merge for +1/+1, earn stars at three and six, and each star brings a card from the next tier', () => {
  const run = scene(['Footman', 'Archer', 'Knight', 'Arclight', 'Mushroom'], ['Footman', 'FireMage', 'Alligator'], ['Rations'])
  run.squad[0]!.health += 3
  assert.equal(recruit(run, 1), run)
  const match = (r: Run) => recruit({ ...r, shop: [{ id: 'Footman' }, ...r.shop.slice(1)] }, 0)
  const copies = [run]
  for (let i = 0; i < 6; i++) copies.push(match(copies[i]))
  const footman = copies.map(r => r.squad[0]!)
  const [attack, health] = base('Footman', 0, 3)
  assert.deepEqual(footman.map(u => u.level), [1, 1, 2, 2, 2, 3, 3])
  assert.deepEqual(footman.map(u => u.xp), [0, 1, 2, 3, 4, 5, 5])
  assert.deepEqual(footman.map(u => u.attack), [0, 1, 2, 3, 4, 5, 6].map(n => attack + n))
  assert.deepEqual(footman.map(u => u.health), [0, 1, 2, 3, 4, 5, 6].map(n => health + n))
  assert.equal(copies[1].gold, run.gold - 3)
  assert.equal(copies[1].shop[0], null)
  // The copy that earns a star is replaced by a card one tier above the shop's.
  for (const leveled of [copies[2], copies[5]]) {
    const prize = leveled.shop[0]!
    assert.equal(cards[prize.id].tier, 2)
    assert.equal(leveled.shopFrozen, false)
    assert.ok(!leveled.shop.slice(1).some(o => o?.id === prize.id))
    assert.ok(validSave({ run: { ...leveled, squad: [leveled.squad[0], null, null, null, null] }, phase: 'shop' }))
  }
  assert.equal(copies[3].shop[0], null)
  assert.equal(copies[6].shop[0], null)
  assert.equal(cards[match({ ...run, round: 11, squad: copies[1].squad }).shop[0]!.id].tier, 6)
  assert.equal(mergeIndex(copies[2], 'Footman'), 0)
  assert.equal(sell(copies[2], 0).gold, copies[2].gold + 2)
  assert.equal(sell(copies[5], 0).gold, copies[5].gold + 3)
})

test('cards with shop abilities act when recruited, leveled up or sold', () => {
  const notes: string[] = []
  // Beamdrone strengthens the ally ahead each time it is recruited.
  const drone = recruit(scene(['Footman'], ['Beamdrone']), 0, 1, notes)
  assert.deepEqual(stats(drone).slice(0, 2), [base('Footman', 1), base('Beamdrone')])
  assert.match(notes.join(' '), /Beamdrone gives Footman \+1\/\+1/)
  const again = recruit({ ...drone, shop: [{ id: 'Beamdrone' }] }, 0)
  assert.deepEqual(stats(again).slice(0, 2), [base('Footman', 2), base('Beamdrone', 1)])
  assert.deepEqual(stats(recruit(scene([], ['Beamdrone']), 0))[0], base('Beamdrone'))

  // Dragon Pup rewards its allies when it earns a star.
  let pup = scene(['DragonPup', 'Footman'], [])
  const feed = (r: Run) => recruit({ ...r, shop: [{ id: 'DragonPup' }] }, 0)
  pup = feed(pup)
  assert.deepEqual(stats(pup)[1], base('Footman'))
  pup = feed(pup)
  assert.deepEqual(stats(pup)[1], base('Footman', 1))
  pup = feed(feed(feed(pup)))
  assert.equal(pup.squad[0]!.level, 3)
  assert.deepEqual(stats(pup)[1], base('Footman', 3))
  assert.match(skillText(pup.squad[0]!), /no level left/)

  // Shadow Wolf grows with every other Monster recruited.
  const wolf = recruit(recruit(scene(['ShadowWolf'], ['Alligator', 'Footman']), 0), 1)
  assert.deepEqual(stats(wolf)[0], base('ShadowWolf', 1))
  const self = recruit(scene(['ShadowWolf'], ['ShadowWolf']), 0)
  assert.deepEqual(stats(self)[0], base('ShadowWolf', 1))

  // Burstbot leaves health behind and the Reaper feeds on every sale.
  const sold = sell(scene(['Burstbot', 'Footman', 'Reaper']), 0, notes)
  assert.deepEqual(stats(sold).slice(0, 3), [null, base('Footman', 0, 1), base('Reaper', 2, 3)])
  assert.equal(sold.gold, 31)
  assert.deepEqual(stats(sell(scene(['Footman', 'Reaper']), 1)).slice(0, 2), [base('Footman'), null])

  // The Squirrel adds to the next round's gold.
  const income = scene(['Squirrel', 'Footman'])
  assert.equal(nextRound(income, 'draw').gold, GOLD + 1)
  income.squad[0] = makeUnit('Squirrel', 3)
  assert.equal(nextRound(income, 'draw').gold, GOLD + 3)
})

test('supplies are permanent, gear is carried one piece at a time and both cost a purchase', () => {
  const run = scene(['Footman', 'Archer', 'Fixomatic'], [], ['Rations', 'Whetstone'], 3)
  const notes: string[] = []
  const fed = use(run, 0, 1)
  assert.deepEqual(stats(fed)[1], base('Archer', 2))
  assert.equal(fed.gold, run.gold - 3)
  assert.deepEqual(fed.items, [null, run.items[1]])
  const armed = use(fed, 1, 0, notes)
  assert.equal(armed.squad[0]!.gear, 'Whetstone')
  assert.deepEqual(stats(armed)[0], base('Footman', 1))
  assert.match(notes.join(' '), /Fix-o-matic adds \+1\/\+1/)
  assert.ok(validSave({ run: { ...armed, shop: [null, null, null] }, phase: 'shop' }))
  // Nothing is spent on an empty slot, a missing target, a repeat or an empty purse.
  const poor = { ...run, gold: 2 }
  assert.equal(use(run, 0, 4), run)
  assert.equal(use(run, 0), run)
  assert.equal(use(fed, 0, 1), fed)
  assert.equal(use(poor, 0, 0), poor)
  const again = { ...armed, items: [{ id: 'Whetstone' as const }, { id: 'Buckler' as const }] }
  assert.equal(use(again, 0, 0), again)
  assert.equal(use(again, 1, 0).squad[0]!.gear, 'Buckler')
  // A banquet serves the whole squad without choosing a unit.
  const feast = use({ ...scene(['Footman', 'Archer']), items: [{ id: 'Banquet' }] }, 0)
  assert.deepEqual(stats(feast).slice(0, 2), [base('Footman', 1), base('Archer', 1)])
  assert.deepEqual(shopMove(run, ['use', 0, 1]), fed)
  // Gear the shop has not offered yet cannot be saved or submitted.
  assert.ok(!validSave({ run: { ...armed, round: 2, shop: [null, null, null], items: [null] }, phase: 'shop' }))
  for (const id of itemIds) assert.ok(items[id].gear || items[id].boost, id)
})

test('invalid destination slots never consume a card, gold or a squad member', () => {
  const run = newRun(1)
  const filled = recruit(run, 0)
  for (const slot of [-1, 5, 1.5, NaN]) {
    assert.equal(recruit(run, 0, slot), run)
    assert.equal(swap(filled, 0, slot), filled)
  }
})

test('gold never goes negative and selling cannot leave the player stranded', () => {
  const start = newRun(101)
  let run = start
  for (let i = 0; i < 15; i++) run = reroll(run)
  assert.equal(run.gold, 3)
  assert.equal(canReroll(run), false)
  assert.equal(compact(recruit(run, 0).squad).length, 1)
  run = recruit(recruit(start, 0), 1)
  for (let i = 0; i < 15; i++) run = reroll(run)
  assert.equal(run.gold, 0)
  assert.equal(run, recruit(run, 2))
  const last = sell(run, 0)
  assert.equal(canSell(last, 1), false)
  assert.equal(sell(last, 1), last)
  const empty = sell({ ...last, gold: 2 }, 1)
  assert.equal(empty.gold, 3)
  assert.equal(canReroll(empty), false)
  assert.equal(reroll(empty), empty)
  assert.equal(compact(recruit(empty, 0).squad).length, 1)
})

test('one toggle freezes or thaws every card and item, including refills', () => {
  const run = newRun(7137)
  const held = shopMove(run, ['freeze'])
  assert.deepEqual(held, { ...run, shopFrozen: true })
  assert.equal(reroll(held), held)
  assert.deepEqual(shopMove(held, ['freeze']), run)
  const bought = recruit(held, 0)
  assert.ok(bought.shopFrozen && canReroll(bought))
  const rolled = reroll(bought)
  assert.equal(rolled.gold, 6)
  assert.ok(rolled.shop[0])
  assert.deepEqual(rolled.shop.slice(1), run.shop.slice(1))
  assert.deepEqual(rolled.items, run.items)
  assert.ok(rolled.shopFrozen && !canReroll(rolled))
  assert.ok(validSave({ run: rolled, phase: 'shop' }))
  const next = nextRound(rolled, 'draw')
  assert.deepEqual(next.shop, rolled.shop)
  assert.deepEqual(next.items, rolled.items)
  assert.ok(!next.shopFrozen && canReroll(next))
  assert.equal(next.round, 2)
  assert.equal(next.gold, GOLD)
  assert.equal(next.wins, 0)
  assert.equal(next.lives, LIVES)
  assert.deepEqual(rival(rolled), rival(run))
})

test('a frozen shop keeps level-up rewards and thaws when sold out', () => {
  const run = scene(['Footman'], ['Footman'], ['Rations'])
  run.squad[0]!.xp = 1
  const promoted = recruit(freeze(run), 0)
  assert.equal(cards[promoted.shop[0]!.id].tier, 2)
  assert.equal(reroll(promoted), promoted)
  assert.equal(nextRound(promoted, 'draw').shop[0]?.id, promoted.shop[0]?.id)
  const last = recruit(promoted, 0)
  assert.ok(last.shopFrozen)
  const empty = use(last, 0, 0)
  assert.equal(empty.shopFrozen, false)
  assert.equal(freeze(empty), empty)
  assert.ok(canReroll(empty))
})

test('only training persists across rounds, even after replaying combat', () => {
  const run = newRun(7)
  run.squad = [makeUnit('Footman'), null, makeUnit('Cleric', 2), makeUnit('Knight'), makeUnit('Treant')]
  const [cleric, knight, treant] = [run.squad[2]!, run.squad[3]!, run.squad[4]!]
  const trained = cards.Footman.health + 2 * cards.Cleric.skill.amount + cards.Treant.skill.amount
  const battle = battleFor(run)
  assert.equal(battle.frames[0].lines[0][0].health, trained)
  assert.deepEqual(battleFor(run), battle)
  assert.equal(run.squad[0]?.health, cards.Footman.health)
  const next = nextRound(run, battle.outcome)
  assert.equal(next.squad[0]?.health, trained)
  assert.equal(next.squad[1], null)
  assert.deepEqual(next.squad[2], { ...cleric, health: cleric.health + 1 })
  assert.deepEqual(next.squad[3], { ...knight, health: knight.health + 1 })
  const drilled = cards.Knight.skill.amount
  assert.deepEqual(next.squad[4], { ...treant, attack: treant.attack + drilled, health: treant.health + drilled })
  assert.equal(next.squad[0]?.attack, cards.Footman.attack + 2 * cards.Cleric.skill.amount)
})

test('victory and defeat are terminal, draws are neutral', () => {
  const run = { ...newRun(55), wins: GOAL - 1, lives: 1 }
  assert.deepEqual(score(run, 'win'), { wins: GOAL, lives: 1, finished: true })
  assert.deepEqual(score(run, 'loss'), { wins: GOAL - 1, lives: 0, finished: true })
  assert.deepEqual(score(run, 'draw'), { wins: GOAL - 1, lives: 1, finished: false })
  assert.equal(nextRound(run, 'win'), run)
  assert.equal(nextRound(run, 'loss'), run)
})

test('only valid playable saves can resume', () => {
  const run = recruit(newRun(95), 0)
  assert.ok(validSave({ run, phase: 'shop' }))
  assert.ok(validSave({ run, phase: 'result' }))
  assert.ok(!validSave({ run: { ...run, gold: -1 }, phase: 'shop' }))
  assert.ok(!validSave({ run: { ...run, shopFrozen: 1 as unknown as boolean }, phase: 'shop' }))
  const partial = { ...run, items: [{ id: 'Rations' as const, frozen: true }] }
  assert.ok(!validSave({ run: partial, phase: 'shop' }))
  assert.ok(!validSave({ run: { ...run, squad: Array(5).fill(null) }, phase: 'battle' }))
  assert.ok(!validSave({ run: { ...run, shop: Array(3).fill({ id: 'Unknown' }) }, phase: 'shop' }))
  assert.ok(!validSave({ run: { ...run, shop: [...run.shop, null] }, phase: 'shop' }))
  assert.ok(!validSave({ run: { ...run, items: [] }, phase: 'shop' }))
  assert.ok(!validSave({ run: { ...run, items: [{ id: 'Whetstone' }] }, phase: 'shop' }))
  assert.ok(!validSave({ run: { ...run, round: NaN }, phase: 'shop' }))
  assert.ok(!validSave({ run: { ...run, lives: LIVES + 1 }, phase: 'shop' }))
  // A save from before the shop sold items no longer fits.
  const { items: _, ...old } = run
  assert.ok(!validSave({ run: old as Run, phase: 'shop' }))
})

test('local saves reject duplicate cards and impossible permanent stats', () => {
  const run = recruit(newRun(95), 0)
  const unit = run.squad[0]!
  const valid = () => validSave({ run, phase: 'shop' })
  run.squad[1] = { ...unit }
  assert.equal(valid(), false)
  run.squad[1] = null
  for (const forged of [
    { ...unit, health: CAP + 1 }, { ...unit, attack: unit.attack - 1 }, { ...unit, xp: 1 }, { ...unit, level: 2 },
    { ...unit, xp: 2, level: 2 }, { ...unit, gear: 'Sword' }, { ...unit, gear: 'Rations' }, { ...unit, gear: 'Whetstone' },
    { id: unit.id, level: 1, attack: unit.attack, health: unit.health },
  ]) {
    run.squad[0] = forged as typeof unit
    assert.equal(valid(), false, JSON.stringify(forged))
  }
  for (const earned of [{ ...unit, health: CAP, attack: CAP }, { ...unit, gear: 'Effigy' as const }, makeUnit(unit.id, 3)]) {
    run.squad[0] = earned
    assert.equal(valid(), true, JSON.stringify(earned))
  }
  run.squad[0] = unit
  run.shop[0] = run.shop[1]
  assert.equal(valid(), false)
  run.shop[0] = { id: unit.id }
  assert.equal(valid(), true)
  // A level-up can bring a card one tier early, and no earlier than that.
  run.squad[1] = makeUnit('Cleric')
  assert.equal(valid(), true)
  run.squad[1] = makeUnit('Archer')
  assert.equal(valid(), false)
  assert.equal(validSave({ run: { ...run, round: 2 }, phase: 'shop' }), false)
  const later = nextRound({ ...run, round: OPENS[1] - 1, squad: [unit, makeUnit('Cleric'), makeUnit('Archer'), null, null] }, 'draw')
  assert.equal(later.squad[0]!.health, unit.health + 1)
  assert.ok(validSave({ run: later, phase: 'shop' }))
  run.squad[1] = null
  run.shop[1] = { id: 'Cleric' }
  assert.equal(valid(), true)
  run.shop[1] = { id: 'Archer' }
  assert.equal(valid(), false)
})
