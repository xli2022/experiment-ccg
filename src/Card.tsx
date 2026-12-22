import { roster, skillText, type Unit, type UnitId } from './units.ts'
import { Icon } from './Icons.tsx'
import { PRICE } from './game.ts'
import { asset } from './assets.ts'

// Percentages of the art window, relative to a centered painting. The source
// art ranges from close-ups to whole figures. Keep full art in the gallery.
const framing: Partial<Record<UnitId, [width: number, shiftX: number, shiftY: number]>> = {
  Archer: [104, -1, 0],
  Boomerang: [110, 0, 5],
  IceMage: [106, -2, 3],
  Valkyrie: [105, 0, 1],
  Blunderbuss: [105, -1, 2],
  Cleric: [111, -4, 4],

  // Keep the lenses prominent with room for distinctive silhouettes,
  // especially Boomwalker's legs and Plasmodrone's curved tail.
  Boomwalker: [202, 25, -4],
  Burstbot: [160, 4, 17],
  Slicebot: [169, 2, 12],
  Firespout: [170, -10, 20],
  Sentry: [175, -12, 1],
  Beamdrone: [194, 5, 5],
  Arclight: [155, 3, 9],
  Fixomatic: [212, -8, 37],
  Plasmodrone: [174, -21, 4],
  Piercebot: [184, -11, -5],
  DarkGolem: [158, -5, 23],
  IceGolem: [155, -3, 24],

  Alligator: [120, -1, 3],
  ShadowWolf: [105, -2, 1],
  Infector: [108, 1, 1],
  Mushroom: [109, 0, 2],
  Toad: [114, 0, 2],
  FireDragon: [117, 0, -3],
  IceDragon: [111, 1, -3],

  Succubus: [110, -1, 5],
  Soulfire: [105, -1, 2],
  Reaper: [110, -4, 3],
  DeathKnight: [106, 0, -1],
  Banshee: [120, -3, 9],
  Sphinx: [108, -1, 3],
  SkeletalDragon: [105, -2, 2],
  FrostLich: [112, 2, 0],
}

// Balance each faction using the pose in the source painting. A unit keeps
// the same orientation when moved, inspected or opened in the gallery.
const mirrored = new Set<UnitId>([
  'Footman', 'IceMage', 'Blunderbuss', 'Knight', 'FireMage',
  'Burstbot', 'Slicebot', 'Sentry', 'Arclight', 'Piercebot', 'DarkGolem',
  'Alligator', 'ShadowWolf', 'Mushroom', 'Toad', 'SlimeGiant', 'FireDragon',
  'Zombie', 'Succubus', 'Reaper', 'DeathKnight',
])

export function Portrait({ id, framed }: { id: UnitId; framed?: boolean }) {
  const crop = framed && framing[id]
  const flip = mirrored.has(id)
  // Reflect the horizontal offset with the image to preserve the art crop.
  const style = {
    width: crop ? crop[0] + '%' : undefined,
    left: crop ? (flip ? -crop[1] : crop[1]) + '%' : undefined,
    top: crop ? crop[2] + '%' : undefined,
    transform: flip ? 'scaleX(-1)' : undefined,
  }
  return <img src={asset('units/' + id + '.webp')} alt="" draggable={false} width="656" height="738" style={style} />
}

export function Card({ unit }: { unit: Unit }) {
  const { id, attack, health, level } = unit
  const name = roster[id].name
  return <span className="unit-card">
    <span className="portrait">
      <Portrait id={id} framed/>
    </span>
    <span className="lustre"/>
    <span className="card-name" style={{ fontSize: `min(var(--name-scale, 13cqi), ${155 / name.length}cqi)` }}>{name}</span>
    <span className="card-stats">
      <span><Icon name="sword"/>{attack}</span>
      <span><Icon name="heart"/>{Math.max(health, 0)}</span>
    </span>
    <span className={'rank rank-' + level} aria-label={level + ' stars'}>
      {Array.from({ length: level }, (_, i) => <Icon key={i} name="star"/>)}
    </span>
  </span>
}

export function Cost({ amount = PRICE }: { amount?: number }) {
  return <span className="cost"><Icon name="coin"/>{amount}</span>
}

export function Details({ unit }: { unit: Unit }) {
  return <>
    <div className="family">{roster[unit.id].family} <span>·</span> Level {unit.level}</div>
    <h3>{roster[unit.id].name}</h3>
    <p>{skillText(unit)}</p>
  </>
}

export function Slot({ shop = false }: { shop?: boolean }) {
  return <span className={'vacancy' + (shop ? ' sold' : '')}>
    {shop ? <span className="sold-label">Sold</span> : <Icon name="plus"/>}
  </span>
}
