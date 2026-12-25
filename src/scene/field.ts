import * as T from 'three'
import { asset } from '../assets.ts'
import { cairn, meadow } from './architecture.ts'
import { leaves } from './atmosphere.ts'
import type { Lens } from './view.ts'

export function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function pennant(side: number) {
  const map = paint(384,192,ctx=>{
    const shape = (color:string, points:number[])=>{
      ctx.beginPath()
      for(let i=0;i<points.length;i+=2) ctx.lineTo(points[i],points[i+1])
      ctx.fillStyle=color
      ctx.fill()
    }
    shape('#935527',[0,0,384,2,294,82,364,75,275,118,384,185,0,189])
    shape(side<0?'#2185f5':'#f33c36',[0,5,358,7,268,90,325,85,248,113,356,177,0,183])
    shape(side<0?'#2161a5':'#bd2736',[0,152,300,147,356,177,0,183])
    shape('#fff3c2',[48,49,93,73,121,27,152,70,196,41,174,124,73,128])
    shape('#fff3c2',[75,137,174,133,174,143,78,147])
    ctx.fillStyle='#37243a'
    ctx.fillRect(105,90,10,19)
    ctx.fillRect(135,89,10,19)
  })
  const cloth = new T.Mesh(new T.PlaneGeometry(1.85,1.02,28,4),
    new T.MeshPhongMaterial({map, color:0xecf0ff, shininess:12, specular:0x151b2a, alphaTest:.4, side:T.DoubleSide}))
  cloth.position.set(side*1.035,1.53,0)
  cloth.scale.x=side
  const vertices=cloth.geometry.attributes.position
  const rest=vertices.array.slice()
  function wave(t:number) {
    for(let i=0;i<vertices.count;i++) {
      const x=rest[3*i], y=rest[3*i+1], f=.5+x/1.85
      const phase=5*t-6*f+side*1.9+y*.48
      vertices.setXYZ(i,x+.042*f*Math.sin(phase),y+f*(.12*Math.sin(phase)-.12),f*.23*Math.cos(phase))
    }
    vertices.needsUpdate=true
    cloth.geometry.computeVertexNormals()
  }
  const pole=cairn(side)
  pole.add(cloth)
  return {pole,wave}
}

// Hades' forest arena is painted lengthwise. Turn it across the screen and
// sample the interior clearing, keeping its round stone inlay at the clash.
function forestPath() {
  // Bake the soft patches of canopy shade into the path once. Lighting
  // stays attached to the ground as the camera pushes in for a strike.
  const plane = new T.PlaneGeometry(1, 1, 96, 40)
  const uv = plane.attributes.uv
  const tint = new T.BufferAttribute(new Float32Array(uv.count * 3), 3)
  const shade = new T.Color(0x6781ae), sun = new T.Color(0xffebba)
  const color = new T.Color()
  for (let i = 0; i < uv.count; i++) {
    const x = uv.getX(i) - .5
    const z = .58 - uv.getY(i)
    const along = .542 + x * (.48 - .125*x)
    uv.setXY(i, .5 + z*.39, 1 - along)
    const u = x + z*.18
    const leaves = Math.sin(30*u+Math.sin(z*20)) * Math.cos(11*z-5*x)
      + .48*Math.cos(75*u+26*z) + .23*Math.sin(119*u-62*z)
    const clearing = Math.exp(-14*u*u - 18*z*z)
    const light = T.MathUtils.smoothstep(.39 + .62*clearing + .22*leaves - z*z*1.85, 0, 1)
    color.lerpColors(shade, sun, light).multiplyScalar(.69 + .26*clearing)
    tint.setXYZ(i, color.r, color.g, color.b)
  }
  plane.setAttribute('color', tint)
  const stone = new T.MeshLambertMaterial({ vertexColors: true })
  const floor = new T.Mesh(plane, stone)
  const tiles = new T.TextureLoader().loadAsync(asset('art/arena6.webp')).then(texture => {
    texture.colorSpace = T.SRGBColorSpace
    texture.anisotropy = 8
    stone.map = texture
    stone.needsUpdate = true
  })
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  return { floor, tiles }
}

