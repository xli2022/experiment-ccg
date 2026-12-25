import roster from './roster.json' with { type: 'json' }

export type UnitId = keyof typeof roster
export type ItemId = 'Rations' | 'Effigy' | 'Whetstone' | 'Buckler' | 'Elixir' | 'PowderKeg' | 'Medal' | 'Banquet' | 'Plume'
export type Unit = { id: UnitId; level: number; xp: number; attack: number; health: number; gear?: ItemId }
export const ids = Object.keys(roster) as UnitId[]
export { roster }

// Attack and health stop here, in the shop and in battle.
export const CAP = 50
export const TIERS = 6
// Copies merged into a card: two reach level two and five reach level three.
export const XP = [0, 2, 5]
export const levelOf = (xp: number) => XP.findLastIndex(need => xp >= need) + 1

const targets = {
  front: 'the lead enemy', back: 'the last enemy', firstTwo: 'the first two enemies',
  firstThree: 'the first three enemies', ends: 'the first and last enemies',
  strongest: 'the enemy with the most attack', healthiest: 'the healthiest enemy',
  all: 'all enemies', second: 'the second enemy',
}
type Target = keyof typeof targets
// The first two groups act in battle. The last group acts in the shop, where
// its gifts are permanent.
export type Skill =
  | { kind: 'shot' | 'weaken' | 'blast' | 'pierce'; amount: number; target: Target }
  | { kind: 'guard' | 'charge' | 'growth' | 'rage' | 'drain' | 'devour'
          | 'protect' | 'mentor' | 'fortify' | 'inspire' | 'rally' | 'pull'
          | 'curse' | 'leech' | 'vengeance'; amount: number }
  | { kind: 'return'; amount: number; count: number }
  | { kind: 'train' | 'drill' | 'nurture' | 'muster' | 'salvage' | 'tithe'
          | 'veteran' | 'pack' | 'outfit' | 'mourn'; amount: number }

const shot = (target: Target, amount: number): Skill => ({ kind: 'shot', target, amount })
const weaken = (target: Target, amount: number): Skill => ({ kind: 'weaken', target, amount })
const blast = (target: Target, amount: number): Skill => ({ kind: 'blast', target, amount })
const pierce = (target: Target, amount: number): Skill => ({ kind: 'pierce', target, amount })
const revive = (count: number, amount: number): Skill => ({ kind: 'return', count, amount })

// A new tier of eight cards, two per faction, joins the shop every two rounds.
// Each is stronger for the same price than the one before. Attack, health and
// skill values are tuned for the five-slot battler.
export type Tier = 1 | 2 | 3 | 4 | 5 | 6
function card(tier: Tier, attack: number, health: number, skill: Skill) {
  return { tier, attack, health, skill }
}

export const cards: Record<UnitId, ReturnType<typeof card>> = {
  Footman:       card(1, 2, 5, { kind: 'guard', amount: 3 }),
  FireMage:      card(1, 3, 3, pierce('second', 2)),
  Cleric:        card(2, 2, 5, { kind: 'train', amount: 1 }),
  DarkMage:      card(2, 4, 4, weaken('front', 3)),
  Valkyrie:      card(3, 4, 7, { kind: 'rage', amount: 3 }),
  Archer:        card(3, 5, 5, shot('back', 4)),
  Knight:        card(4, 5, 8, { kind: 'drill', amount: 1 }),
  Boomerang:     card(4, 5, 6, shot('ends', 4)),
  IceMage:       card(5, 6, 8, weaken('firstTwo', 4)),
  Blunderbuss:   card(5, 6, 7, shot('firstThree', 4)),
  GriffinRider:  card(6, 8, 9, shot('strongest', 8)),
  Sniper:        card(6, 8, 8, shot('healthiest', 9)),

  Beamdrone:     card(1, 1, 4, { kind: 'muster', amount: 1 }),
  Boomwalker:    card(1, 2, 2, blast('front', 4)),
  Burstbot:      card(2, 3, 5, { kind: 'salvage', amount: 1 }),
  Arclight:      card(2, 3, 4, shot('firstThree', 1)),
  Fixomatic:     card(3, 3, 6, { kind: 'outfit', amount: 1 }),
  Piercebot:     card(3, 4, 6, pierce('second', 3)),
  Slicebot:      card(4, 8, 7, { kind: 'charge', amount: 5 }),
  Firespout:     card(4, 5, 5, blast('firstTwo', 4)),
  Sentry:        card(5, 7, 7, { kind: 'vengeance', amount: 2 }),
  IceGolem:      card(5, 6, 11, weaken('front', 5)),
  Plasmodrone:   card(6, 7, 9, shot('all', 3)),
  DarkGolem:     card(6, 10, 14, { kind: 'curse', amount: 5 }),

  Alligator:     card(1, 3, 4, pierce('front', 2)),
  DragonPup:     card(1, 3, 5, { kind: 'veteran', amount: 1 }),
  Squirrel:      card(2, 3, 5, { kind: 'tithe', amount: 1 }),
  Wolf:          card(2, 3, 4, { kind: 'pack', amount: 1 }),
  Mushroom:      card(3, 3, 5, { kind: 'rally', amount: 3 }),
  Toad:          card(3, 5, 5, { kind: 'pull', amount: 3 }),
  Spider:        card(4, 5, 7, weaken('strongest', 4)),
  Slime:         card(4, 5, 5, revive(3, 2)),
  Treant:        card(5, 4, 10, { kind: 'nurture', amount: 1 }),
  Infector:      card(5, 8, 10, { kind: 'devour', amount: 4 }),
  FireDragon:    card(6, 9, 10, pierce('firstTwo', 5)),
  IceDragon:     card(6, 7, 10, weaken('firstThree', 4)),

  Zombie:         card(1, 2, 3, revive(1, 2)),
  BoneArcher:     card(1, 2, 1, shot('ends', 2)),
  Succubus:       card(2, 3, 5, { kind: 'drain', amount: 2 }),
  Soulfire:       card(2, 3, 4, blast('front', 3)),
  Reaper:         card(3, 4, 5, { kind: 'mourn', amount: 2 }),
  Sphinx:         card(3, 3, 5, { kind: 'mentor', amount: 2 }),
  DeathKnight:    card(4, 7, 7, { kind: 'charge', amount: 4 }),
  Banshee:        card(4, 5, 6, { kind: 'inspire', amount: 3 }),
  Necromancer:    card(5, 6, 9, { kind: 'leech', amount: 3 }),
  FallenMage:     card(5, 6, 7, blast('all', 3)),
  SkeletalDragon: card(6, 8, 8, revive(2, 4)),
  FrostLich:      card(6, 6, 9, weaken('all', 3)),
}

