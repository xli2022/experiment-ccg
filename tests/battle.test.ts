import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fight } from '../src/battle.ts'
import { ids, makeUnit, type UnitId } from '../src/units.ts'
import { newRun, rival } from '../src/game.ts'

const line = (...ids: UnitId[]) => ids.map(id => makeUnit(id))

test('two lethal opening shots resolve simultaneously without mutating the squad', () => {
  const a = line('Archer')
  const b = line('Archer')
  const result = fight(a, b)
  assert.equal(result.outcome, 'draw')
  assert.deepEqual(result.frames.map(f=>f.kind), ['ready', 'skill', 'finish'])
  assert.deepEqual(result.frames.at(-1)?.lines, [[], []])
  assert.deepEqual(a, line('Archer'))
  assert.deepEqual(b, line('Archer'))
})

test('a lethal pull resolves before opening buffs and shots on either side', () => {
  const attackers = [makeUnit('Toad', 2)]
  for (const defenders of [line('Footman', 'Archer'), line('Treant', 'Archer')]) {
    for (const [a, b] of [[attackers, defenders], [defenders, attackers]]) {
      const { frames } = fight(a, b)
      const victim = frames[1].lines.flat().find(u => u.id === 'Archer')!
      assert.equal(victim.health, 0)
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
    assert.deepEqual(row.filter(u => u.echo).map(u => u.health), [3, 3])
  }
})

test('only units that use an ability animate it and enter the skill log', () => {
  const { frames } = fight(line('DragonPup'), line('Treant'))
  const skills = frames.filter(f => f.kind === 'skill')
  assert.ok(skills.length)
  for (const frame of skills) assert.deepEqual(frame.active, [frames[0].lines[0][0].key])
})

test('the first clash blocks damage exactly once', () => {
  const result = fight(line('Footman'), line('Footman'))
  assert.equal(result.outcome, 'draw')
  assert.deepEqual(result.frames.filter(f=>f.kind==='clash').map(f=>f.lines[0][0].health), [5, 3, 1, -1])
})

test('retaliation and growth are simultaneous for both squads', () => {
  const team = line('Firespout', 'Necromancer')
  const result = fight(team, team)
  assert.equal(result.outcome, 'draw')
  const after = result.frames.find(f => f.kind === 'skill')!.lines
  assert.equal(after[0][0].health, 1)
  assert.equal(after[1][0].health, 1)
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
