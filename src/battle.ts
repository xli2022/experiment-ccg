import { cards, gain, grade, roster, type Skill, type Unit } from './units.ts'

// Copies have no ability or gear. A plume is spent the first time it saves its bearer.
export type Fighter = Unit & { key: number; echo?: boolean; spent?: boolean }
type Side = 0 | 1
type Lines = [Fighter[], Fighter[]]
export type Strike = { from: number; to: number }
export type Frame = {
  lines: Lines
  kind: 'ready' | 'skill' | 'clash' | 'finish'
  active: number[]
  notes: string[]
  strikes: Strike[]
}
export type Outcome = 'win' | 'loss' | 'draw'
export interface Battle { frames: Frame[]; outcome: Outcome }

const name = (u: Unit) => roster[u.id].name
const skillOf = (u: Fighter) => u.echo ? undefined : cards[u.id].skill
const alive = (u: Unit) => u.health > 0
// What each piece of gear is worth in battle.
const EDGE = 2
const WARD = 2
const KEG = 5
const EFFIGY = 2
const hurt = (u: Unit, n: number) => n > 0 && u.gear === 'Buckler' ? Math.max(1, n - WARD) : n
const weaken = (u: Unit, n: number) => { u.attack = Math.max(1, u.attack - n) }

function targets(line: Fighter[], target: Extract<Skill, { target: string }>['target']): Fighter[] {
  if (!line.length) return []
  switch (target) {
    case 'all': return line
    case 'front': return line.slice(0, 1)
    case 'back': return line.slice(-1)
    case 'second': return line.slice(1, 2)
    case 'firstTwo': return line.slice(0, 2)
    case 'firstThree': return line.slice(0, 3)
    case 'ends': return line.length > 1 ? [line[0], line.at(-1)!] : line
    case 'strongest': return [line.reduce((a, b) => a.attack >= b.attack ? a : b)]
    case 'healthiest': return [line.reduce((a, b) => a.health >= b.health ? a : b)]
  }
}

