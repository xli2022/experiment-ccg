import roster from './roster.json' with { type: 'json' }

export type UnitId = keyof typeof roster
export type Unit = { id: UnitId; level: number; attack: number; health: number }
export const ids = Object.keys(roster) as UnitId[]
export { roster }

const targets = {
  front: 'the lead enemy', back: 'the last enemy', firstTwo: 'the first two enemies',
  firstThree: 'the first three enemies', ends: 'the first and last enemies',
  strongest: 'the enemy with the most attack', healthiest: 'the healthiest enemy',
  all: 'all enemies', second: 'the second enemy',
}
type Target = keyof typeof targets
export type Skill =
  | { kind: 'shot' | 'weaken' | 'blast' | 'pierce'; amount: number; target: Target }
  | { kind: 'guard' | 'charge' | 'growth' | 'rage' | 'drain' | 'devour'
          | 'protect' | 'mentor' | 'fortify' | 'inspire' | 'rally' | 'pull'
          | 'curse' | 'leech' | 'vengeance' | 'train'; amount: number }
  | { kind: 'return'; amount: number; count: number }

const shot = (target: Target, amount: number): Skill => ({ kind: 'shot', target, amount })
const weaken = (target: Target, amount: number): Skill => ({ kind: 'weaken', target, amount })
const blast = (target: Target, amount: number): Skill => ({ kind: 'blast', target, amount })
const pierce = (target: Target, amount: number): Skill => ({ kind: 'pierce', target, amount })
const revive = (count: number, amount: number): Skill => ({ kind: 'return', count, amount })

// Attack, health and skill values are tuned for the five-slot battler.
function card(attack: number, health: number, skill: Skill) {
  return { attack, health, skill }
}

export const cards: Record<UnitId, ReturnType<typeof card>> = {
  Footman:       card(2, 5, { kind: 'guard', amount: 2 }),
  Archer:        card(3, 2, shot('back', 2)),
  Boomerang:     card(3, 3, shot('ends', 1)),
  DarkMage:      card(4, 2, weaken('front', 3)),
  IceMage:       card(2, 3, weaken('firstTwo', 2)),
  Valkyrie:      card(3, 4, { kind: 'rage', amount: 2 }),
  Blunderbuss:   card(2, 3, shot('firstThree', 1)),
  Cleric:        card(2, 3, { kind: 'train', amount: 1 }),
  Knight:        card(2, 5, { kind: 'charge', amount: 2 }),
  GriffinRider:  card(4, 2, shot('strongest', 2)),
  FireMage:      card(4, 2, pierce('second', 2)),
  Sniper:        card(3, 1, shot('healthiest', 4)),

  Boomwalker:    card(1, 2, blast('firstTwo', 3)),
  Burstbot:      card(2, 3, pierce('front', 2)),
  Slicebot:      card(4, 2, { kind: 'charge', amount: 3 }),
  Firespout:     card(3, 3, blast('firstTwo', 2)),
  Sentry:        card(3, 2, { kind: 'vengeance', amount: 1 }),
  Beamdrone:     card(2, 4, { kind: 'growth', amount: 2 }),
  Arclight:      card(1, 2, shot('firstThree', 2)),
  Fixomatic:     card(1, 3, { kind: 'protect', amount: 2 }),
  Plasmodrone:   card(2, 2, shot('all', 1)),
  Piercebot:     card(2, 4, pierce('second', 3)),
  DarkGolem:     card(2, 6, { kind: 'curse', amount: 1 }),
  IceGolem:      card(1, 6, weaken('front', 3)),

  Alligator:     card(3, 3, pierce('front', 1)),
  Squirrel:      card(2, 3, shot('firstTwo', 2)),
  ShadowWolf:    card(3, 3, { kind: 'charge', amount: 3 }),
  DragonPup:     card(2, 4, { kind: 'growth', amount: 1 }),
  Infector:      card(3, 3, { kind: 'devour', amount: 2 }),
  Mushroom:      card(2, 4, { kind: 'rally', amount: 2 }),
  Toad:          card(3, 4, { kind: 'pull', amount: 1 }),
  Spider:        card(3, 3, weaken('strongest', 3)),
  SlimeGiant:    card(2, 2, revive(2, 2)),
  Treant:        card(1, 4, { kind: 'fortify', amount: 1 }),
  FireDragon:    card(3, 3, pierce('firstTwo', 1)),
  IceDragon:     card(2, 3, weaken('firstThree', 1)),

  Zombie:         card(2, 3, revive(1, 2)),
  BoneArcher:     card(3, 2, shot('ends', 2)),
  Succubus:       card(3, 3, { kind: 'drain', amount: 2 }),
  FallenMage:     card(3, 2, blast('all', 1)),
  Soulfire:       card(2, 4, blast('front', 3)),
  Reaper:         card(4, 2, { kind: 'devour', amount: 3 }),
  Necromancer:    card(2, 2, { kind: 'leech', amount: 1 }),
  DeathKnight:    card(3, 4, { kind: 'charge', amount: 2 }),
  Banshee:        card(3, 2, { kind: 'inspire', amount: 2 }),
  Sphinx:         card(2, 4, { kind: 'mentor', amount: 2 }),
  SkeletalDragon: card(3, 2, revive(2, 1)),
  FrostLich:      card(2, 2, weaken('all', 1)),
}

export function makeUnit(id: UnitId, level = 1): Unit {
  const { attack, health } = cards[id]
  const boost = (level - 1) * 2
  return { id, level, attack: attack + boost, health: health + boost }
}

export function skillText(unit: Unit): string {
  const skill = cards[unit.id].skill
  const n = unit.level * skill.amount
  switch (skill.kind) {
    case 'shot': return `At battle start, deal ${n} damage to ${targets[skill.target]}.`
    case 'weaken': return `At battle start, reduce the attack of ${targets[skill.target]} by ${n} (minimum 1).`
    case 'blast': return `On defeat, deal ${n} damage to ${targets[skill.target]}.`
    case 'pierce': return `On each clash, deal ${n} extra damage to ${targets[skill.target]}.`
    case 'return': return `On defeat, leave behind up to ${skill.count} ${n}/${n} ${skill.count === 1 ? 'copy' : 'copies'} without abilities.`
    case 'guard': return `Block up to ${n} damage in the first clash.`
    case 'charge': return `Deal ${n} extra damage in the first clash.`
    case 'rage': return `After surviving a clash, gain ${n} attack.`
    case 'drain': return `After surviving a clash, gain ${n} health.`
    case 'growth': return `After surviving a clash, gain +${n}/+${n}.`
    case 'devour': return `When this unit wins a clash, gain +${n}/+${n}.`
    case 'protect': return `At battle start, give both adjacent allies +${n} health.`
    case 'mentor': return `At battle start, give the ally directly ahead +${n}/+${n}.`
    case 'fortify': return `At battle start, give all other allies +${n} health.`
    case 'inspire': return `At battle start, give both adjacent allies +${n} attack.`
    case 'rally': return `On defeat, give the next ally in line +${n}/+${n}.`
    case 'pull': return `At battle start, pull the last enemy to the front and deal ${n} damage to it.`
    case 'curse': return `After surviving a clash, reduce the lead enemy’s attack by ${n} (minimum 1).`
    case 'leech': return `Gain +${n}/+${n} for each ally defeated.`
    case 'vengeance': return `Deal ${n} damage to the lead enemy for each ally defeated.`
    case 'train': return `Before each battle, permanently give the ally directly ahead +${n} health.`
  }
}
