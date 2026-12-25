import * as T from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { asset } from '../assets.ts'
import profiles from '../rigs.json' with { type: 'json' }
import flight from '../flight.json' with { type: 'json' }
import { teamEdge, unitSurface } from './surface.ts'
import { idleClip, readyPhase } from './idle.ts'
import type { Space } from './view.ts'
import type { UnitId } from '../units.ts'

export type RigId = keyof typeof profiles
type Side = 0 | 1
type Envelope = { space: Space; focus: number }
const airborne: Partial<Record<RigId, Envelope & { levels: Record<string, number[]> }>> = flight

// Use the original node name from glTF. Three sanitizes dots and may append
// a suffix when a weapon (e.g. Boomerang) has the same name as the scene.
export const sockets: Partial<Record<RigId, string>> = {
  IceDragon: 'Mouth', FireDragon: 'Mouth', DragonPup: 'Mouth', SkeletalDragon: 'Mouth',
  SentryFixed: 'Muzzle', Piercebot: 'Muzzle', Blunderbuss: 'Muzzle', Sniper: 'Muzzle',
  DarkMage: 'Hand.L', IceMage: 'Hand.R', FireMage: 'Hand.L', Spider: 'RHand',
  Archer: 'Bow', BoneArcher: 'Bip001_R_Hand', Cleric: 'Book', GriffinRider: 'Spear',
  Fixomatic: 'Bip001_R_Hand', Infector: 'Tail', Squirrel: 'SquirrelNut', Treant: 'TreantLog',
  Banshee: 'Bip001_Head', Sphinx: 'Bip001_Head', Boomerang: 'Boomerang',
  Arclight: 'Bip001_Head', Beamdrone: 'Point',
}

export const authored = (id: RigId) => 'source' in profiles[id] && profiles[id].source === 'dw'

async function readRig(id: RigId) {
  const response = await fetch(asset(`models/${id}.glb.gz`))
  if (!response.ok) throw new Error(`Could not load ${id}`)
  let bytes = await response.arrayBuffer()
  // Some web hosts already serve .gz with Content-Encoding: gzip.
  if (new Uint8Array(bytes)[0] === 0x1f) {
    const inflated = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    bytes = await new Response(inflated).arrayBuffer()
  }
  return new GLTFLoader().parseAsync(bytes, '')
}

// Deduplicate geometry and image data within a battle, but never share a skeleton
// or mixer between two combatants (including summoned copies).
export class Models {
  private files = new Map<string, Promise<GLTF>>()
  private skins = new Map<string, Promise<T.Texture>>()

  private file(id: RigId) {
    if (!this.files.has(id)) this.files.set(id, readRig(id))
    return this.files.get(id)!
  }

  async create(id: RigId, team: Side) {
    if (authored(id)) return new Rig(id, await this.file(id), null, team)
    const image = `models/${id}-${team === 0 ? 'blue' : 'red'}.webp`
    if (!this.skins.has(image)) this.skins.set(image, new T.TextureLoader().loadAsync(asset(image)))
    const [glb, skin] = await Promise.all([this.file(id), this.skins.get(image)!])
    skin.colorSpace = T.SRGBColorSpace
    skin.anisotropy = 4
    skin.wrapS = skin.wrapT = T.RepeatWrapping
    return new Rig(id, glb, skin, team)
  }
}

// A mirrored squad or a summon reuses the same idle envelope. Sampling
// all skinned vertices across the cycle only needs to happen once per file.
const measured = new WeakMap<GLTF, Envelope>()

export class Rig {
  scene: T.Object3D
  private readonly surfaces = new Set<T.MeshPhongMaterial | T.MeshStandardMaterial>()
  mixer: T.AnimationMixer
  private actions = new Map<string, T.AnimationAction>()
  private current?: T.AnimationAction
  private fading?: T.AnimationAction
  private changedAt = 0
  private timedPose = false
  private readonly idlePeriod: number
  readonly muzzle?: T.Object3D
  readonly spec: typeof profiles[RigId]
  readonly focus: number
  private readonly baseSpace: Space
  readonly id: RigId

