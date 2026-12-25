import * as T from 'three'

// A few drifting leaves in the corners give depth without crossing the front line.
export function leaves(scene: T.Scene) {
  const shape = new T.OctahedronGeometry(1,0).scale(.091,.01,.038)
  const items = new T.InstancedMesh(shape, new T.MeshBasicMaterial(), 90)
  items.frustumCulled = false
  const dummy = new T.Object3D()
  const dust = 68
  for (let i=0; i<dust; i++) {
    items.setColorAt(i, new T.Color([0xd9f266,0x5bb050,0x98cf69,0xffea8b,0x6fb535][i%5]))
  }
  const gold = new T.Color(0xffe293).multiplyScalar(2.6)
  for (let i=dust; i<items.count; i++) items.setColorAt(i, gold)
  scene.add(items)
  let span = 0, vertical = 0
  return (t: number, width: number, height: number) => {
    // Settled leaves only move when the field is resized.
    const resized = width !== span || height !== vertical
    span = width
    vertical = height
    for (let i=0; i<(resized ? dust : 22); i++) {
      const p = i<22 ? (t*(.1+.03*Math.sin(i))+.214*i)%1 : 1
      const d = Math.sin(12.3*i)
      const z = Math.cos(53.7*i)*height*.36
      dummy.position.set((i%2 ? 1 : -1)*width*(.38+.12*d+.066*Math.sin(p*5+i)),.039+4*(1-p),z-.68*Math.cos(p*5+i))
      dummy.rotation.set(3*Math.sin(p*8+i)*(1-p),i+p*9,.92*Math.sin(2*i+p*24)*(1-p))
      dummy.scale.setScalar((.79+d*.32)*(p<1 ? Math.sin(Math.PI*p)**.48 : 1))
      dummy.updateMatrix()
      items.setMatrixAt(i, dummy.matrix)
    }
    // Reuse the leaf mesh and draw call for flecks of pollen in the sun.
    for (let i=dust; i<items.count; i++) {
      const p = (i*.618 + t*(.055+.013*Math.sin(i)))%1
      const x = .38*Math.sin(i*4.8) - .07*p + .025*Math.sin(i+t*.84)
      dummy.position.set(width*x, (.29-.27*p)*height, -.12*height)
      dummy.rotation.set(.75, i+t*.36, .6)
      const size = (.23+.11*Math.sin(i+t*2))*Math.sin(p*Math.PI)
      dummy.scale.set(size, size*6, size*2)
      dummy.updateMatrix()
      items.setMatrixAt(i,dummy.matrix)
    }
    items.instanceMatrix.needsUpdate=true
  }
}
