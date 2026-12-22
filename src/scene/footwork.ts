import * as T from 'three'

type Joint = (name: string) => T.Object3D
type Register = (nodes: T.Object3D[]) => T.Matrix4

// Two-bone IK in the standing frame. Move the pelvis between the feet,
// bend each knee in its original plane and counter-rotate the ankle so
// the sole keeps its position and orientation. Run only when baking a clip.
export function footwork(joint: Joint, register: Register, footman: boolean, amplitude: number) {
  const pelvis = register([joint(footman ? 'Waist' : 'Bip001_Pelvis')])
  const offset = new T.Vector3()
  const start = (node: T.Object3D) => node.getWorldPosition(new T.Vector3())

  function leg(side: 'L_' | 'R_') {
    const prefix = (footman ? '' : 'Bip001_') + side
    const thigh = joint(prefix + (footman ? 'Hip' : 'Thigh'))
    const calf = joint(prefix + (footman ? 'Knee' : 'Calf'))
    const foot = joint(prefix + (footman ? 'Ankle' : 'Foot'))
    const hip = start(thigh), knee = start(calf), ankle = start(foot)
    const upper = knee.clone().sub(hip), lower = ankle.clone().sub(knee)
    const a = upper.length(), b = lower.length()
    upper.normalize()
    lower.normalize()
    const plane = new T.Vector3().crossVectors(upper, lower).normalize()
    const axis = new T.Vector3(), bend = new T.Vector3(), v = new T.Vector3()
    const thighTurn = new T.Quaternion(), shinTurn = new T.Quaternion()
    const q = new T.Quaternion(), pivot = new T.Vector3()
    const hipMotion = register([thigh]), kneeMotion = register([calf]), footMotion = register([foot])
    function turn(matrix: T.Matrix4, at: T.Vector3, rotation: T.Quaternion) {
      matrix.makeRotationFromQuaternion(rotation)
      matrix.setPosition(pivot.copy(at).applyQuaternion(rotation).negate().add(at))
    }
    function solve() {
      axis.subVectors(ankle, hip).sub(offset)
      const distance = axis.length()
      axis.normalize()
      // The knee lies on the circle where the two fixed-length segments meet.
      const along = (a*a - b*b + distance*distance) / (2 * distance)
      const radius = Math.sqrt(Math.max(0, a*a - along*along))
      bend.crossVectors(axis, plane).normalize().multiplyScalar(radius).addScaledVector(axis, along)
      thighTurn.setFromUnitVectors(upper, v.copy(bend).normalize())
      shinTurn.setFromUnitVectors(lower, v.copy(axis).multiplyScalar(distance).sub(bend).normalize())
      turn(hipMotion, hip, thighTurn)
      turn(kneeMotion, knee, q.copy(thighTurn).invert().multiply(shinTurn))
      turn(footMotion, ankle, q.copy(shinTurn).invert())
    }
    // Limit upward travel before a straight leg would lift the heel.
    function limit() {
      v.subVectors(ankle, hip).sub(offset)
      const maxHeight = Math.sqrt(Math.max(0, (a + b) ** 2 - v.x*v.x - v.z*v.z))
      offset.y = Math.min(offset.y, maxHeight + ankle.y - hip.y)
    }
    return { ankle, solve, limit }
  }
  const left = leg('L_'), right = leg('R_')
  const across = right.ankle.clone().sub(left.ankle).setY(0).normalize()
  return (t: number) => {
    // Settle into the supporting leg before the shoulders turn, then
    // shift slightly forward on the second pass without moving the feet.
    offset.copy(across).multiplyScalar(amplitude * (.78 * Math.sin(t - .64) + .22 * Math.sin(t / 2)))
    offset.z -= amplitude * .32 * Math.sin(t - .34)
    offset.y = amplitude * (.28 * Math.sin(2*t - .53) - .41 + .09 * Math.cos(t / 2))
    left.limit()
    right.limit()
    pelvis.makeTranslation(offset.x, offset.y, offset.z)
    left.solve()
    right.solve()
  }
}
