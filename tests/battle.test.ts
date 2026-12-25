import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fight } from '../src/battle.ts'
import { cards, ids, itemIds, items, makeUnit, type ItemId, type Unit, type UnitId } from '../src/units.ts'
import { newRun, rival } from '../src/game.ts'

const line = (...ids: UnitId[]) => ids.map(id => makeUnit(id))
// Fixed stats keep a scenario's arithmetic independent of the card table.
const unit = (id: UnitId, attack: number, health: number, gear?: ItemId, level = 1): Unit =>
  ({ ...makeUnit(id, level), attack, health, ...(gear && { gear }) })
const amount = (id: UnitId) => cards[id].skill.amount

test('two lethal opening shots resolve simultaneously without mutating the squad', () => {
  const a = [unit('Archer', 5, 1)]
  const b = [unit('Archer', 5, 1)]
  const result = fight(a, b)
  assert.equal(result.outcome, 'draw')
  assert.deepEqual(result.frames.map(f=>f.kind), ['ready', 'skill', 'finish'])
  assert.deepEqual(result.frames.at(-1)?.lines, [[], []])
  assert.deepEqual(a, [unit('Archer', 5, 1)])
  assert.deepEqual(b, [unit('Archer', 5, 1)])
})

test('a lethal pull resolves before opening buffs and shots on either side', () => {
  const attackers = [makeUnit('Toad', 2)]
  for (const defenders of [line('Footman', 'Archer'), line('Treant', 'Archer')]) {
    for (const [a, b] of [[attackers, defenders], [defenders, attackers]]) {
      const { frames } = fight(a, b)
      const victim = frames[1].lines.flat().find(u => u.id === 'Archer')!
      assert.ok(victim.health <= 0)
      for (const frame of frames.slice(2)) {
        assert.ok(!frame.lines.flat().some(u => u.key === victim.key))
        assert.ok(!frame.strikes.some(s => s.from === victim.key || s.to === victim.key))
      }
    }
  }
})

test('copies from simultaneous pulls can receive buffs but have no abilities', () => {
  const team = [makeUnit('Toad', 2), ...line('Treant', 'SlimeGiant')]
  const { frames, outcome } = fight(team, team)
  assert.equal(outcome, 'draw')
  assert.equal(frames[1].strikes.length, 2)
  const clash = frames.find(f => f.kind === 'clash')!
  const opening = frames[frames.indexOf(clash) - 1]
  for (const row of opening.lines) {
    assert.deepEqual(row.filter(u => u.echo).map(u => u.health), [2, 2, 2])
  }
})

test('only units that use an ability animate it and enter the skill log', () => {
  // The Squirrel's ability belongs to the shop, so only the Succubus acts.
  const { frames } = fight([unit('Succubus', 3, 9)], [unit('Squirrel', 3, 6)])
  const skills = frames.filter(f => f.kind === 'skill')
  assert.ok(skills.length)
  for (const frame of skills) assert.deepEqual(frame.active, [frames[0].lines[0][0].key])
})

test('the first clash blocks damage exactly once', () => {
  const result = fight(line('Footman'), line('Footman'))
  assert.equal(result.outcome, 'draw')
  assert.deepEqual(result.frames.filter(f=>f.kind==='clash').map(f=>f.lines[0][0].health), [5, 3, 1, -1])
})

test('abilities grow with the level, and a medal counts as one level more', () => {
  const shot = (archer: Unit) => {
    const { frames } = fight([archer], [unit('Footman', 1, 40)])
    return 40 - frames.find(f => f.kind === 'skill')!.lines[1][0].health
  }
  const n = amount('Archer')
  assert.deepEqual([1, 2, 3].map(level => shot(makeUnit('Archer', level))), [n, 2 * n, 3 * n])
  assert.equal(shot({ ...makeUnit('Archer'), gear: 'Medal' }), 2 * n)
  assert.equal(shot({ ...makeUnit('Archer', 3), gear: 'Medal' }), 4 * n)
})

test('a whetstone adds clash damage and a buckler takes two off every hit', () => {
  const healths = (a: Unit, b: Unit) => fight([a], [b]).frames.filter(f => f.kind === 'clash').map(f => f.lines.map(l => l[0].health))
  assert.deepEqual(healths(unit('Knight', 3, 10, 'Whetstone'), unit('Knight', 3, 10))[0], [7, 5])
  assert.deepEqual(healths(unit('Knight', 3, 10, 'Buckler'), unit('Knight', 3, 10))[0], [9, 7])
  // A hit is never reduced below one, and a shot is a hit too.
  assert.deepEqual(healths(unit('Knight', 3, 10, 'Buckler'), unit('Knight', 1, 10))[0], [9, 7])
  const { frames } = fight([unit('Archer', 1, 1)], [unit('Knight', 1, 10, 'Buckler')])
  assert.equal(frames.find(f => f.kind === 'skill')!.lines[1][0].health, 10 - Math.max(1, amount('Archer') - 2))
})