// A translucent curtain just in front of the ridge puts the shafts of
// sunlight behind the players, including units flying above the horizon.
function sunbeams() {
  const map = paint(512, 256, ctx => {
    const rays = ctx.createLinearGradient(0, 0, 512, 220)
    for (const [start, width, strength] of [
      [.34,.12,.21], [.46,.045,.3], [.56,.13,1], [.69,.037,.68], [.75,.072,.48], [.87,.12,.34],
    ]) {
      rays.addColorStop(start, '#fff4b300')
      rays.addColorStop(start + width*.52, `rgba(255,244,179,${strength})`)
      rays.addColorStop(start + width, '#fff4b300')
    }
    ctx.fillStyle = rays
    ctx.fillRect(0,0,512,256)
    const fade = ctx.createLinearGradient(0,0,0,256)
    fade.addColorStop(0,'transparent')
    fade.addColorStop(.38,'white')
    fade.addColorStop(.68,'#ffffffbc')
    fade.addColorStop(1,'transparent')
    ctx.globalCompositeOperation = 'destination-in'
    ctx.fillStyle = fade
    ctx.fillRect(0,0,512,256)
  })
  return new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({
    map, transparent:true, opacity:.18, depthWrite:false,
  }))
}

export function field(scene: T.Scene) {
  const sun = new T.DirectionalLight(0xffe2aa, 3.25)
  sun.position.set(7, 17, -8)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left:-12, right:12, bottom:-11, top:11, near:1, far:38 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -.00019
  sun.shadow.normalBias = .017
  const rim = new T.DirectionalLight(0x8eccff, 1.85)
  rim.position.set(-5, 1, -4)
  const key = new T.DirectionalLight(0xfff2e5, 1.82)
  key.position.set(-1, 2.5, 7)
  scene.add(new T.HemisphereLight(0xc5dfff,0xb196a8,1.18),sun,rim,key)

  const { floor, tiles } = forestPath()
  const cliff = new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({color:0x0f2b38}))
  const back = new T.Group(), front = new T.Group()
  const rays = sunbeams()
  scene.add(floor,cliff,back,front,rays)
  const farGrass = meadow(false), nearGrass = meadow(true)
  back.add(farGrass.bank)
  front.add(nearGrass.bank)
  const breeze = leaves(scene)
  const flags = [-1,1].map(side=>{
    const {pole,wave} = pennant(side)
    pole.position.set(side*7.56,0,.42)
    back.add(pole)
    return wave
  })
  let width=0, height=0
  return {
    tiles,
    resize({span,vertical,portrait}: Lens, renderWidth: number) {
      width=span
      height=vertical
      // Match shadow texels to the projected lane. A phone in portrait
      // needs only a quarter as many shadow pixels as a desktop.
      const resolution = renderWidth / span < 52 ? 1024 : 2048
      sun.shadow.mapSize.setScalar(resolution)
      sun.shadow.map?.setSize(resolution, resolution)
      sun.shadow.radius = 3.8 * resolution / 2048
      // The edge of the ridge stays above the combat lane at either camera angle.
      const far=-vertical*(portrait ? .262 : .402)
      const near=vertical*(portrait ? .421 : .551)
      rays.scale.set(span*1.02, vertical*.6, 1)
      rays.position.set(0,vertical*.3,far*.42)
      floor.scale.set(Math.max(span*1.01, vertical*1.30),near-far,1)
      floor.position.z=(near+far)*.5
      cliff.scale.set(span*1.03,vertical,1)
      cliff.position.set(0,-vertical*.49,near)
      back.position.z=far
      front.position.z=near-.04
      back.scale.set(span/20,Math.min(span/16,vertical*.097),Math.min(vertical*.094,span*.063))
      front.scale.set(span/20,Math.min(span*.081,vertical*.091),vertical*.1)
    },
    update(t:number) {
      for(const wave of flags) wave(t)
      farGrass.sway(t)
      nearGrass.sway(t)
      breeze(t,width,height)
    },
  }
}
