import { test } from 'node:test'
import assert from 'node:assert/strict'
import { battleFor, newRun, OPENS, recruit, swap, validSave } from '../src/game.ts'
import { hadesUnitId, reviveUnitId } from '../src/unit-ids.ts'
import { formation } from '../src/scene/view.ts'
import { cards, ids, itemIds, items, makeUnit } from '../src/units.ts'
import { demoSquad, recordSquad, station, validSnapshot } from '../src/squads.ts'

test('renamed units retain saved offers, upgrades, opponents and Hades sources', () => {
  const run = { ...newRun(52), round: 7,
    shop: [{ id: 'SlimeGiant' }, null, { id: 'ShadowWolf' }, null], items: [null, null],
    squad: [{ ...makeUnit('Wolf', 2), id: 'ShadowWolf' }, null, null, null, null],
  }
  const opponent = { round: 7, squad: [{ ...makeUnit('Slime'), id: 'SlimeGiant' }] }
  const save = JSON.parse(JSON.stringify({ run, phase: 'battle', opponent }), reviveUnitId)
  assert.ok(validSave(save))
  assert.ok(validSnapshot(save.opponent))
  assert.deepEqual(save.run.shop, [{ id: 'Slime' }, null, { id: 'Wolf' }, null])
  assert.deepEqual(save.run.squad[0], makeUnit('Wolf', 2))
  assert.deepEqual(save.opponent.squad, [makeUnit('Slime')])
  assert.equal(hadesUnitId('Slime'), 'SlimeGiant')
  assert.equal(hadesUnitId('Wolf'), 'ShadowWolf')
  assert.equal(hadesUnitId('Toad'), 'Toad')
})

test('both sides follow the cards through gaps, pulls, defeats and copies', () => {
  const base = newRun(52)
  base.squad = [makeUnit('Footman'), makeUnit('Archer'), null, null, null]
  const me = swap(recruit(base, 1, 4), 1, 4)
  const opponent = newRun(10)
  opponent.squad = [makeUnit('Slime'), null, makeUnit('Toad'), null, makeUnit('Cleric')]
  const other = recordSquad(opponent)
  const { frames } = battleFor(me, other.squad)
  const names = (frame: number, team: number) => frames[frame].lines[team].map(u => u.id)
  assert.deepEqual(names(0,0), ['Footman','FireMage','Archer'])
  assert.deepEqual(names(0,1), ['Slime','Toad','Cleric'])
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
  run.round = 7
  run.squad = [{...makeUnit('Knight',3), health: 20}, null, makeUnit('Cleric',2),null,null]
  const saved = recordSquad(run)
  const shared = JSON.parse(JSON.stringify(saved))
  assert.ok(validSnapshot(shared))
  assert.deepEqual(shared.squad, saved.squad)
  const player = recruit(recruit(newRun(88), 0), 1)
  const battle = battleFor(player,shared.squad)
  assert.equal(battle.frames[0].lines[1][0].health, 20 + 2 * cards.Cleric.skill.amount)
  assert.equal(shared.squad[0].health, 20)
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
  const openings = new Set<string>()
  for (let seed = 0; seed < 16; seed++) {
    const { squad } = demoSquad(newRun(seed))
    openings.add(squad.map(u => u.id).join())
    const wins = teams.filter(team => battleFor(team, squad).outcome === 'win').length
    assert.ok(wins >= teams.length / 2, `Harsh opening for seed ${seed}`)
    assert.ok(wins < teams.length, `No contest from seed ${seed}`)
  }
  assert.equal(openings.size, 16)
})

test('a demo squad grows with the round, lines up and stays fixed on reroll', () => {
  const fielded = new Set<string>()
  const carried = new Set<string>()
  const strength: number[] = []
  for (let round=1;round<=14;round++) {
    let total = 0
    // Sixteen consecutive seeds meet all sixteen demo players in a round.
    for (let seed=0;seed<16;seed++) {
      const run = { ...newRun(seed), round }
      const demo = demoSquad(run)
      assert.equal(demo.round, round)
      assert.equal(demo.source, 'demo')
      assert.ok(validSnapshot(demo), `seed ${seed} round ${round}`)
      // Three offers a shop: a second-round squad may merge rather than fill.
      assert.ok(round === 1 ? demo.squad.length === 3 : demo.squad.length >= Math.min(5, round + 1), `seed ${seed} round ${round}`)
      // The first card of a new tier joins the round its tier opens.
      const opened = OPENS.indexOf(round) + 1
      if (opened) assert.ok(demo.squad.some(u => cards[u.id].tier === opened), `seed ${seed} round ${round}`)
      for (const u of demo.squad) {
        fielded.add(u.id)
        if (u.gear) carried.add(u.gear)
        total += u.attack + u.health
      }
      assert.deepEqual(demoSquad({...run, rolls:8}), demo)
      const places = demo.squad.map(u => station[cards[u.id].skill.kind])
      if (!['mentor', 'train'].includes(cards[demo.squad.at(-1)!.id].skill.kind))
        assert.deepEqual(places, places.toSorted((a, b) => a - b))
    }
    strength.push(total)
  }
  assert.deepEqual(strength, strength.toSorted((a, b) => a - b), 'The sixteen squads are stronger every round')
  assert.equal(new Set(strength).size, strength.length)
  assert.equal(fielded.size, ids.length, 'Between them the demo players field every card')
  assert.deepEqual([...carried].sort(), itemIds.filter(id => items[id].gear).sort(), 'and carry every piece of gear')
})
