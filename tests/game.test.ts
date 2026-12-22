import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { cards, ids, makeUnit, roster, skillText, type UnitId } from '../src/units.ts'
import {
  battleFor, canReroll, canSell, compact, freeze, GOLD, mergeIndex, newRun, nextRound,
  recruit, reroll, resumeShop, rival, score, sell, swap, validSave, type Run,
} from '../src/game.ts'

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

test('every new run opens with an empty squad, five offers and enough gold for three units', () => {
  for (const tutorial of [true, false]) {
    const run = newRun(52, tutorial)
    assert.deepEqual(run.squad, [null, null, null, null, null])
    assert.equal(run.shop.filter(Boolean).length, 5)
    assert.equal(run.gold, 10)
    assert.ok(validSave({ run, phase: 'shop' }))
    assert.ok(!validSave({ run, phase: 'battle' }))
    assert.ok(!validSave({ run, phase: 'result' }))
    const bought = recruit(run, 2)
    assert.equal(bought.squad[0]?.id, run.shop[2]?.id)
    assert.equal(resumeShop(bought), bought)
  }
})

test('only an untouched legacy starter pair is removed when reopening the shop', () => {
  const run = newRun(9)
  const legacy = { ...run, squad: [makeUnit('Footman'), makeUnit('Archer'), null, null, null] }
  assert.deepEqual(resumeShop(legacy), run)
  for (const saved of [swap(legacy, 0, 1), recruit(legacy, 0), freeze(legacy, 2), nextRound(legacy, 'win')])
    assert.equal(resumeShop(saved), saved)
})

test('recruitment, placement, movement and selling preserve the starting state', () => {
  const start = newRun(9)
  const bought = recruit(start, 0, 4)
  assert.equal(bought.gold, GOLD - 3)
  assert.equal(bought.squad[4]?.id, 'FireMage')
  assert.equal(bought.shop[0], null)
  assert.equal(recruit(bought, 0), bought)
  assert.equal(recruit(bought, 1, 4), bought)
  const moved = swap(bought, 4, 1)
  assert.equal(moved.squad[1]?.id, 'FireMage')
  assert.equal(moved.squad[4], null)
  const sold = sell(moved, 1)
  assert.equal(sold.gold, GOLD - 2)
  assert.deepEqual(compact(sold.squad), compact(start.squad))
  assert.deepEqual(start, newRun(9))
})

test('a full squad can still merge, preserves buffs, and caps at three stars', () => {
  const run = newRun(11)
  run.squad = ['Footman', 'Archer', 'Knight', 'Arclight', 'Mushroom'].map(id => makeUnit(id as UnitId))
  run.squad[0]!.health += 3
  assert.equal(recruit(run, 0), run)
  const match = (r: Run) => recruit({ ...r, shop: [{ id: 'Footman', frozen: false }, ...r.shop.slice(1)] }, 0)
  const first = match(run)
  const second = match(first)
  assert.equal(first.gold, 7)
  assert.deepEqual(first.squad[0], { id: 'Footman', attack: 4, health: 10, level: 2 })
  assert.deepEqual(second.squad[0], { id: 'Footman', attack: 6, health: 12, level: 3 })
  const third = match(second)
  assert.equal(third.gold, 1)
  assert.deepEqual(third.squad[0], { id: 'Footman', attack: 7, health: 13, level: 3 })
  assert.equal(mergeIndex(second, 'Footman'), 0)
  assert.equal(sell(second, 0).gold, 7)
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

test('a frozen item survives rerolls and thaws on the next round', () => {
  const run = recruit(newRun(7137), 0)
  const frozen = freeze(run, 3)
  const rolled = reroll(frozen)
  assert.deepEqual(frozen.shop[3], rolled.shop[3])
  assert.equal(rolled.gold, 6)
  assert.notDeepEqual(frozen.shop, rolled.shop)
  const all = freeze(rolled)
  assert.equal(reroll(all), all)
  assert.ok(freeze(all).shop.every(o => !o?.frozen))
  const next = nextRound(rolled, 'draw')
  assert.deepEqual(next.shop[3], run.shop[3])
  assert.equal(next.round, 2)
  assert.equal(next.gold, GOLD)
  assert.equal(next.wins, 0)
  assert.equal(next.lives, 3)
  assert.ok(next.shop.some(o => o && mergeIndex(next, o.id) >= 0))
  assert.deepEqual(rival(rolled), rival(run))
})

test('only training persists across rounds, even after replaying combat', () => {
  const run = newRun(7)
  run.squad = [makeUnit('Footman'), null, makeUnit('Cleric', 2), makeUnit('Treant'), null]
  const battle = battleFor(run)
  assert.equal(battle.frames[0].lines[0][0].health, 7)
  assert.deepEqual(battleFor(run), battle)
  assert.equal(run.squad[0]?.health, 5)
  const next = nextRound(run, battle.outcome)
  assert.equal(next.squad[0]?.health, 7)
  assert.equal(next.squad[1], null)
  assert.deepEqual(next.squad[2], run.squad[2])
})

test('victory and defeat are terminal, draws are neutral', () => {
  const run = { ...newRun(55), wins: 4, lives: 1 }
  assert.deepEqual(score(run, 'win'), { wins: 5, lives: 1, finished: true })
  assert.deepEqual(score(run, 'loss'), { wins: 4, lives: 0, finished: true })
  assert.deepEqual(score(run, 'draw'), { wins: 4, lives: 1, finished: false })
  assert.equal(nextRound(run, 'win'), run)
  assert.equal(nextRound(run, 'loss'), run)
})

test('only valid playable saves can resume', () => {
  const run = recruit(newRun(95), 0)
  assert.ok(validSave({ run, phase: 'shop' }))
  assert.ok(validSave({ run, phase: 'result' }))
  assert.ok(!validSave({ run: { ...run, gold: -1 }, phase: 'shop' }))
  assert.ok(!validSave({ run: { ...run, squad: Array(5).fill(null) }, phase: 'battle' }))
  assert.ok(!validSave({ run: { ...run, shop: Array(5).fill({ id: 'Unknown' }) }, phase: 'shop' }))
  assert.ok(!validSave({ run: { ...run, round: NaN }, phase: 'shop' }))
})

test('local saves reject duplicate cards and impossible permanent stats', () => {
  const run = recruit(newRun(95), 0)
  const unit = run.squad[0]!
  const valid = () => validSave({ run, phase: 'shop' })
  run.squad[1] = { ...unit }
  assert.equal(valid(), false)
  run.squad[1] = null
  run.squad[0] = { ...unit, health: 500 }
  assert.equal(valid(), false)
  run.squad[0] = unit
  run.shop[0] = run.shop[1]
  assert.equal(valid(), false)
  run.shop[0] = { id: unit.id, frozen: true }
  assert.equal(valid(), true)
  run.squad[1] = makeUnit('Cleric')
  assert.ok(validSave({ run: nextRound(run, 'draw'), phase: 'shop' }))
})