// Items cost the same as a card. Supplies are spent at once. A unit carries
// one piece of gear, and new gear replaces the old.
type Item = { name: string; tier: Tier; text: string; gear?: true; squad?: true; boost?: number }
export const items: Record<ItemId, Item> = {
  Rations:   { name: 'Rations', tier: 1, boost: 1, text: 'Permanently give a unit +1/+1.' },
  Effigy:    { name: 'Effigy', tier: 1, gear: true, text: 'On defeat, leave a 2/2 copy without abilities.' },
  Whetstone: { name: 'Whetstone', tier: 2, gear: true, text: 'Deal 2 extra damage in every clash.' },
  Buckler:   { name: 'Buckler', tier: 3, gear: true, text: 'Take 2 less damage from every hit (minimum 1).' },
  Elixir:    { name: 'Elixir', tier: 4, boost: 2, text: 'Permanently give a unit +2/+2.' },
  PowderKeg: { name: 'Powder Keg', tier: 4, gear: true, text: 'On defeat, deal 5 damage to the lead enemy.' },
  Medal:     { name: 'Medal', tier: 5, gear: true, text: 'Its ability works one level higher.' },
  Banquet:   { name: 'Banquet', tier: 6, boost: 1, squad: true, text: 'Permanently give every unit in your squad +1/+1.' },
  Plume:     { name: 'Phoenix Plume', tier: 6, gear: true, text: 'Once per battle, survive a defeat with 1 health.' },
}
export const itemIds = Object.keys(items) as ItemId[]

const numerals = ['I', 'II', 'III', 'IV', 'V', 'VI']
export const numeral = (tier: number) => numerals[tier - 1]
export const tierLabel = (tier: number) => 'Tier ' + numeral(tier)

export function makeUnit(id: UnitId, level = 1): Unit {
  const { attack, health } = cards[id]
  const xp = XP[level - 1]
  return { id, level, xp, attack: attack + xp, health: health + xp }
}

// Add to a unit's stats in place, up to the cap.
export function gain(unit: Unit, attack: number, health: number) {
  unit.attack = Math.min(CAP, unit.attack + attack)
  unit.health = Math.min(CAP, unit.health + health)
}

// The level an ability works at.
export const grade = (unit: Unit) => unit.level + Number(unit.gear === 'Medal')

// The ability's number at levels two and three, for the guide.
export function skillSteps(id: UnitId): string[] {
  const { kind, amount } = cards[id].skill
  return [2, 3].map(level => kind === 'return' ? `${amount * level}/${amount * level}` : String(amount * level))
}

export function skillText(unit: Unit): string {
  const skill = cards[unit.id].skill
  const n = grade(unit) * skill.amount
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
    case 'leech': return `Gain ${n} attack for each ally defeated.`
    case 'vengeance': return `Deal ${n} damage to the lead enemy for each ally defeated.`
    case 'train': return `Before each battle, permanently give the ally directly ahead +${n}/+${n}.`
    case 'drill': return `Before each battle, permanently give the ally directly behind +${n}/+${n}.`
    case 'nurture': return `Before each battle, permanently give all other allies +${n} health.`
    case 'muster': return `Each time you recruit this card, permanently give the ally directly ahead +${n}/+${n}.`
    case 'salvage': return `When sold, permanently give all other allies +${n} health.`
    case 'tithe': return `At the start of each round, gain ${n} extra gold.`
    case 'veteran': return unit.level >= XP.length ? 'It has no level left to gain.'
      : `When this unit levels up, permanently give all other allies +${n}/+${n}.`
    case 'pack': return `Whenever you recruit another ${roster[unit.id].family}, permanently gain +${n}/+${n}.`
    case 'outfit': return `Whenever you give one unit an item, that unit also gains +${n}/+${n}.`
    case 'mourn': return `Whenever you sell another unit, permanently gain +${n}/+${n}.`
  }
}