test('an effigy leaves one copy and a powder keg answers a defeat', () => {
  const effigy = fight([unit('Knight', 1, 1, 'Effigy')], [unit('Knight', 2, 3)])
  const copy = effigy.frames.flatMap(f => f.lines[0]).find(u => u.echo)!
  assert.deepEqual([copy.attack, copy.health, copy.gear], [2, 2, undefined])
  // The copy trades blows but leaves nothing behind when it falls.
  assert.equal(effigy.outcome, 'draw')
  assert.equal(effigy.frames.flatMap(f => f.lines[0]).filter(u => u.echo && u.key !== copy.key).length, 0)
  const full = fight([unit('Knight', 1, 1, 'Effigy'), ...line('Knight', 'Knight', 'Knight', 'Knight')], [unit('Knight', 9, 99)])
  assert.ok(full.frames.some(f => f.lines[0].some(u => u.echo)), 'A fallen bearer makes its own room')
  const keg = fight([unit('Knight', 1, 1, 'PowderKeg')], [unit('Knight', 1, 5), unit('Knight', 1, 9)])
  const burst = keg.frames.find(f => f.notes.some(n => n.includes('powder keg')))!
  assert.deepEqual(burst.lines[1].map(u => u.health), [-1, 9])
  assert.equal(keg.outcome, 'loss')
  const both = fight([unit('Knight', 5, 1, 'PowderKeg')], [unit('Knight', 5, 1, 'PowderKeg')])
  assert.equal(both.outcome, 'draw')
})

test('a phoenix plume saves its bearer once and is never shown defeated', () => {
  const { frames, outcome } = fight([unit('Knight', 4, 3, 'Plume')], [unit('Knight', 9, 9)])
  const mine = frames.filter(f => f.kind === 'clash').map(f => f.lines[0][0]?.health)
  assert.deepEqual(mine, [1, -8])
  assert.ok(frames.some(f => f.notes.some(n => n.includes('plume'))))
  assert.equal(outcome, 'loss')
  // It also answers an opening shot, and both bearers of a mirror match rise together.
  const shot = fight([unit('Knight', 4, 1, 'Plume')], [unit('Archer', 1, 9)])
  assert.equal(shot.frames.find(f => f.kind === 'skill')!.lines[0][0].health, 1)
  const mirror = fight([unit('Knight', 9, 3, 'Plume')], [unit('Knight', 9, 3, 'Plume')])
  assert.deepEqual(mirror.frames.filter(f => f.kind === 'clash').map(f => f.lines.map(l => l[0]?.health)), [[1, 1], [-8, -8]])
  assert.equal(mirror.outcome, 'draw')
})

test('battle stats stop at the cap and every piece of gear works on either side', () => {
  const { frames } = fight([unit('Valkyrie', 49, 50), unit('Sphinx', 1, 1)], [unit('Footman', 1, 50)])
  assert.ok(frames.every(f => f.lines.flat().every(u => u.attack <= 50 && u.health <= 50)))
  for (const id of itemIds.filter(id => items[id].gear)) {
    const team = [unit('Knight', 4, 6, id), unit('Zombie', 2, 3)]
    assert.equal(fight(team, team).outcome, 'draw', id)
  }
})

test('retaliation and growth are simultaneous for both squads', () => {
  const team = [unit('Firespout', 5, 5), unit('Necromancer', 6, 20)]
  const result = fight(team, team)
  assert.equal(result.outcome, 'draw')
  const after = result.frames.find(f => f.kind === 'skill')!.lines
  for (const [necromancer] of after)
    assert.deepEqual([necromancer.attack, necromancer.health], [6 + amount('Necromancer'), 20 - amount('Firespout')])
})

test('battle copies have no ability, cannot exceed five slots and never recursively revive', () => {
  const team = line('SlimeGiant', 'Archer', 'Zombie', 'Cleric', 'Treant')
  const result = fight(team, [makeUnit('Slicebot', 3)])
  assert.ok(result.frames.some(f => f.lines[0].some(u => u.echo)))
  assert.ok(result.frames.every(f => f.lines.every(row => row.length <= 5)))
  assert.ok(result.frames.length < 25)
  const zombie = fight(line('Zombie'), [makeUnit('Slicebot', 3)])
  assert.equal(zombie.frames.filter(f => f.kind === 'clash').length, 2)
  assert.equal(zombie.outcome, 'loss')
})

test('every card can be used on either side and symmetric fights are draws', () => {
  for (const id of ids) {
    const team = [makeUnit(id, 2), makeUnit('Sentry'), makeUnit('Zombie')]
    const result = fight(team, team)
    assert.equal(result.outcome, 'draw', id)
    assert.ok(result.frames.length < 100, id)
  }
})

test('reversing sides preserves the outcome of varied multi-unit battles', () => {
  for (let seed = 0; seed < 300; seed++) {
    const a = rival({ ...newRun(seed * 311), round: seed % 7 + 1 })
    const b = rival({ ...newRun(seed * 53 + 3), round: (seed + 4) % 6 + 1 })
    const result = fight(a, b)
    const reverse = fight(b, a)
    assert.equal(reverse.outcome, { draw: 'draw', win: 'loss', loss: 'win' }[result.outcome], 'seed ' + seed)
    assert.ok(result.frames.every(f => f.lines.flat().every(u => u.attack > 0 && Number.isFinite(u.health))))
  }
})
