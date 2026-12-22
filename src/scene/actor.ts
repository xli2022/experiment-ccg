import * as T from 'three'
import type { Fighter, Frame } from '../battle.ts'
import { cards } from '../units.ts'
import { colorOf, createEffects, type effects } from './effects.ts'
import { Models, type Rig, ranged } from './rig.ts'
import { clamp, flank, hitAt, lineupYaw, releaseAt, smooth, type Lens } from './view.ts'

export type Moment = {
  view: Lens
  frame: Frame
  previous?: Frame
  slots: Map<number, number>
  prior: Map<number, number>
  time: number
  shift: number
  action: number
  sinceHit: number
  motion: boolean
}

function shortestTurn(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from))
}

export class Actor {
  root = new T.Group()
  center = new T.Vector3()
  origin = new T.Vector3()
  private fired?: Frame
  private main!: Rig
  private turret?: Rig
  private fx: ReturnType<typeof createEffects>
  private marker: HTMLElement
  private side: 0 | 1
  private key: number
  private id: Fighter['id']

  constructor(scene: T.Scene, maps: ReturnType<typeof effects>, unit: Fighter, side: 0 | 1, marker: HTMLElement) {
    this.marker = marker
    this.side = side
    this.key = unit.key
    this.id = unit.id
    this.fx = createEffects(scene, maps, side)
    scene.add(this.root)
  }

  async load(models: Models, level: number) {
    this.main = await models.create(this.id, this.side)
    this.root.add(this.main.scene)
    const space = this.main.space(level)
    if (this.id === 'Sentry') {
      this.turret = await models.create('SentryFixed', this.side)
      this.root.add(this.turret.scene)
      const deployed = this.turret.space(level)
      space.front = Math.max(space.front, deployed.front)
      space.back = Math.max(space.back, deployed.back)
      space.top = Math.max(space.top, deployed.top)
    }
    return space
  }