// Simulate once on private copies. Playback, pause and skip all use the same result.
export function fight(squad: Unit[], enemy: Unit[]): Battle {
  let serial = 0
  const fighter = (u: Unit): Fighter => ({ ...u, key: ++serial })
  const lines: Lines = [squad.map(fighter), enemy.map(fighter)]
  const sides = [0, 1] as const
  const frames: Frame[] = []
  const engaged = new Set<number>()
  const record = (kind: Frame['kind'], active: number[], notes: string[], strikes: Strike[] = []) => {
    frames.push({ kind, active, notes, strikes, lines: [lines[0].map(u => ({ ...u })), lines[1].map(u => ({ ...u }))] })
  }
  const label = (side: Side, u: Fighter) => (side ? 'Enemy ' : '') + name(u)
  const wound = (damage: Map<Fighter, number>, t: Fighter, n: number) => damage.set(t, (damage.get(t) ?? 0) + hurt(t, n))
  // Call after dealing damage and before recording it, so a bearer is never shown defeated.
  const rise = (notes: string[]) => {
    for (const side of sides) for (const u of lines[side]) {
      if (alive(u) || u.gear !== 'Plume' || u.spent) continue
      u.health = 1
      u.spent = true
      notes.push(`${label(side, u)} survives by its plume`)
    }
  }
  record('ready', [], ['The two squads face off'])

  // Resolve entire waves of defeats together. A blast may cause another wave.
  function resolveFallen() {
    while (lines.some(line => line.some(u => !alive(u)))) {
      const fallen = lines.map(line => line.filter(u => !alive(u)))
      const active: number[] = []
      const notes: string[] = []
      for (const side of sides) {
        const line = lines[side]
        let room = 5 - line.filter(alive).length
        const copies = (u: Fighter, count: number, n: number) => Array.from({ length: count }, () => {
          const echo: Fighter = { ...fighter({ id: u.id, level: 1, xp: 0, attack: n, health: n }), echo: true }
          active.push(echo.key)
          return echo
        })
        lines[side] = line.flatMap((u, index) => {
          if (alive(u)) return [u]
          const left: Fighter[] = []
          const skill = skillOf(u)
          const n = skill ? grade(u) * skill.amount : 0
          if (skill?.kind === 'return') {
            const count = Math.min(room, skill.count)
            room -= count
            if (count) notes.push(`${label(side, u)} leaves ${count} ${n}/${n} ${count === 1 ? 'copy' : 'copies'}`)
            left.push(...copies(u, count, n))
          }
          if (skill?.kind === 'rally') {
            const next = line.slice(index + 1).find(alive)
            if (next) {
              gain(next, n, n)
              active.push(next.key)
              notes.push(`${label(side, u)} grants ${name(next)} +${n}/+${n}`)
            }
          }
          if (u.gear === 'Effigy' && room > 0) {
            room--
            notes.push(`${label(side, u)} leaves an effigy`)
            left.push(...copies(u, 1, EFFIGY))
          }
          return left
        })
      }
      // Queue both sides' retaliation so a blast cannot cancel only the
      // second team's simultaneous Necromancer bonus.
      const damage = new Map<Fighter, number>()
      const strikes: Strike[] = []
      for (const side of sides) {
        const other = lines[1 - side]
        for (const u of fallen[side]) {
          const skill = skillOf(u)
          if (skill?.kind === 'blast' && other.length) {
            const n = skill.amount * grade(u)
            for (const t of targets(other, skill.target)) wound(damage, t, n)
            notes.push(`${label(side, u)} explodes for ${n} damage`)
          }
          if (u.gear === 'PowderKeg' && other.length) {
            wound(damage, other[0], KEG)
            notes.push(`${label(side, u)}’s powder keg bursts for ${KEG} damage`)
          }
        }
        for (const u of lines[side]) {
          const skill = skillOf(u)
          if (!skill || !fallen[side].length) continue
          const n = grade(u) * skill.amount * fallen[side].length
          if (skill.kind === 'leech' && alive(u)) {
            gain(u, n, 0)
            active.push(u.key)
            notes.push(`${label(side, u)} gains ${n} attack`)
          } else if (skill.kind === 'vengeance' && other.length) {
            wound(damage, other[0], n)
            strikes.push({ from: u.key, to: other[0].key })
            active.push(u.key)
            notes.push(`${label(side, u)} fires for ${n} damage`)
          }
        }
      }
      for (const [t, n] of damage) t.health -= n
      rise(notes)
      if (notes.length) record('skill', active, notes, strikes)
    }
  }

  // Both teams act simultaneously within a wave. Resolve defeats before
  // later buffs or shots can include a unit killed by a pull.
  for (const group of [['pull'], ['fortify', 'protect', 'mentor', 'inspire'], ['weaken'], ['shot']]) {
    if (lines.some(line => !line.length)) break
    const active: number[] = []
    const strikes: Strike[] = []
    const notes: string[] = []
    const damage = new Map<Fighter, number>()
    for (const side of sides) {
      const line = lines[side]
      const other = lines[1 - side]
      for (const [i, u] of line.entries()) {
        const skill = skillOf(u)
        if (!skill || !group.includes(skill.kind)) continue
        const n = grade(u) * skill.amount
        const who = label(side, u)
        const adjacent = [line[i - 1], line[i + 1]].filter(Boolean)
        switch (skill.kind) {
          case 'pull': {
            const last = other.pop()
            if (!last) continue
            other.unshift(last)
            strikes.push({ from: u.key, to: last.key })
            wound(damage, last, n)
            notes.push(`${who} pulls ${name(last)} forward`)
            break
          }
          case 'fortify':
            if (line.length === 1) continue
            for (const ally of line) if (ally !== u) gain(ally, 0, n)
            notes.push(`${who} gives allies +${n} health`)
            break
          case 'protect':
            if (!adjacent.length) continue
            for (const ally of adjacent) gain(ally, 0, n)
            notes.push(`${who} grants nearby allies +${n} health`)
            break
          case 'mentor':
            if (!i) continue
            gain(line[i - 1], n, n)
            notes.push(`${who} gives ${name(line[i - 1])} +${n}/+${n}`)
            break
          case 'inspire':
            if (!adjacent.length) continue
            for (const ally of adjacent) gain(ally, n, 0)
            notes.push(`${who} grants nearby allies +${n} attack`)
            break
          case 'weaken':
            for (const t of targets(other, skill.target)) {
              weaken(t, n)
              strikes.push({ from: u.key, to: t.key })
            }
            notes.push(`${who} lowers enemy attack by ${n}`)
            break
          case 'shot':
            for (const t of targets(other, skill.target)) {
              wound(damage, t, n)
              strikes.push({ from: u.key, to: t.key })
            }
            notes.push(`${who} shoots for ${n} damage`)
            break
        }
        active.push(u.key)
      }
    }
    for (const [t, n] of damage) t.health -= n
    rise(notes)
    if (notes.length) record('skill', active, notes, strikes)
    if (damage.size) resolveFallen()
  }

  // A hard limit turns two endlessly healing leads into a draw.
  for (let turn = 0; turn < 40 && lines.every(line => line.length); turn++) {
    const leads = [lines[0][0], lines[1][0]]
    const strikes = leads.map((u, i) => ({ from: u.key, to: leads[1 - i].key }))
    const notes: string[] = []
    const hits = leads.map(u => u.attack + (u.gear === 'Whetstone' ? EDGE : 0))
    for (const side of sides) {
      const u = leads[side]
      const skill = skillOf(u)
      if (!skill) continue
      const n = skill.amount * grade(u)
      if (skill.kind === 'charge' && !engaged.has(u.key)) {
        hits[side] += n
        notes.push(`${label(side, u)} charges for +${n} damage`)
      }
      if (skill.kind === 'pierce') {
        const victims = targets(lines[1 - side], skill.target)
        for (const t of victims) {
          if (t === leads[1 - side]) hits[side] += n
          else {
            t.health -= hurt(t, n)
            strikes.push({ from: u.key, to: t.key })
          }
        }
        if (victims.length) notes.push(`${label(side, u)} deals ${n} bonus damage`)
      }
    }
    for (const side of sides) {
      const u = leads[side]
      const skill = skillOf(u)
      if (!engaged.has(u.key) && skill?.kind === 'guard') {
        const blocked = Math.min(hits[1 - side], grade(u) * skill.amount)
        hits[1 - side] -= blocked
        notes.push(`${label(side, u)} blocks ${blocked} damage`)
      }
      u.health -= hurt(u, hits[1 - side])
      engaged.add(u.key)
    }
    rise(notes)
    notes.unshift(`${name(leads[0])} vs. ${name(leads[1])}`)
    record('clash', leads.map(u => u.key), notes, strikes)

    const extra: string[] = []
    const active: number[] = []
    for (const side of sides) {
      const u = leads[side]
      const foe = leads[1 - side]
      const skill = skillOf(u)
      if (!skill || !alive(u)) continue
      const n = grade(u) * skill.amount
      const who = label(side, u)
      if (skill.kind === 'rage') {
        gain(u, n, 0)
        extra.push(`${who} gains ${n} attack`)
      } else if (skill.kind === 'growth' || (skill.kind === 'devour' && !alive(foe))) {
        gain(u, n, n)
        extra.push(`${who} gains +${n}/+${n}`)
      } else if (skill.kind === 'drain') {
        gain(u, 0, n)
        extra.push(`${who} restores ${n} health`)
      } else if (skill.kind === 'curse' && alive(foe)) {
        weaken(foe, n)
        extra.push(`${who} lowers ${name(foe)}’s attack by ${n}`)
      } else continue
      active.push(u.key)
    }
    if (extra.length) record('skill', active, extra)
    resolveFallen()
  }
  const [us, them] = lines.map(line => !!line.length)
  const outcome = us === them ? 'draw' : us ? 'win' : 'loss'
  record('finish', [], [us && them ? 'Stalemate' : 'Battle complete'])
  return { frames, outcome }
}
