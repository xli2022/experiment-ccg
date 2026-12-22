import * as T from 'three'

// A few drifting leaves in the corners give depth without crossing the front line.
export function leaves(scene: T.Scene) {
  const shape = new T.OctahedronGeometry(1,0).scale(.091,.01,.038)
  const items = new T.InstancedMesh(shape, new T.MeshBasicMaterial(), 90)
  items.frustumCulled = false
  const dummy = new T.Object3D()
  for (let i=0; i<items.count; i++) {
    items.setColorAt(i, new T.Color([0xd9f266,0x5bb050,0x98cf69,0xffea8b,0x6fb535][i%5]))
  }
  scene.add(items)
  return (t: number, width: number, height: number) => {
    for (let i=0; i<items.count; i++) {
      const p = i<22 ? (t*(.1+.03*Math.sin(i))+.214*i)%1 : 1
      const d = Math.sin(12.3*i)
      const z = Math.cos(53.7*i)*height*.36
      dummy.position.set((i%2 ? 1 : -1)*width*(.38+.12*d+.066*Math.sin(p*5+i)),.039+4*(1-p),z-.68*Math.cos(p*5+i))
      dummy.rotation.set(3*Math.sin(p*8+i)*(1-p),i+p*9,.92*Math.sin(2*i+p*24)*(1-p))
      dummy.scale.setScalar((.79+d*.32)*(p<1 ? Math.sin(Math.PI*p)**.48 : 1))
      dummy.updateMatrix()
      items.setMatrixAt(i, dummy.matrix)
    }
    items.instanceMatrix.needsUpdate=true
  }
}
