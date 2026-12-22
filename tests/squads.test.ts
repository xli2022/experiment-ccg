import { test } from 'node:test'
import assert from 'node:assert/strict'
import { battleFor, newRun, recruit, swap } from '../src/game.ts'
import { formation } from '../src/scene/view.ts'
import { makeUnit } from '../src/units.ts'
import { demoSquad, recordSquad, validSnapshot } from '../src/squads.ts'

test('both sides follow the cards through gaps, pulls, defeats and copies', () => {
  const base = newRun(52)
  base.squad = [makeUnit('Footman'), makeUnit('Archer'), null, null, null]
  const me = swap(recruit(base, 0, 4), 1, 4)
  const opponent = newRun(10)
  opponent.squad = [makeUnit('SlimeGiant'), null, makeUnit('Toad'), null, makeUnit('Cleric')]
  const other = recordSquad(opponent)
  const { frames } = battleFor(me, other.squad)
  const names = (frame: number, team: number) => frames[frame].lines[team].map(u => u.id)
  assert.deepEqual(names(0,0), ['Footman','FireMage','Archer'])
  assert.deepEqual(names(0,1), ['SlimeGiant','Toad','Cleric'])
  assert.deepEqual(names(1,0), ['Archer','Footman','FireMage'])
  assert.ok(frames.some(frame => frame.lines[1].some(u => u.echo)))
  const beats = formation(frames)
  frames.forEach((frame, i) => {
    for (const line of frame.lines) {
      assert.deepEqual(line.map(u => beats[i].slots.get(u.key)), line.map((_,j) => j))
    }
  })
})

test('a shared squad preserves upgrades and training, with fresh stats for each matchup', () => {
  const run = newRun(21)
  run.round = 3
  run.squad = [{...makeUnit('Knight',3), health: 11}, null, makeUnit('Cleric',2),null,null]
  const saved = recordSquad(run)
  const shared = JSON.parse(JSON.stringify(saved))
  assert.ok(validSnapshot(shared))
  assert.deepEqual(shared.squad, saved.squad)
  const player = recruit(recruit(newRun(88), 0), 1)
  const battle = battleFor(player,shared.squad)
  assert.equal(battle.frames[0].lines[1][0].health, 13)
  assert.equal(shared.squad[0].health, 11)
  assert.deepEqual(battleFor(player,shared.squad), battle)
  assert.notDeepEqual(battleFor(swap(player,0,1),shared.squad), battle)
  run.squad[0]!.attack++
  assert.notEqual(run.squad[0]!.attack, saved.squad[0].attack)
})

test('squads reject unknown units, impossible stats, duplicates and oversized lineups', () => {
  const u = makeUnit('Footman')
  for (const squad of [[], [null], [u,u], [{...u,id:'Diana'}], [{...u,level:4}],
    [{...u,health:90}], [{...u,attack:1.5}], [{...u,health:NaN}], [{...u,extra:true}],
    [u,makeUnit('Archer'),makeUnit('Knight'),makeUnit('DragonPup'),makeUnit('Cleric'),makeUnit('Toad')]]) {
    assert.equal(validSnapshot({ round: 1, squad }), false)
  }
  for (const round of [null,0,-1,1.2,'3',10000]) assert.equal(validSnapshot({round,squad:[u]}),false)
})

test('each opening demo squad can be beaten with three purchases and no rerolls', () => {
  const shop = newRun(0)
  const offers = shop.shop.map((_, index) => index)
  const teams = []
  for (const a of offers) for (const b of offers) for (const c of offers) {
    if (a === b || b === c || a === c) continue
    teams.push(recruit(recruit(recruit(shop, a), b), c))
  }
  for (let seed = 0; seed < 8; seed++) {
    const { squad } = demoSquad(newRun(seed))
    assert.ok(teams.some(team => battleFor(team, squad).outcome === 'win'), `Unbeatable opening for seed ${seed}`)
  }
})

test('a demo squad follows the round and stays fixed on reroll', () => {
  for (let seed=0;seed<8;seed++) for (let round=1;round<=12;round++) {
    const run = { ...newRun(seed), round }
    const demo = demoSquad(run)
    assert.equal(demo.round, round)
    assert.equal(demo.source, 'demo')
    assert.ok(validSnapshot(demo))
    assert.equal(demo.squad.length, round === 1 ? 3 : 5)
    assert.equal(demo.squad.reduce((n, u) => n + u.level, 0), round === 1 ? 3 : Math.min(round + 4, 15))
    assert.deepEqual(demoSquad({...run, rolls:8}), demo)
  }
})