  constructor(id: RigId, glb: GLTF, skin: T.Texture | null, team: Side = 0) {
    this.id = id
    const spec = this.spec = profiles[id]
    const body = clone(glb.scene)
    const hover = airborne[id]
    const model = this.scene = hover ? new T.Group().add(body) : body
    const socket = sockets[id]
    let muzzle: T.Object3D | undefined
    model.scale.setScalar(spec.scale)
    model.rotation.y = spec.turn ? Math.PI : 0
    model.position.y = spec.lift
    const paint = authored(id) ? null : unitSurface(id, skin!)
    model.traverse(node => {
      if (socket && node.userData.name === socket) muzzle = node
      if (!(node instanceof T.Mesh)) return
      // Cloned skeletons share textures, but a hit on one actor must never
      // flash a second copy. Keep vertex paint and unlit spell materials.
      if (paint) node.material = paint
      else if (node.material instanceof T.MeshStandardMaterial) {
        node.material = teamEdge(node.material, team)
      }
      if (node.material.emissive) this.surfaces.add(node.material)
      node.castShadow = node.receiveShadow = !(node.material instanceof T.MeshBasicMaterial)
      node.frustumCulled = false
    })
    this.muzzle = muzzle
    this.mixer = new T.AnimationMixer(body)
    const bind = (clip: T.AnimationClip) => {
      if (hover) {
        // Scale about the animated feet, leaving the outer pivot on the
        // ground. The correction blends alongside the original pose.
        const floor = hover.levels[clip.name]
        const offset = new T.NumberKeyframeTrack('.position[y]',
          floor.map((_, i) => clip.duration * i / (floor.length - 1)),
          floor.map(y => y * (1/spec.scale - 1)))
        clip = new T.AnimationClip(clip.name, clip.duration, [...clip.tracks, offset])
      }
      const action = this.mixer.clipAction(clip)
      action.clampWhenFinished = true
      action.setLoop(T.LoopOnce, 1)
      this.actions.set(clip.name, action)
    }
    glb.animations.forEach(bind)
    const flying = spec.altitude > 0
    if (authored(id)) {
      this.idlePeriod = this.actions.get('idle')!.getClip().duration
    } else {
      const phase = readyPhase[id]
      const base = this.actions.get(flying ? spec.move : phase === undefined ? spec.idle : spec.attack)!.getClip()
      this.pose(base.name, phase ?? 0)
      model.updateMatrixWorld(true)
      const idle = idleClip(id, model, base, flying, phase ?? 0)
      bind(idle)
      this.idlePeriod = idle.duration * (flying ? 1.2 : 1)
    }

    // DW flyers already have bounds from the flight path measurement,
    // including their reach during a dive. Other rigs use the idle cycle.
    let envelope = hover ?? measured.get(glb)
    if (!envelope) {
      this.pose('idle', 0)
      model.updateMatrixWorld(true)
      const bounds = new T.Box3().setFromObject(model, true)
      const focus = (bounds.min.y + bounds.max.y) * .5
      const samples = 8
      for (let i = flying ? 0 : 1; i < samples; i++) {
        this.pose(flying ? spec.move : 'idle', i / samples)
        model.updateMatrixWorld(true)
        bounds.expandByObject(model, true)
      }
      envelope = { space: { front: -bounds.min.z, back: bounds.max.z, top: bounds.max.y }, focus }
      measured.set(glb, envelope)
    }
    this.baseSpace = envelope.space
    this.focus = envelope.focus
    this.pose(spec.idle, 0)
    model.updateMatrixWorld(true)
  }

  idle(time: number, key: number) {
    // Stagger opposing units and summoned copies without a per-frame random
    // source. A fighter returns to its own rhythm after an attack or advance.
    const rate = .94 + (key * 7 % 13) * .01
    this.pose('idle', (time * rate / this.idlePeriod + key * .382) % 1, time)
  }

  space(): Space {
    const radius = this.spec.radius
    return {
      front: Math.max(radius, this.baseSpace.front),
      back: Math.max(radius, this.baseSpace.back),
      top: this.spec.altitude + this.baseSpace.top,
    }
  }

  flash(color: number, strength: number) {
    for (const m of this.surfaces) m.emissive.setHex(color).multiplyScalar(strength)
  }

  damageScale(fraction: number) {
    const { scale, takeDamageScale } = this.spec
    const [x,y,z] = takeDamageScale
    this.scene.scale.set(
      scale * T.MathUtils.lerp(1, x, fraction),
      scale * T.MathUtils.lerp(1, y, fraction),
      scale * T.MathUtils.lerp(1, z, fraction),
    )
  }

  // Sample the authored keyframes at battle time. Pausing, skipping and speed
  // changes therefore stop or advance the bones and the combat clock together.
  pose(clip: string, phase: number, time?: number) {
    const action = this.actions.get(clip)!
    if (this.current !== action) {
      this.fading?.stop()
      this.fading = this.current
      this.changedAt = time ?? 0
      this.current = action
      action.reset().play()
    }
    // A short crossfade avoids snapping between the last running stride, the
    // idle pose and the attack wind-up. Use game time so pause freezes it too.
    if (this.fading) {
      // Untimed poses are setup measurements or a still frame. Never blend
      // the first visible idle from a measurement of the running pose.
      const weight = time === undefined || !this.timedPose ? 1 : T.MathUtils.smoothstep(time - this.changedAt, 0, .12)
      action.setEffectiveWeight(weight)
      this.fading.setEffectiveWeight(1 - weight)
      if (weight === 1) {
        this.fading.stop()
        this.fading = undefined
      }
    }
    this.timedPose = time !== undefined
    action.time = Math.min(phase, .9999) * action.getClip().duration
    this.mixer.update(0)
  }
}

export const ranged = (id: UnitId) => profiles[id].ranged
