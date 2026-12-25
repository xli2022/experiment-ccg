import { MathUtils, OrthographicCamera, Vector3 } from 'three'
import type { Fighter, Frame } from '../battle.ts'

export const hitAt = .51
export const releaseAt = .251
export const clamp = (n: number) => MathUtils.clamp(n, 0, 1)
export const smooth = (t: number) => MathUtils.smoothstep(t, 0, 1)

// Both sides store the lead first. Allies face right, with their reserves
// extending left in the same order shown on the preparation screen.
export const flank = (side: number) => side === 0 ? -1 : 1
// A small turn toward the camera keeps faces visible at every rank.
export const lineupYaw = (side: number) => flank(side) * (Math.PI / 2 + .38)

const spacing = 1.68
const lead = 2.06

export type Space = { front: number; back: number; top: number }

export function lens(width: number, height: number, frames: Frame[] = [], sizes = new Map<number, Space>()) {
  const aspect = width / height
  const portrait = aspect < 1.07
  // One horizontal lane on all screens. Frame the largest formation once so
  // defeats and summons never change the camera or the distance between leads.
  const lanes = new Map<Fighter[], number[]>()
  // Reserve room for either squad's longest reach even if those units never
  // meet. A star upgrade can change who survives to fight at the front.
  const reach = [0, 0]
  for (const { lines } of frames) for (const side of [0, 1]) {
    for (const unit of lines[side]) reach[side] = Math.max(reach[side], sizes.get(unit.key)!.front)
  }
  const first = Math.max(lead, (reach[0] + reach[1] + .16) / 2)
  let edge = first + (frames.length ? 2 : 4) * spacing + 1.22
  let tallest = 0
  for (const frame of frames) for (const line of frame.lines) {
    const positions: number[] = []
    let x = first
    let previous = 0
    for (const unit of line) {
      const { front, back, top } = sizes.get(unit.key)!
      // Preserve regular slots where possible. A longer tail, weapon or
      // wingspan needs more space, never a smaller version of the model.
      if (positions.length) x += Math.max(spacing, previous + front + .08)
      positions.push(x)
      previous = back
      tallest = Math.max(tallest, top)
      edge = Math.max(edge, x + Math.max(1.22, back + .55))
    }
    lanes.set(line, positions)
  }
  const span = Math.max(edge * 2, aspect * Math.max(9.1, tallest * 2.34))
  const vertical = span / aspect
  const angle = MathUtils.degToRad(portrait ? 36 : 29)
  const camera = new OrthographicCamera(-span / 2, span / 2, vertical / 2, -vertical / 2, .1, 100)
  const horizon = portrait ? .555 : .606
  const aim = vertical * (horizon - .5) / Math.cos(angle)
  camera.position.set(0, aim + 25 * Math.sin(angle), 25 * Math.cos(angle))
  camera.lookAt(0, aim, 0)
  camera.updateMatrixWorld()
  function position(side: number, index: number, line?: Fighter[]) {
    const x = line ? lanes.get(line)![index] : first + index * spacing
    return new Vector3(flank(side) * x, 0, 0)
  }
  return { camera, width, height, span, vertical, portrait, position, slotWidth: spacing * width / span }
}
export type Lens = ReturnType<typeof lens>

// Combat resolves pulls, defeats and summons in each line. Keep every actor
// at that exact rank, and animate survivors from their previous positions.
export function formation(frames: Frame[]) {
  let slots = new Map<number, number>()
  return frames.map((frame, index) => {
    const previous = slots
    slots = new Map()
    for (const line of frame.lines) {
      line.forEach((u, rank) => slots.set(u.key, rank))
    }
    const moving = Array.from(slots).some(([key, slot]) => previous.get(key) !== slot)
    const advance = !index ? .82 : moving ? .48 : 0
    const act = { ready: 1.38, clash: 1.36, skill: 1.12, finish: .83 }[frame.kind]
    return { slots, previous, advance, act, duration: advance + act }
  })
}
