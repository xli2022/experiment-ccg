import { test } from 'node:test'
import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { fight } from '../src/battle.ts'
import { ids, makeUnit, type Unit } from '../src/units.ts'
import { combatCues } from '../src/scene/sounds.ts'
import sounds from '../src/unit-sounds.json' with { type: 'json' }
import { voices } from '../src/audio.ts'

test('all cards have a ready sound, including mobile Sentry and the Undead', () => {
  for (const id of ids) {
    const ready = voices[id].ready
    assert.match(ready.file, /_ready\.mp3$/, id)
    assert.ok(ready.volume > 0 && ready.volume <= 1)
    assert.ok(statSync('public/audio/' + ready.file).size > 0)
  }
  assert.equal(voices.Sentry.ready.file, 'sentry_ready.mp3')
  assert.equal(voices.BoneArcher.ready.file, 'archer_ready.mp3')
})

function events(allies: Unit[], enemies: Unit[]) {
  const { frames } = fight(allies, enemies)
  const names = (clips: {file:string}[]) => clips.map(c => c.file)
  return frames.map((frame, index) => {
    const { start, impact } = combatCues(frame, frames[index - 1])
    return { start: names(start), impact: names(impact) }
  })
}

test('all regular units can attack and die with staged Hades sounds', () => {
  for (const sound of Object.values(sounds)) for (const clip of Object.values(sound)) {
    if (!clip) continue
    assert.ok(clip.seconds > 0 && clip.volume > 0 && clip.volume <= 1)
    assert.ok(statSync('public/audio/' + clip.file).size > 0)
  }
  for (const id of ids) {
    const { frames } = fight([makeUnit(id)], [makeUnit('Knight')])
    const ready = frames[0]
    const unit = ready.lines[0][0]
    const strike = { from: unit.key, to: ready.lines[1][0].key }
    const { start, impact } = combatCues({
      ...ready, kind: 'clash', strikes: [strike], lines: [[{ ...unit, health: 0 }], ready.lines[1]],
    }, ready)
    assert.equal(start.length, 1)
    assert.match(start[0].file, /_attack\.mp3$/, id)
    const deaths = impact.filter(c => c.file.endsWith('_die.mp3'))
    assert.equal(deaths.length, 1, id)
    const voice = sounds[id as keyof typeof sounds]
    if (voice) {
      assert.equal(start[0].file, voice.attack.file)
      assert.equal(deaths[0].file, voice.die.file)
    }
  }
})

test('the deployed Sentry fires the fixed weapon and uses the original Sentry death', () => {
  const cues = events([makeUnit('Sentry')], [makeUnit('Knight', 3)])
  assert.deepEqual(cues[1].start, ['sentry_fixed_attack.mp3','knight_attack.mp3'])
  assert.ok(cues[1].impact.includes('sentry_die.mp3'))
})

test('a volley launches once per weapon and simultaneous defeats play both deaths', () => {
  // One health each: the Archer's shot fells the Firespout, whose blast answers both.
  const frail = (unit: Unit) => ({ ...unit, health: 1 })
  const targets = [makeUnit('IceMage'), makeUnit('Archer', 2)].map(frail)
  const cues = events([frail(makeUnit('Firespout', 3))], targets)
  assert.deepEqual(cues[2].start, ['archer_attack.mp3'])
  assert.ok(cues[2].impact.includes('firespout_die.mp3'))
  assert.deepEqual(cues[3].impact, ['ice_mage_die.mp3','archer_die.mp3'])
  const volley = events([makeUnit('FireDragon')], [makeUnit('Zombie'), makeUnit('Footman')])
  assert.equal(volley[1].start.filter(f => f === 'fire_dragon_attack.mp3').length, 1)
})

test('a corpse carried into a buff frame stays silent and identical sounds do not stack', () => {
  const cues = events([makeUnit('Valkyrie',2)], [makeUnit('FireMage')])
  assert.ok(cues[1].impact.includes('fire_mage_die.mp3'))
  assert.deepEqual(cues[2].impact, [])
  const mirror = events([makeUnit('BoneArcher')], [makeUnit('Archer')])
  assert.deepEqual(mirror[1].start, ['archer_attack.mp3'])
  assert.deepEqual(mirror[1].impact, ['archer_hit.mp3', 'archer_die.mp3'])
})
