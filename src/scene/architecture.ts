import * as T from 'three'

type Point = [number, number, number]

// A single mesh per verge. Each plant has a raised centre vein, folded
// blades and tips that bend further than the roots in the breeze.
export function meadow(near: boolean) {
  const vertices: number[] = [], colors: number[] = [], wind: number[] = []
  let seed = near ? 434 : 721
  function rand() {
    seed = Math.imul(seed, 1664525) + 1013904223
    return (seed >>> 0) / 4294967296
  }
  function vertex(p: Point, color: T.Color, brightness: number, sway: number) {
    vertices.push(...p)
    colors.push(color.r * brightness, color.g * brightness, color.b * brightness)
    wind.push(sway)
  }

  const palette = near ? [0x226668,0x579a51,0x18746a,0x268679,0x264f62] :
    [0x429361,0x77b95a,0x549649,0x9fbd54,0x286656]
  for (let i = 0; i < 445; i++) {
    const x = rand()*21-10.5
    const z = near ? .08+rand()*1.9 : rand()*.61
    const height = (.27 + rand()*.3 + .13*Math.sin(3*x)) *
      (.61 + Math.pow(x*.095, 4)) * (near ? 1.85 : .93)
    const tint = new T.Color(palette[Math.floor(rand()*palette.length)])
    if (near && z > .5) tint.multiplyScalar(.47)
    const base: Point = [x, -.06, z]
    for (let j=0; j<7; j++) {
      const angle = j*.897 + rand()*.48
      const h = height*(.65+rand()*.6)
      const spread = h*(.44+.88*rand())
      const dx = Math.cos(angle), dz = Math.sin(angle)
      const width = h*(.12+rand()*.16)
      const tip: Point = [x+dx*spread, h*.91, z+dz*spread]
      const mid: Point = [x+dx*spread*.4, h*.75, z+dz*spread*.4]
      for(const side of [-1,1]) {
        const edge: Point = [mid[0]+side*dz*width, h*.48, mid[2]-side*dx*width]
        const light = side === 1 ? 1.05 : .72
        vertex(base,tint,.14,0)
        vertex(edge,tint,light*.61,h*.4)
        vertex(mid,tint,light,h*.58)
        vertex(mid,tint,light,h*.58)
        vertex(edge,tint,light*.61,h*.4)
        vertex(tip,tint,light*1.39,h)
      }
    }
    if (rand() > .14 || (near && Math.abs(x) < 3)) continue
    const y = height*.98, r = .05 + rand()*.071
    const bloom = new T.Color(rand() < .46 ? 0x5dbfff : 0xfff3d6)
    const pollen = new T.Color(0xffd340)
    for (let k=0; k<10; k++) {
      vertex([x,y,z],pollen,1.4,y)
      for (const a of [k,k+1]) {
        const d = a%2 ? r : r*.55
        vertex([x+d*Math.cos(a*.628),y+d*Math.sin(a*.628),z+.04],bloom,1.45,y)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setAttribute('wind',new T.Float32BufferAttribute(wind,1))
  geometry.computeVertexNormals()
  const time = {value:0}
  const mat = new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,emissive:near ? 0x071527 : 0x192e39})
  mat.onBeforeCompile = shader => {
    shader.uniforms.time = time
    shader.vertexShader = 'uniform float time; attribute float wind;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `
        vec3 transformed=position;
        transformed.x += wind*(.09*sin(2.2*time-position.x*1.6)+.04*sin(4.*time-position.z*5.));
      `)
  }
  const bank = new T.Mesh(geometry,mat)
  return {bank, sway(t: number){time.value=t}}
}

export function cairn(side: number) {
  const group = new T.Group()
  const rocks = new T.InstancedMesh(new T.DodecahedronGeometry(1),
    new T.MeshLambertMaterial({ color:0x758099, flatShading:true }), 7)
  rocks.castShadow = true
  const block = new T.Object3D()
  for (let i=0; i<rocks.count; i++) {
    block.position.set(.42*Math.sin(i*5.1),.07+.047*i,.28*Math.cos(i*1.52))
    block.scale.set(.42-i*.035,.18+.09*Math.sin(i)**2,.37)
    block.rotation.set(i*.03,i*.65,Math.cos(i)*.21)
    block.updateMatrix()
    rocks.setMatrixAt(i, block.matrix)
    rocks.setColorAt(i, new T.Color().setScalar(.69 + i*.067))
  }
  const quartz = new T.MeshPhongMaterial({
    color:side < 0 ? 0x23ccff : 0xff6338, emissive:side < 0 ? 0x0868c7 : 0xc7311d,
    specular:0xfffbe6, shininess:15, flatShading:true,
  })
  const quartzCluster = new T.InstancedMesh(new T.OctahedronGeometry(),quartz,3)
  const crystal = new T.Object3D()
  for (let i=0;i<quartzCluster.count;i++) {
    crystal.position.set(side*(.26+.19*i),.34,.23)
    crystal.scale.set(.15,i===1?.54:.33,.15)
    crystal.rotation.set(.2,.73*i,-side*(i*.42-.18))
    crystal.updateMatrix()
    quartzCluster.setMatrixAt(i, crystal.matrix)
  }
  group.add(rocks,quartzCluster)
  const wood = new T.MeshLambertMaterial({color:0x663b26})
  const pole = new T.Mesh(new T.CylinderGeometry(.032,.064,2.14,6),wood)
  pole.position.set(.063*side,1.1,0)
  pole.rotation.z = -.064*side
  group.add(pole)
  const cap = new T.Mesh(new T.OctahedronGeometry(.11), new T.MeshLambertMaterial({color:0xffb630,flatShading:true}))
  cap.position.set(.136*side,2.21,0)
  cap.scale.y=1.55
  group.add(cap)
  return group
}
