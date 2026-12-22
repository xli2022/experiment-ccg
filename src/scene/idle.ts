import * as T from 'three'
import type { RigId } from './rig.ts'
import { idleTracks } from './idleTracks.ts'

const { sin, cos } = Math

// The exported run#pose0 often has one foot in the air. These normalized
// times select a planted anticipation pose, before the weapon is released.
// Other grounded units already have a usable static pose in the prefab.
export const readyPhase: Partial<Record<RigId, number>> = {
  Footman: .082, Archer: .055, Boomerang: 0, DarkMage: 0, IceMage: .061,
  Valkyrie: .014, Blunderbuss: 0, Cleric: 0, Knight: 0, FireMage: .056, Sniper: 0,
  Boomwalker: 0, Arclight: 0, DarkGolem: 0, Squirrel: 0, ShadowWolf: 0,
}

// Corrections in degrees for the stance selected above, independent of
// team. First straighten the footing of side-on wind-ups, then adjust the
// head relative to the shoulders so the center of its glance is down -Z.
const readyYaw: Partial<Record<RigId, [stance: number, head: number, chest?: number]>> = {
  Footman: [28, -23], Archer: [22, -20], Boomerang: [25, -13], FireMage: [43, -21, 17],
  DarkMage: [11, -7], IceMage: [8, -10], Valkyrie: [12, -9], Blunderbuss: [12, -10],
  Cleric: [16, -14], Knight: [0, 6], Sniper: [19, -15],
  Slicebot: [15, -14], Fixomatic: [8, -5], DarkGolem: [12, 0], Arclight: [-7, 0],
  Mushroom: [18, -13], Squirrel: [0, 1], ShadowWolf: [0, 1], Spider: [0, 1],
  Zombie: [0, 6], BoneArcher: [17, -6], Succubus: [12, -5], Soulfire: [0, 3], Reaper: [0, -2],
}

// A gesture settles before the next breath. The smooth rise and fall have
// zero velocity at both ends, including when a beat wraps around the loop.
function beat(t: number, center: number, width: number) {
  const distance = Math.abs(Math.atan2(sin(t - center), cos(t - center)))
  return 1 - T.MathUtils.smoothstep(distance, width * .18, width)
}
const breath = (t: number) => .8 * sin(2*t) + .13 * sin(4*t - .7) + .07 * sin(t + .9)
const listen = (t: number) => beat(t, 2.42, 1.16)
const set = (t: number) => beat(t, 4.9, .84)

// Some travel clips turn a wing by over 50 degrees in one frame. Spread
// the reversal over adjacent frames during hover. Slerp takes the short
// arc even if the exporter changed quaternion signs at the loop boundary.
function softenFlight(track: T.KeyframeTrack) {
  const count = track.times.length - 1
  if (count < 3 || !track.name.endsWith('.quaternion')) return track
  const copy = track.clone()
  const q = new T.Quaternion(), a = new T.Quaternion(), b = new T.Quaternion()
  for (let i = 0; i < count; i++) {
    const at = (delta: number) => 4 * ((i + delta + count) % count)
    q.fromArray(track.values, at(0))
    // Symmetric five-tap binomial filter, with no phase delay.
    a.fromArray(track.values, at(-1)).slerp(b.fromArray(track.values, at(1)), .5)
    q.slerp(a, 8 / 14)
    a.fromArray(track.values, at(-2)).slerp(b.fromArray(track.values, at(2)), .5)
    q.slerp(a, 2 / 16).normalize().toArray(copy.values, 4 * i)
  }
  copy.values.copyWithin(4 * count, 0, 4)
  return copy
}

// On the two largest dragons the travel stroke sweeps below the ground
// at rest. Fold each wing partway toward its raised key on the upstroke.
// Only edit a copy, as the walk-in and attack clips share the source model.
function hoverWing(track: T.KeyframeTrack, phase: number, weight: number) {
  const folded = track.clone()
  const frame = Math.round(phase * (track.times.length - 1))
  const raised = new T.Quaternion().fromArray(track.values, frame * 4)
  const rotation = new T.Quaternion()
  for (let i = 0; i < track.values.length; i += 4) {
    rotation.fromArray(track.values, i).slerp(raised, weight).toArray(folded.values, i)
  }
  return folded
}

