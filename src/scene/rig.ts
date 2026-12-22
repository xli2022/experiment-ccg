import * as T from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { asset } from '../assets.ts'
import profiles from '../rigs.json' with { type: 'json' }
import { unitSurface } from './surface.ts'
import { idleClip, readyPhase } from './idle.ts'
import type { Space } from './view.ts'
import type { UnitId } from '../units.ts'

export type RigId = keyof typeof profiles
type Side = 0 | 1

// Attachment points in the Hades skeletons, sampled at release. Unmarked
// weapons and area effects originate near the middle of the unit.
export const sockets: Partial<Record<RigId, string>> = {
  IceDragon: 'Mouth', FireDragon: 'Mouth', SkeletalDragon: 'Mouth',
  SentryFixed: 'Muzzle', Piercebot: 'Muzzle', Blunderbuss: 'Muzzle', Sniper: 'CrossbowOffset',
  DarkMage: 'RHand', IceMage: 'RHand', FireMage: 'LHand', Spider: 'RHand',
  Archer: 'Bip001_L_Hand', BoneArcher: 'Bip001_R_Hand', Cleric: 'Bip001_R_Hand',
  Fixomatic: 'Bip001_R_Hand', DragonPup: 'Bip001_Head', Infector: 'Bip001_Head',
  Banshee: 'Bip001_Head', Sphinx: 'Bip001_Head', Boomerang: 'Bip001_R_Hand',
  Arclight: 'Bip001_Head', Beamdrone: 'Point',
}

async function readRig(id: RigId | 'Shield') {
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

  private file(id: RigId | 'Shield') {
    if (!this.files.has(id)) this.files.set(id, readRig(id))
    return this.files.get(id)!
  }

  async create(id: RigId, team: Side) {
    const image = `models/${id}-${team === 0 ? 'blue' : 'red'}.webp`
    if (!this.skins.has(image)) this.skins.set(image, new T.TextureLoader().loadAsync(asset(image)))
    const [glb, skin, shield] = await Promise.all([
      this.file(id), this.skins.get(image)!, id === 'Footman' ? this.file('Shield') : null,
    ])
    skin.colorSpace = T.SRGBColorSpace
    skin.anisotropy = 4
    skin.wrapS = skin.wrapT = T.RepeatWrapping
    return new Rig(id, glb, skin, shield)
  }
}

export class Rig {
  scene: T.Object3D
  material: T.MeshPhongMaterial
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
  private readonly bounds: T.Box3
  readonly id: RigId

  constructor(id: RigId, glb: GLTF, skin: T.Texture, shield: GLTF | null) {
    this.id = id
    const spec = this.spec = profiles[id]
    const model = this.scene = clone(glb.scene)
    const socket = sockets[id]
    if (socket) this.muzzle = model.getObjectByName(socket)
    model.scale.setScalar(spec.scale)
    model.rotation.y = spec.turn ? Math.PI : 0
    model.position.y = spec.lift
    if (shield) {
      const prop = shield.scene.clone()
      prop.scale.setScalar(profiles.Footman.shieldScale / spec.scale)
      // The shield socket already supplies the turn. Local +X is the
      // painted face and the back of the shield rests against the grip.
      model.getObjectByName('Shield')?.add(prop)
    }
    this.material = unitSurface(id, skin)
    model.traverse(node => {
      if (!(node instanceof T.Mesh)) return
      node.material = this.material
      node.castShadow = node.receiveShadow = true
      node.frustumCulled = false
    })
    this.mixer = new T.AnimationMixer(model)
    const bind = (clip: T.AnimationClip) => {
      const action = this.mixer.clipAction(clip)
      action.clampWhenFinished = true
      action.setLoop(T.LoopOnce, 1)
      this.actions.set(clip.name, action)
    }
    glb.animations.forEach(bind)
    const flying = spec.altitude > 0
    const phase = readyPhase[id]
    const base = this.actions.get(flying ? spec.move : phase === undefined ? spec.idle : spec.attack)!.getClip()
    this.pose(base.name, phase ?? 0)
    model.updateMatrixWorld(true)
    const idle = idleClip(id, model, base, flying, phase ?? 0)
    bind(idle)
    this.idlePeriod = idle.duration * (flying ? 1.2 : 1)

    // Frame the planted stance and the reach of raised weapons. For flying
    // units also measure a complete flap before folding the wings for idle.
    this.pose('idle', 0)
    model.updateMatrixWorld(true)
    const bounds = this.bounds = new T.Box3().setFromObject(model, true)
    this.focus = (bounds.min.y + bounds.max.y) * .5
    const samples = 8
    for (let i = flying ? 0 : 1; i < samples; i++) {
      this.pose(flying ? spec.move : 'idle', i / samples)
      model.updateMatrixWorld(true)
      bounds.expandByObject(model, true)
    }
    this.pose(spec.idle, 0)
    model.updateMatrixWorld(true)
  }

  idle(time: number, key: number) {
    // Stagger opposing units and summoned copies without a per-frame random
    // source. A fighter returns to its own rhythm after an attack or advance.
    const rate = .94 + (key * 7 % 13) * .01
    this.pose('idle', (time * rate / this.idlePeriod + key * .382) % 1, time)
  }

  // Rumble Row stars select the zero-based size tiers of Hades' Animator.
  size(level: number) {
    const tiers = this.spec.sizeScales
    return tiers[T.MathUtils.clamp(level - 1, 0, tiers.length - 1)]
  }

  space(level: number): Space {
    const size = this.size(level)
    const radius = this.spec.radius
    return {
      front: Math.max(radius, -this.bounds.min.z) * size,
      back: Math.max(radius, this.bounds.max.z) * size,
      top: this.spec.altitude + this.bounds.max.y * size,
    }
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
