import * as T from 'three'
import { footwork } from './footwork.ts'

// These offsets are authored in the actor's standing frame (forward = -Z).
// Rotations are in degrees, shifts are in battle units before promotion.
type Motion = (angle: number) => [pitch: number, yaw: number, roll: number, rise?: number]
const rad = Math.PI / 180

// A stride is much shorter than a look around. Repeat the complete wing
// cycle under a slower pose change, keeping the last sample at the seam.
function repeat(track: T.KeyframeTrack, duration: number, cycles: number) {
  const copy = track.clone()
  if (cycles === 1 || track.times.length === 1) return copy
  const size = track.getValueSize()
  const times: number[] = [], values: number[] = []
  for (let i = 0; i < cycles; i++) {
    for (let j = 0; j < track.times.length; j++) {
      if (i && j === 0 && track.times[j] === 0 && track.times.at(-1) === duration) continue
      times.push(i * duration + track.times[j])
      for (let k = 0; k < size; k++) values.push(track.values[j * size + k])
    }
  }
  copy.times = new Float32Array(times)
  copy.values = new Float32Array(values)
  return copy
}

// The mixer is already at the chosen stance. Pin every channel, including
// prop visibility/scale, so a waiting unit never plays through to the strike.
function freeze(track: T.KeyframeTrack, time: number) {
  const copy = track.clone()
  copy.times = new Float32Array([0])
  copy.values = new Float32Array(track.InterpolantFactoryMethodLinear().evaluate(time))
  return copy
}

export function idleTracks(model: T.Object3D, source: T.AnimationClip, phase: number, cycles: number) {
  const tracks = new Map(source.tracks.map(track => [track.name, cycles
    ? repeat(track, source.duration, cycles)
    : freeze(track, phase * source.duration)]))
  const joint = (name: string) => {
    const node = model.getObjectByName(name)
    if (!node) throw new Error(`Missing idle joint ${name} in ${model.name}`)
    return node
  }
  const gestures = new Map<T.Object3D, T.Matrix4[]>()
  const updates: ((t: number) => void)[] = []
  const attachments = new Map<T.Object3D, T.Object3D>()

  function register(nodes: T.Object3D[]) {
    const transform = new T.Matrix4()
    for (const node of nodes) gestures.set(node, [transform])
    return transform
  }
  function plant(amplitude: number, footman = false) {
    updates.push(footwork(joint, register, footman, amplitude))
  }

  // Rotate a paired grip around one shared point. Moving both clavicles
  // together preserves the distance between the hands on a bow or rifle.
  function move(names: string, motion: Motion, pivotName?: string) {
    const nodes = names.split(' ').map(joint)
    const pivot = (pivotName ? joint(pivotName) : nodes[0]).getWorldPosition(new T.Vector3())
    const transform = register(nodes)
    const p = new T.Vector3(), euler = new T.Euler()
    updates.push(t => {
      const [pitch, yaw, roll, rise = 0] = motion(t)
      transform.makeRotationFromEuler(euler.set(pitch * rad, yaw * rad, roll * rad))
      p.copy(pivot).applyMatrix4(transform).negate().add(pivot)
      p.y += rise
      transform.setPosition(p)
    })
  }
  function follow(prop: string, hand: string) {
    attachments.set(joint(prop), joint(hand))
  }

  function bake(duration: number) {
    // Some Hades weapons are siblings of the torso. Reproduce the chain of
    // rotations from the chest through the wrist on these separate branches.
    for (const [prop, grip] of attachments) {
      const chain: T.Matrix4[] = []
      for (let node: T.Object3D | null = grip; node && node !== prop.parent; node = node.parent) {
        const steps = gestures.get(node)
        if (steps) chain.unshift(...steps)
      }
      gestures.set(prop, chain)
    }
    // Ground poses have a full gesture followed by a quieter variation.
    // Ease the two halves differently, with matching velocity at the seam.
    // Flight already repeats an authored cycle under one long gesture.
    const samples = cycles ? 64 * cycles : 160
    if (!cycles) duration *= 2
    const times = Float32Array.from({ length: samples + 1 }, (_, i) => duration * i / samples)
    const animated = [...gestures].map(([node, steps]) => {
      const parent = node.parent!.matrixWorld
      const pos = tracks.get(node.name + '.position')
      const rot = tracks.get(node.name + '.quaternion')
      return {
        node, steps, parent, inverse: parent.clone().invert(),
        position: cycles && pos ? pos.InterpolantFactoryMethodLinear() : null,
        rotation: cycles && rot ? rot.InterpolantFactoryMethodLinear() : null,
        positions: new Float32Array(3 * times.length),
        rotations: new Float32Array(4 * times.length),
      }
    })
    const p = new T.Vector3(), q = new T.Quaternion()
    const local = new T.Matrix4(), offset = new T.Quaternion()
    for (let i = 0; i <= samples; i++) {
      const angle = (i % samples) * 2 * Math.PI / samples
      const t = cycles ? angle : 2 * angle + .21 * Math.sin(angle) + .065 * Math.sin(3 * angle)
      for (const update of updates) update(t)
      for (const entry of animated) {
        const { node, steps, parent, inverse, position, rotation } = entry
        // Convert the gesture to the joint's parent space. Leave the
        // original bind matrices, bone scales and game-space root alone.
        local.copy(inverse)
        for (const step of steps) local.multiply(step)
        local.multiply(parent)
        if (position) p.fromArray(position.evaluate(times[i]))
        else p.copy(node.position)
        if (rotation) q.fromArray(rotation.evaluate(times[i]))
        else q.copy(node.quaternion)
        p.applyMatrix4(local).toArray(entry.positions, i * 3)
        offset.setFromRotationMatrix(local).multiply(q).normalize().toArray(entry.rotations, i * 4)
      }
    }
    for (const { node, positions, rotations } of animated) {
      const name = node.name
      tracks.set(name + '.position', new T.VectorKeyframeTrack(name + '.position', times, positions))
      tracks.set(name + '.quaternion', new T.QuaternionKeyframeTrack(name + '.quaternion', times, rotations))
    }
    return new T.AnimationClip('idle', duration, [...tracks.values()])
  }
  return { move, follow, plant, bake }
}