function hover(id: RigId, model: T.Object3D, base: T.AnimationClip) {
  const cycles = Math.round(4.2 / base.duration)
  const flight = new T.AnimationClip('flight', base.duration, base.tracks.map(source => {
    const track = softenFlight(source)
    if (id === 'FireDragon' && /^Wing_[LR]_01\.quaternion$/.test(track.name))
      return hoverWing(track, .65, .36)
    if (id === 'IceDragon' && /^Bone_[lr]_wings01\.quaternion$/.test(track.name))
      return hoverWing(track, .79, .26)
    return track
  }))
  const { move, bake } = idleTracks(model, flight, 0, cycles)
  const drone = id === 'Beamdrone' || id === 'Plasmodrone'
  // Keep the Hades wingbeats. A slower turn and counter-turn of the head
  // span several strokes so the gaze isn't bobbing at the flapping rate.
  move(id, t => [
    1.8 * cos(t * cycles) + 1.5 * sin(t),
    (drone ? 4 : 2) * sin(t),
    (drone ? 7 : 3) * sin(t + .6),
    (drone ? .023 : .047) * sin(t * cycles - .5) + .072 * sin(t - .6),
  ])
  if (id === 'GriffinRider') {
    move('Bip001_Head', t => [4 + 5 * listen(t), -6 * listen(t), -2 * cos(t)])
    move('Bip001_Spine1', t => [3 * sin(t * cycles - .6), 3 * sin(t), 0])
    move('Bip002_Head', t => [4 * sin(2*t), 5 * set(t), 2 * sin(t)])
    move('tail_01', t => [3 * sin(2*t), 10 * sin(t), 0])
  } else if (id === 'Plasmodrone') {
    move('Bone003', t => [6 * sin(2*t), 6 * sin(t - .5), 0])
    move('Bone005', t => [-9 * listen(t), -8 * sin(t - 1), 0])
  } else if (id === 'Beamdrone') {
    move('Bone002', t => [7 + 5 * sin(t) - 7 * set(t), 4 * listen(t), 0])
  } else {
    move(id === 'SkeletalDragon' ? 'Head_2' : 'Bip001_Head',
      t => [5 + 4 * breath(t) + 6 * listen(t), 4 * listen(t) - 3 * set(t), -3 * sin(t)])
    if (id === 'DragonPup') {
      move('Bone003', t => [-9 * beat(t, 2.6, .54), 0, 0])
      move('Bip001_R_UpperArm', t => [8 * sin(2*t), 0, 6 * sin(t)])
      move('Bip001_L_UpperArm', t => [8 * sin(2*t - .6), 0, -6 * sin(t)])
    } else if (id === 'SkeletalDragon') {
      move('Jaw_2', t => [-10 * listen(t), 0, 0])
      move('Tail1', t => [5 * sin(2*t), 14 * sin(t), 0])
      move('Tail2', t => [6 * sin(2*t - .81), 9 * sin(t - .65), 0])
    } else if (id === 'Sphinx') {
      move('Bone01', t => [4 * sin(2*t), 12 * sin(t), 0])
      move('Bone03', t => [6 * sin(2*t - .7), 10 * sin(t - .78), 0])
    } else if (id === 'FireDragon' || id === 'IceDragon') {
      move(id === 'FireDragon' ? 'Tail_01' : 'Bip001_Tail', t => [4 * sin(2*t), 12 * sin(t), 0])
      move(id === 'FireDragon' ? 'Tail_02' : 'Bip001_Tail1', t => [4 * sin(2*t - .56), 8 * sin(t - .75), 0])
      move(id === 'FireDragon' ? 'Bone007' : 'Bip001_jaw1', t => [-8 * set(t), 0, 0])
    }
  }
  return bake(base.duration * cycles)
}