  draw({ frame, previous, view, slots, prior, shift, action, sinceHit, time, motion }: Moment) {
    const side = this.side, key = this.key
    const line = frame.lines[side]
    const index = slots.get(key)!
    const before = prior.get(key) ?? -1
    const u = line.find(u => u.key === key)
    const old = previous?.lines[side].find(u => u.key === key)
    const { root, marker } = this
    this.fx.hide()
    root.visible = !!u && (!old || old.health > 0)
    marker.hidden = !root.visible
    if (!root.visible || !u) return

    const sign = flank(side)
    const lead = index === 0
    const active = frame.active.includes(key)
    const resting = view.position(side, index, line)
    const start = previous && before >= 0 ? view.position(side, before, previous.lines[side]) : resting.clone()
    const walks = !previous || start.x !== resting.x
    const moving = walks && shift < 1
    const spawned = previous && before < 0
    const hit = old && u.health < old.health
    const bonus = old && (u.health > old.health || u.attack > old.attack)
    const hurt = hit || (old && u.attack < old.attack)
    const strike = frame.strikes.find(s => s.from === key)
    const isClash = frame.kind === 'clash'
    const boon = ['fortify', 'protect', 'mentor', 'inspire', 'leech'].includes(cards[u.id].skill.kind)
    const cast = !!strike || (frame.kind === 'skill' && active && !spawned && boon && !u.echo)
    const dead = u.health <= 0 && action >= hitAt
    const fall = dead ? clamp((action - hitAt) / (1 - hitAt)) : 0
    const opacity = 1 - smooth((fall - .66) / .34)
    const recoil = hurt && motion ? Math.sin(Math.PI * clamp((action - hitAt) / .23)) : 0
    if (!previous) start.x += sign * 3.6
    root.position.copy(resting)
    if (moving) {
      root.position.lerpVectors(start, resting, smooth(shift))
      // A pull carries the former back unit past the rest of its line.
      if (previous && before > index + 1) {
        const arc = Math.sin(shift * Math.PI)
        root.position.z += arc * 1.14
        root.position.x -= sign * arc * .35
      }
    }

    const aim = lineupYaw(side)
    let yaw = aim
    if (moving) {
      const path = Math.atan2(start.x - resting.x, start.z - resting.z)
      yaw += shortestTurn(aim, path) * Math.sin(shift * Math.PI)
    } else if (cast && strike && !isClash) {
      const otherIndex = slots.get(strike.to)!
      const target = view.position(1 - side, otherIndex, frame.lines[1 - side])
      const path = Math.atan2(resting.x - target.x, resting.z - target.z)
      yaw += shortestTurn(aim, path) * smooth(action * 5) * (1 - smooth((action - .78) * 5))
    }

    const shooter = ranged(u.id)
    const effort = motion ? smooth((action - .08) / .4) * (dead ? 1 : 1 - smooth((action - .55) / .4)) : 0
    if (isClash && lead && !shooter && !moving) {
      const opponent = frame.lines[1 - side][0]
      const reach = Math.max(.63, this.main.spec.radius * this.main.size(u.level) + .1)
      const contactX = ranged(opponent.id) ? reach + .62 - Math.abs(resting.x) : reach
      root.position.x = T.MathUtils.lerp(resting.x, sign * contactX, effort)
      yaw = T.MathUtils.lerp(aim, sign * (Math.PI / 2 + .13), effort)
    }
    root.position.x += sign * recoil * .13
    root.rotation.y = yaw
    // Sentry uses its mobile rig as it runs in, deploys, then attacks as the fixed turret.
    const morphing = !!this.turret && !previous && !moving && motion && action < .59
    const fixed = this.turret && !moving && !morphing
    const rig = fixed ? this.turret! : this.main
    this.main.scene.visible = !fixed
    if (this.turret) this.turret.scene.visible = !!fixed
    const { spec } = rig
    // The root carries Hades' Animator scale. Slot, side and promotion
    // to the front have no effect on a unit's authored proportions.
    const size = rig.size(u.level)
    const scale = size * (spawned && motion ? smooth((action + .02) / .36) : 1)
    root.scale.setScalar(scale)
    root.position.y = spec.altitude - (1 - opacity) * (spec.altitude + 1.6)
    rig.damageScale(motion && hit && sinceHit >= 0 ? clamp(1 - sinceHit / .25) : 0)
    root.visible = opacity > 0 && scale > .01
    if (!motion) {
      rig.pose('idle', 0)
    } else if (dead) {
      rig.pose(spec.die, fall, time)
    } else if (moving) {
      rig.pose(spec.move, (shift * (previous ? 1 : 1.5)) % 1, time)
    } else if (morphing) {
      rig.pose(spec.attack, action / .59, time)
    } else if (cast && shift >= 1) {
      // Stay in the idle loop until the other units finish advancing.
      // Use the second cast for the Toad pull, Necromancer's leech and
      // FireDragon's two-target breath. Basic attacks keep the default clip.
      const alternate = (frame.kind === 'skill' && (u.id === 'Toad' || u.id === 'Necromancer'))
        || (u.id === 'FireDragon' && frame.strikes.filter(s => s.from === key).length > 1)
      const special = alternate ? spec.special : null
      const contact = special?.strike ?? spec.strike
      // Warp the pre-hit and recovery halves independently around the original
      // strike keyframe. Projectiles leave the weapon before simultaneous damage.
      const cue = shooter ? releaseAt : hitAt
      const phase = action < cue
        ? contact * action / cue
        : contact + (1 - contact) * (action - cue) / (1 - cue)
      rig.pose(special?.name ?? spec.attack, phase, time)
    } else {
      rig.idle(time, key)
    }
    const flash = motion && (hurt || bonus) ? Math.max(0, 1 - Math.abs(action - hitAt - .04) * 9) : 0
    rig.material.emissive.setHex(hurt ? 0xff784a : 0x5bffaa).multiplyScalar(flash * .47)
    this.center.copy(root.position)
    this.center.y += rig.focus * size
    // Freeze the source of the trail when the shot leaves the weapon.
    if (strike && action >= releaseAt && this.fired !== frame) {
      this.fired = frame
      if (rig.muzzle) rig.muzzle.getWorldPosition(this.origin)
      else this.origin.copy(this.center)
    }
    const impact = motion && (hurt || bonus || isClash && lead) ? (action - hitAt) / .36 : -1
    const slash = motion && !shooter && isClash && lead ? (action - .294) / .323 : -1
    const attacker = frame.strikes.find(s => s.to === key)?.from
    const source = frame.lines[1 - side].find(v => v.key === attacker)
    const aid = !!bonus && !hurt
    this.fx.draw({
      position: root.position, height: this.center.y, scale, radius: spec.radius, lead, active, impact, slash,
      aid, tint: aid ? 0x64ffac : colorOf(source?.id ?? u.id), opacity,
      time: motion ? time : 0, fall: motion ? fall : 0,
    })

    // Keep the label anchored to the formation while a melee unit lunges.
    const anchor = moving ? root.position.clone() : resting
    // Place the stat line below the bases, clear of the tallest wings.
    anchor.y = 0
    anchor.project(view.camera)
    const x = (anchor.x + 1) * .5 * view.width
    const y = (1 - anchor.y) * .5 * view.height + Math.min(.62 / view.vertical, .058) * view.height
    marker.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translateX(-50%)`
    marker.style.opacity = String(dead ? 1 - smooth(fall * 1.8) : moving ? smooth(shift * 2) : 1)
    marker.classList.toggle('leading', lead)
    const count = marker.lastElementChild as HTMLElement
    const rise = clamp((action - hitAt) / (1 - hitAt))
    count.style.opacity = String(1 - smooth((rise - .52) / .48))
    count.style.transform = `translateY(${-(rise * 97 + 120)}%) scale(${1 + .32 * Math.sin(rise * Math.PI)})`
  }
}