export function idleClip(id: RigId, model: T.Object3D, base: T.AnimationClip, flying: boolean, phase: number) {
  if (flying) return hover(id, model, base)
  const { move, follow, plant, bake } = idleTracks(model, base, phase, 0)
  const [turn, gaze, twist = 0] = readyYaw[id] ?? [0, 0]
  if (turn) move(id, () => [0, turn, 0])
  // The gaze leads the gesture. Alternate a deliberate check of the line
  // with a smaller glance and let the shoulders settle between the two.
  const listen = (t: number) => beat(t, 2.34, 1.27) * (.72 + .28 * cos(t / 2 - 1.17))
  const set = (t: number) => beat(t, 4.86, 1.01) * (.72 - .28 * cos(t / 2 - 2.43))
  const breath = (t: number) => .75 * sin(2*t) + .16 * sin(4*t - .65) + .12 * sin(t / 2 + .7)
  const spine = 'Bip001_Spine1', head = 'Bip001_Head'
  const left = 'Bip001_L_UpperArm', right = 'Bip001_R_UpperArm'
  const grip = 'Bip001_L_Clavicle Bip001_R_Clavicle'
  const neck = 'Bip001_Neck'
  const chest = (t: number): [number, number, number, number] =>
    [3.8 * breath(t) - 2 * set(t), twist + 2.5 * sin(t), 2.2 * cos(t), .025 * breath(t - .12)]
  const watch = (t: number): [number, number, number] =>
    [8 - 2.8 * breath(t - .27) + 3 * listen(t), gaze + 4 * listen(t + .32) - 3 * set(t + .2), -2.6 * cos(t)]
  // Servo motion stops on a target, holds, then recenters. The head
  // acquires the target just before the heavier weapon turns.
  const track = (t: number) => 7 * beat(t, 2.25, .84) * (.76 + .24 * cos(t / 2 - 1.1))
    - 5 * beat(t, 4.55, .68)
  const scan = (t: number): [number, number, number] =>
    [6 + 3 * sin(t) - 5 * set(t), track(t) - 2 * sin(t), -2 * sin(t - .2)]
  const tail = (t: number): [number, number, number] => [4 * sin(2*t), 15 * sin(t), 2 * sin(t - .8)]
  switch (id) {
    case 'Archer':
      plant(.038)
      move(spine, t => [2 + 2.8 * breath(t), 3 * sin(t) - 4 * listen(t), 1.4 * cos(t), .018 * breath(t)])
      // Hold the arrow nocked, lift the bow to check the line, then ease
      // it back to low guard. The string and arrow remain on the hand rig.
      move(grip, t => [-6 + 20 * listen(t) + 2 * sin(2*t - 1), 4 + 3 * sin(t) - turn, 27 + 11 * listen(t)], neck)
      follow('Bip001_Prop1', 'Bip001_L_Hand')
      move(head, t => [20 - 2 * breath(t) - 5 * listen(t), gaze + 5 * listen(t + .38) - 4 * set(t), 15 - 5 * listen(t)])
      return bake(4.6)
    case 'Sniper':
      plant(.024)
      move(spine, t => [-2 + 2.8 * breath(t) - 5 * listen(t), 3 * cos(t), 3 * listen(t), .018 * breath(t)])
      move(grip, t => [-4 + 23 * listen(t) + 2 * sin(t - .7), 3 * sin(t) - turn, -5 * listen(t)], neck)
      follow('Bip001_Prop1', 'Bip001_R_Hand')
      move(head, t => [5 - 5 * listen(t + .26), gaze + 4 * set(t) - 3 * sin(t), -7 * listen(t)])
      move('Hair_01', t => [4 * sin(2*t - .6), 0, 4 * sin(t)])
      return bake(5.15)
    case 'Footman':
      plant(.023, true)
      move('Spine1', chest)
      move('Head', watch)
      move('R_Elbow', t => [19 + 15 * set(t) + 5 * sin(2*t - .5), 2 * sin(t), 0])
      move('L_Shoulder', t => [6 + 11 * listen(t), -4 * listen(t), 2 * sin(t)])
      move('L_Wrist', t => [0, -16 - 6 * listen(t - .18) - turn, -4 * sin(t)])
      follow('Shield', 'L_Wrist')
      move('Plume', t => [7 * sin(2*t - 1), -6 * listen(t - .32), 5 * sin(t)])
      return bake(4.25)
    case 'Valkyrie':
      plant(.024)
      move(neck, chest)
      move(head, watch)
      move(right, t => [6 + 6 * sin(2*t), 0, 5 * listen(t)])
      move(left, t => [5 + 7 * sin(2*t - 1), -4 * set(t), -4 * sin(t)])
      move('Bip001_R_Forearm', t => [14 + 21 * set(t), 0, 0])
      move('Bip001_L_Forearm', t => [6 + 13 * listen(t - .17), 0, -3 * sin(t)])
      follow('Bip001_Prop1', 'Bip001_R_Hand')
      follow('Bip001_Prop2', 'Bip001_L_Hand')
      return bake(3.73)
    case 'Boomerang':
      plant(.044)
      move(spine, chest)
      move(head, watch)
      move(right, t => [7 * sin(t) - 10 * listen(t), 14 - 9 * set(t), 12 + 5 * sin(t)])
      move('Bip001_R_Hand', t => [8 * sin(t) + 21 * set(t), -13 * set(t), 5 * sin(2*t)])
      move(left, t => [6 * sin(2*t - .7), 4 * sin(t), 0])
      move('hair_04', t => [5 * sin(2*t - 1), 9 * sin(t - .65), 0])
      return bake(3.56)
    case 'Blunderbuss':
      plant(.018)
      move(spine, chest)
      move(head, watch)
      move('Bip001_R_Forearm', t => [24 + 18 * listen(t) + 4 * sin(2*t - .7), 2 * sin(t), 0])
      follow('Bip001_Prop1', 'Bip001_R_Hand')
      move(left, t => [5 + 10 * listen(t - .29), 3 * sin(t), 0])
      return bake(4.42)
    case 'Cleric':
      plant(.018)
      move(spine, chest)
      move(head, t => [9 - 18 * listen(t), gaze - 7 * listen(t), -2 * sin(t)])
      move('Bip001_R_Forearm', t => [24 + 28 * listen(t + .3), -6 + 3 * sin(t), 3 * sin(t)])
      follow('Bip001_Prop1', 'Bip001_R_Hand')
      move(left, t => [7 + 5 * breath(t), 0, -7 * set(t)])
      move('Bip001_L_Forearm', t => [14 + 19 * set(t), 3 * sin(t), 0])
      return bake(5.25)
    case 'IceMage':
      plant(.026)
      move(spine, chest)
      move(head, watch)
      move(left, t => [6 * sin(2*t - .7), 3 * cos(t), -4 * listen(t)])
      move(right, t => [7 * sin(2*t), 5 * sin(t), 7 * set(t)])
      move('hair_01', t => [4 * sin(2*t - .9), 7 * sin(t - .5), 0])
      move('Bip001_L_Hand', t => [9 * listen(t - .23), 6 * sin(t), -6 * set(t)])
      return bake(4.86)
    case 'FireMage':
      plant(.017)
      move(spine, chest)
      move(head, t => [23 - 3 * breath(t), gaze + 2 * sin(t) - 2 * set(t), 15 + 3 * cos(t)])
      move(left, t => [10 + 16 * listen(t), -26 + 7 * set(t), -3 * cos(t)])
      move('Hair_01', t => [-4 * breath(t - .3), 7 * sin(t - .42), 3 * cos(t)])
      move('Hair_02', t => [4 * sin(2*t - .9), 6 * sin(t - .87), 0])
      move('Bip001_L_Hand', t => [8 * sin(2*t), 0, 16 * listen(t - .3)])
      move('Hat_01', t => [5 * sin(2*t - .9), 0, 6 * sin(t - .6)])
      move('Skirt_03', t => [2 * sin(2*t), 8 * sin(t), 0])
      return bake(4.04)
    case 'DarkMage':
      plant(.018)
      move(spine, chest)
      move(head, watch)
      move(left, t => [6 * sin(2*t - 1), 3 * cos(t), -8 * listen(t)])
      move(right, t => [9 * sin(2*t), -7 * sin(t), 9 * set(t)])
      move('Hemline_01', t => [4 * sin(2*t - .8), 6 * sin(t), 0])
      move('Bip001_R_Forearm', t => [11 * set(t - .15), 4 * sin(t), 5 * listen(t)])
      return bake(5.09)
    case 'Knight':
      move('Bip01_Spine1', chest)
      move('Bip01_Head', t => [-9 - 3 * breath(t), gaze + 4 * listen(t), -2 * cos(t)])
      move('Bip01_R_UpperArm', t => [4 * breath(t - .4) + 7 * listen(t), 0, 0])
      follow('Bip01_Prop1', 'Bip01_R_Hand')
      move('Bip02_Neck', t => [4 * breath(t - .2) - 8 * set(t), 3 * sin(t), 0])
      move('Bip02_Head', t => [5 * breath(t) - 9 * set(t - .26), 3 * sin(t), 3 * listen(t)])
      move('MaWei01', tail)
      move('MaWei02', t => [3 * sin(t), 12 * sin(t - .9), 0])
      return bake(4.85)
    case 'Boomwalker':
      move('Bone001', t => [6 + 4 * sin(t), track(t + .14), 0])
      move('Bone002', t => [4 * breath(t), .65 * track(t - .18), 5 * sin(t), .03 * breath(t)])
      return bake(2.86)
    case 'Burstbot':
      move('Bone023', scan)
      move('Bone024', t => [3 * sin(t), track(t + .22), 0])
      return bake(3.69)
    case 'Firespout':
      move('bone00', t => [2.8 * breath(t), 2 * sin(t), 0, .026 * breath(t)])
      move('bone01', scan)
      return bake(3.27)
    case 'Sentry':
    case 'SentryFixed':
      move('Bone007', t => [5 * sin(2*t) - 6 * set(t), track(t), 0])
      move('Bone003', t => [0, -6 * sin(t - .4), 0, .026 * breath(t) + .018 * set(t)])
      return bake(4.27)
    case 'Piercebot':
      move('Bone001', t => [3 + 4 * breath(t), track(t), 0, .022 * breath(t)])
      return bake(4.12)
    case 'Slicebot':
      plant(.026)
      move(spine, t => [2 * breath(t), -3 * sin(t), 2 * sin(2*t), .017 * breath(t)])
      move(head, t => [13 + 3 * sin(t), gaze + track(t + .2), -3 * sin(t)])
      move(left, t => [12 * listen(t), 3 * sin(t), -4 * sin(2*t)])
      move(right, t => [12 * set(t), -3 * sin(t), 4 * sin(2*t - 1)])
      move('Bip001_L_Forearm', t => [5 + 13 * set(t), -8 * listen(t), 0])
      move('Bip001_R_Forearm', t => [5 + 16 * listen(t), 8 * set(t), 0])
      return bake(3.18)
    case 'Fixomatic':
      plant(.027)
      move(spine, t => [2 * sin(2*t), 4 * sin(t), 4 * cos(t), .019 * breath(t)])
      move(head, t => [4 * sin(2*t) - 8 * set(t), gaze + 4 * listen(t), 11 * set(t)])
      move(left, t => [9 + 10 * set(t), 0, -6 * sin(t)])
      move(right, t => [12 + 15 * listen(t), 0, 6 * sin(t)])
      move('Bip001_R_Forearm', t => [28 + 24 * listen(t - .18), 0, 0])
      move('Bip001_L_Forearm', t => [12 + 12 * set(t), 0, 0])
      move('Bip001_R_Hand', t => [0, 18 * listen(t - .4) - 5 * sin(2*t), 0])
      return bake(3.03)
    case 'Arclight':
    case 'DarkGolem':
    case 'IceGolem': {
      const ice = id === 'IceGolem'
      plant(id === 'Arclight' ? .023 : .036)
      move(spine, t => [3 * breath(t), 2 * sin(t), 1.6 * cos(t), .027 * breath(t)])
      if (id !== 'DarkGolem') move(head, scan)
      move(left, t => [5 * sin(2*t - 1) + 8 * listen(t), 0, -3 * cos(t)])
      move(right, t => [5 * sin(2*t - .4) + 8 * set(t), 0, 3 * cos(t)])
      move('Bip001_L_Forearm', t => [9 + 14 * listen(t - .27), 4 * sin(t), 0])
      move('Bip001_R_Forearm', t => [12 + 11 * set(t - .24), -4 * sin(t), 0])
      move(ice ? 'Bone002' : 'Bone001', t => [5 * listen(t), 0, 0, .027 * breath(t - .35)])
      move(ice ? 'Bone001' : 'Bone001(mirrored)', t => [5 * set(t), 0, 0, .027 * breath(t - .68)])
      return bake(ice ? 5.23 : id === 'Arclight' ? 3.87 : 4.7)
    }
    case 'Alligator':
      move(head, t => [10 + 4 * sin(2*t) + 6 * listen(t), 6 * sin(t), 0, .016 * (1 + sin(2*t))])
      move('Bip001_xiaba', t => [-10 * listen(t - .23) - 4 * set(t), 0, 0])
      move('Bip001_Tail', t => [0, 13 * sin(t), 0])
      move('Bip001_Tail2', t => [0, 11 * sin(t - .78), 0])
      move('Bip001_Tail4', t => [4 * sin(2*t - .6), 12 * sin(t - 1.46), 0])
      return bake(3.85)
    case 'Squirrel':
      move(spine, t => [9 + 5 * breath(t) + 7 * listen(t), 5 * sin(t), 2.5 * cos(t), .023 * breath(t)])
      move(head, t => [6 - 3 * breath(t) - 7 * set(t), gaze + 4 * listen(t + .34), 6 * set(t)])
      move('Bone004', tail)
      move('Bone005', t => [8 * sin(2*t - 1), 12 * sin(t - .9), 0])
      move('Bone011', t => [12 * beat(t, 2, .36), 0, 5 * set(t)])
      move('Bone001', t => [11 * beat(t, 2.32, .36), 0, -5 * set(t)])
      move(right, t => [6 * breath(t) + 16 * listen(t), 0, 3 * sin(t)])
      move('Bip001_R_Forearm', t => [15 + 16 * listen(t - .16), 0, 4 * sin(t)])
      return bake(2.79)
    case 'ShadowWolf':
      move('Bip01_Neck', t => [9 + 5 * breath(t), 4 * sin(t), 0, .023 * breath(t)])
      move('Bip01_Head', t => [4 - 10 * set(t) + 4 * listen(t), gaze + 4 * listen(t), -4 * listen(t)])
      move('B_bone02', t => [-8 + 4 * sin(2*t), 15 * sin(t), 2 * sin(t - .8)])
      move('B_bone04', t => [8 * sin(2*t - .9), 16 * sin(t - .87), 0])
      move('B_bone05', t => [-6 * sin(2*t - 1.2), 8 * sin(t - 1.39), 0])
      return bake(3.34)
    case 'Toad':
    case 'Infector':
      // Pivot above the load-bearing front legs.
      move(head, t => [7 + 5 * breath(t) + 5 * listen(t), 6 * sin(t), 3 * cos(t), .033 * breath(t)])
      if (id === 'Infector') {
        move('Bone001', tail)
        move('Bone003', t => [9 * sin(2*t - .8), 11 * sin(t - .76), 0])
      } else {
        move('Bone007', t => [-12 * listen(t - .18) - 5 * set(t), 0, 0, -.026 * breath(t)])
      }
      return bake(id === 'Toad' ? 3.2 : 3.79)
    case 'Mushroom':
      plant(.016)
      move(spine, t => [4 * breath(t), 5 * sin(t), 4 * cos(t), .034 * breath(t)])
      move(head, t => [5 - 4 * breath(t - .42), gaze + 3 * listen(t), -6 * cos(t - .45)])
      move(left, t => [9 + 7 * sin(t) + 4 * breath(t), 0, -11 - 4 * sin(2*t)])
      move(right, t => [6 - 7 * sin(t) + 4 * breath(t), 0, 7 + 4 * sin(2*t)])
      move('Bone001', t => [7 * sin(2*t - .64), 0, 4 * listen(t)])
      move('Bone001(mirrored)', t => [6 * sin(2*t - .92), 0, -5 * set(t)])
      return bake(3.55)
    case 'Spider':
      move(spine, chest)
      move(head, t => [5 + 3 * breath(t), gaze + 5 * listen(t + .2) - 4 * set(t), -6 * sin(t)])
      move(left, t => [7 * sin(2*t), 5 * cos(t), -8 * set(t)])
      move(right, t => [9 * sin(2*t - .9), -5 * cos(t), 10 * listen(t)])
      move('Bip001_L_Forearm', t => [12 * set(t - .28), 4 * sin(t), 0])
      move('Bip001_R_Forearm', t => [14 * listen(t - .24), -4 * sin(t), 0])
      return bake(3.08)
    case 'SlimeGiant':
      move('Bone007', t => [4 * breath(t), 3 * cos(t), 4 * sin(t), .042 * breath(t)])
      move('Bone008', t => [-4 * sin(2*t - 1), 5 * sin(t), -3 * sin(t - .6), .059 * sin(2*t - .72)])
      move('Bone010', t => [-10 * listen(t), 0, 0, .04 * sin(2*t - 1.2)])
      return bake(3.39)
    case 'Treant':
      move('Spine1', chest)
      move('Head', watch)
      move('L_Top', t => [5 * sin(t), 0, 5 * sin(2*t - .8)])
      move('R_Top', t => [5 * sin(t - .3), 0, 5 * sin(2*t - 1.3)])
      move('L_Shoulder', t => [4 * sin(2*t - .85), 0, -4 * listen(t)])
      move('R_Shoulder', t => [4 * sin(2*t - .49), 0, 4 * set(t)])
      move('L_Elbow', t => [8 * listen(t - .3), 0, -3 * sin(t)])
      move('R_Elbow', t => [9 * set(t - .28), 0, 3 * sin(t)])
      return bake(5.46)
    case 'Zombie':
      plant(.037)
      move(spine, t => [-6 + 5 * breath(t), 8 * sin(t), -5 * cos(t), .022 * breath(t)])
      move(head, t => [9 - 4 * breath(t - .56), gaze - 8 * sin(t - .62), 9 * listen(t) - 3 * set(t)])
      move(left, t => [6 + 10 * cos(t), 0, 3 * sin(t)])
      move(right, t => [7 - 10 * cos(t), 0, -3 * sin(t)])
      move('Bone001', t => [-7 * listen(t), 0, 0])
      return bake(3.9)
    case 'BoneArcher':
      plant(.028)
      move(spine, t => [9 + 4 * breath(t), 3 * sin(t), -2 * sin(t), .02 * breath(t)])
      move(head, t => [11 - 5 * set(t), gaze + 4 * listen(t), 5 * sin(t - .36)])
      move(right, t => [10 + 13 * listen(t), 31 - 8 * sin(t), 3 * sin(2*t)])
      move('Bip001_R_Forearm', t => [11 * listen(t), -9 * sin(t), 28 + 7 * set(t)])
      move('Bip001_R_Hand', t => [28 + 8 * listen(t), -27, 2 * sin(t)])
      move(left, t => [5 * sin(t), 0, -4 * listen(t)])
      follow('Point003', 'Bip001_L_Hand')
      return bake(3.67)
    case 'Succubus':
      plant(.03)
      move(spine, chest)
      move(head, t => [-6 - 3 * breath(t), gaze + 4 * listen(t + .3) - 3 * set(t), 4 * cos(t)])
      move('Bip001_R_Forearm', t => [34 + 18 * listen(t), 0, 6 * sin(t)])
      move('Bip001_L_Forearm', t => [19 + 14 * set(t), 0, -5 * sin(t)])
      move('Bone01', t => [4 * sin(t), 13 * sin(2*t) - 11 * listen(t), 0])
      move('Bone02', t => [4 * sin(t), -13 * sin(2*t) + 11 * listen(t), 0])
      move('Bone03', t => [0, 8 * sin(2*t - .64), -4 * sin(t)])
      move('Bone04', t => [0, -8 * sin(2*t - .64), 4 * sin(t)])
      move('Bone13', tail)
      move('Bone14', t => [4 * sin(t), 13 * sin(t - .8), 0])
      return bake(4.75)
    case 'FallenMage':
    case 'Soulfire':
    case 'Reaper':
    case 'Banshee':
      move(id, t => [0, 1.5 * sin(t), 1.8 * cos(t), .078 * (1 + sin(2*t - .7))])
      move(id === 'FallenMage' ? 'Bip001_Spine' : spine, chest)
      move(head, watch)
      if (id === 'Reaper') {
        // Raise the blade side of the grip so the swept tip clears the
        // ground even at the bottom of the float.
        move(grip, t => [9 + 7 * sin(t - .7) + 5 * listen(t), 5 * sin(t), -10 - 3 * set(t), .036], neck)
        follow('Bone040', 'Bip001_L_Hand')
        return bake(4.85)
      }
      move(left, t => [6 * sin(2*t - .8), 3 * sin(t), -7 * listen(t)])
      move(right, t => [6 * sin(2*t - .5), -3 * sin(t), 7 * listen(t)])
      if (id === 'Banshee') {
        move('Bone001', t => [-6 * sin(2*t), 8 * sin(t - .68), 0])
        move('Bone003', t => [-5 * sin(2*t - 1.2), 11 * sin(t - 1.36), 0])
        move('Bip001_L_Hand', t => [9 * listen(t - .38), 0, -8 * sin(t)])
        move('Bip001_R_Hand', t => [12 * set(t - .27), 0, 8 * sin(t - .4)])
      } else if (id === 'Soulfire') {
        move('Bip001_R_Forearm', t => [13 * listen(t - .22), 5 * sin(t), 0])
      } else {
        move('Bip001_L_Forearm', t => [17 * set(t - .26), 3 * sin(t), 0])
      }
      return bake(id === 'Soulfire' ? 3.43 : id === 'Banshee' ? 5.21 : 4.63)
    case 'Necromancer':
      move('Waist', t => [0, 1.5 * sin(t), 2 * cos(t), .054 * sin(2*t - .46)])
      move('Spine1', chest)
      move('Head_2', watch)
      move('L_Shoulder', t => [7 * sin(t), 0, -6 * listen(t)])
      move('R_Wrist', t => [7 + 14 * set(t), 4 * sin(t), 0])
      move('Jaw_2', t => [-10 * listen(t) - 6 * set(t), 0, 0])
      move('Dress1', t => [3 * sin(2*t - 1), 5 * sin(t), 0])
      return bake(4.52)
    case 'DeathKnight':
      move('Knight_Torso', chest)
      move('Knight_Head_2', watch)
      move('L_Knight_Elbow', t => [4 * breath(t) + 7 * listen(t), 0, 0])
      move('Horse_Neck', t => [6 * breath(t) - 12 * set(t), 6 * sin(t), 0])
      move('Horse_Jaw_2', t => [-9 * set(t), 0, 0])
      move('Horse_Tail_1', tail)
      move('Horse_Tail_2', t => [3 * sin(2*t), 10 * sin(t - .72), 0])
      return bake(5.15)
    case 'FrostLich':
      move('Bone009 Bone015 Bone016 Bone016(mirrored)', t => [2 * cos(t), 6 * sin(t), 3 * sin(t), .061 * breath(t)])
      move('Bone018', t => [14 * listen(t), -6 * sin(t), 4 * cos(t)])
      move('Bone018(mirrored)', t => [18 * set(t), 6 * sin(t), -4 * cos(t)])
      move('Bone038', t => [-9 * listen(t), 0, 0])
      return bake(4.73)
    default:
      throw new Error(`Missing ground idle for ${id}`)
  }
}
