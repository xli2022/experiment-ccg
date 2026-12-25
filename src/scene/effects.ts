import * as T from 'three'
import { spray, swing, trail } from './trails.ts'
import { paint } from './field.ts'
import { clamp, hitAt, releaseAt } from './view.ts'
import type { UnitId } from '../units.ts'

const hues: Partial<Record<UnitId, number>> = {
  FireMage: 0xff6a0a, FireDragon: 0xff6517, Soulfire: 0xff8235, IceDragon: 0x36d6ff,
  IceMage: 0x45b9ff, FrostLich: 0x6eefff, DarkMage: 0xbd4bff, Necromancer: 0x59ffae,
  Archer: 0xffd17c, BoneArcher: 0x95edff, Arclight: 0x4469ff, DragonPup: 0x5af1ff,
  Infector: 0x8aff26, Reaper: 0x37ffbc, Banshee: 0xdc73ff, Spider: 0x8fff41,
  Plasmodrone: 0x4cf5ff, Sphinx: 0xf4ad56, Toad: 0xff7399,
}
export const colorOf = (id: UnitId) => hues[id] ?? 0xffba5e

// One shared decal per team includes the contact shadow. The dark centre
// also anchors airborne units whose sun shadow falls well outside the ring.
function seal(red: boolean) {
  return paint(256, 256, ctx => {
    ctx.translate(128, 128)
    const tint = red ? '#ff5334' : '#22dfff'
    const core = red ? '#ffa46b' : '#8dffff'
    const shade = ctx.createRadialGradient(0,0,0,0,0,128)
    shade.addColorStop(0, '#070a1cb8')
    shade.addColorStop(.42, red ? '#580e2887' : '#03285492')
    shade.addColorStop(.65, red ? '#9f293278' : '#027fc27d')
    shade.addColorStop(.74, tint + 'aa')
    shade.addColorStop(.81, tint + '32')
    shade.addColorStop(1, tint + '00')
    ctx.fillStyle = shade
    ctx.fillRect(-128,-128,256,256)
    ctx.lineCap = 'round'
    const arc = (radius: number, width: number, color: string, from = 0, to = 2*Math.PI) => {
      ctx.lineWidth = width
      ctx.strokeStyle = color
      ctx.beginPath()
      ctx.arc(0,0,radius,from,to)
      ctx.stroke()
    }
    arc(95,12,'#161432ac')
    arc(95,8,tint)
    arc(94,3,core)
    arc(77,2,tint+'9c')
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI/2)
      arc(106,3,core,.17,1.40)
      ctx.beginPath()
      ctx.moveTo(92,0)
      ctx.lineTo(105,-9)
      ctx.lineTo(120,0)
      ctx.lineTo(105,9)
      ctx.closePath()
      ctx.strokeStyle = '#241730'
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.fillStyle = '#ffe08c'
      ctx.fill()
    }
  })
}

export function effects() {
  const light = paint(128, 128, ctx => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(.22, '#ffffffbe')
    gradient.addColorStop(.56, '#ffffff38')
    gradient.addColorStop(1, '#ffffff00')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 128, 128)
  })
  const ripple = paint(256, 256, ctx => {
    const wave = ctx.createRadialGradient(128,128,0,128,128,128)
    wave.addColorStop(0, '#ffffffa6')
    wave.addColorStop(.42, '#ffffff14')
    wave.addColorStop(.69, '#ffffff23')
    wave.addColorStop(.82, '#ffffff9c')
    wave.addColorStop(.84, '#ffffff')
    wave.addColorStop(.86, '#ffffff32')
    wave.addColorStop(1, '#ffffff00')
    ctx.fillStyle = wave
    ctx.fillRect(0,0,256,256)
  })
  return { light, bases: [seal(false), seal(true)], ripple }
}

function flat(texture: T.Texture, color: number) {
  const mat = new T.MeshBasicMaterial({ color, map: texture, transparent: true, depthWrite: false })
  const mesh = new T.Mesh(new T.PlaneGeometry(), mat)
  mesh.rotation.x = -Math.PI / 2
  return mesh
}

function glow(texture: T.Texture, color: number) {
  return new T.Sprite(new T.SpriteMaterial({
    color, map: texture, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
  }))
}

const up = new T.Vector3(0, 1, 0)

type Cue = {
  position: T.Vector3; height: number; scale: number; radius: number; lead: boolean; active: boolean
  impact: number; slash: number; fall: number; time: number
  tint: number; opacity: number; aid: boolean
}

export function createEffects(scene: T.Scene, maps: ReturnType<typeof effects>, side: 0 | 1) {
  const pad = flat(maps.bases[side], 0xffffff)
  const flash = glow(maps.light, 0xffffff)
  const burst = new T.Group()
  const arc = swing(side)
  const sparks = spray()
  const shock = flat(maps.ripple, 0xffffff)
  shock.material.blending = T.AdditiveBlending
  flash.renderOrder = 5
  burst.add(sparks.particles, flash)
  const root = new T.Group()
  root.add(pad, burst, shock, arc.mesh)
  scene.add(root)
  return {
    hide() { root.visible = false },
    draw({ position, height, scale, radius, lead, active, impact, tint, aid, slash, opacity, time, fall }: Cue) {
      root.visible = true
      pad.position.set(position.x, .024, position.z)
      const footprint = Math.min(1.92, Math.max(1.35, radius * 2.1) * scale)
      pad.scale.setScalar(footprint * (lead ? 1.06 : 1))
      pad.rotation.z = side ? time*.12 : -time*.12
      pad.material.color.setScalar(active ? 1.85 : lead ? 1.32 + .16*Math.cos(time*3) : 1.02)
      pad.material.opacity = opacity * (lead || active ? 1 : .87)

      arc.draw(slash, height, scale, position)
      const spirit = fall > .52
      const t = spirit ? (fall - .52)/.48 : impact
      const color = spirit ? 0xffcf73 : tint
      burst.visible = t >= 0 && t < 1
      shock.visible = !spirit && burst.visible
      if (!burst.visible) return
      burst.position.set(position.x, spirit ? .12 : height, position.z)
      burst.scale.setScalar(scale)
      flash.position.set(0, spirit ? t : 0, .48)
      flash.material.color.setHex(color).multiplyScalar(1.04)
      flash.material.opacity = (1-t)**2 * (spirit ? .45 : 1)
      flash.scale.setScalar(1.54+t*.66)
      shock.position.copy(pad.position)
      shock.scale.setScalar((1.12+Math.sqrt(t)*2.15)*scale)
      shock.material.color.setHex(tint)
      shock.material.opacity = (aid ? .9 : 1.32)*(1-t)**1.6
      sparks.draw(t, color, spirit || aid)
    },
  }
}

export function missile(scene: T.Scene, map: T.Texture) {
  const body = new T.Group()
  const streak = trail()
  const arrow = new T.Group()
  const steel = new T.MeshBasicMaterial({ color: 0xfff8c8 })
  const tip = new T.Mesh(new T.OctahedronGeometry(), steel)
  tip.scale.set(.075, .18, .075)
  const shaft = new T.Mesh(new T.CylinderGeometry(.019,.019,.63,6), steel)
  shaft.position.y = -.34
  const plume = new T.Mesh(new T.ConeGeometry(.078,.23,4), steel)
  plume.position.y = -.61
  arrow.add(tip, shaft, plume)
  const core = new T.Mesh(new T.IcosahedronGeometry(.11,1), steel)
  const halo = glow(map, 0xffe963)
  const spill = flat(map, 0xffffff)
  spill.material.blending = T.AdditiveBlending
  halo.renderOrder = 6
  steel.color.multiplyScalar(2.3)
  body.add(core, arrow, halo)
  scene.add(body, streak.mesh, spill)
  const tangent = new T.Vector3(), perpendicular = new T.Vector3()
  const eye = new T.Vector3(0,.5,.866)
  const center = new T.Vector3()
  return {
    hide() { body.visible = streak.mesh.visible = spill.visible = false },
    draw(from: T.Vector3, to: T.Vector3, id: UnitId, progress: number) {
      const t = clamp((progress - releaseAt) / (hitAt - releaseAt))
      const color = colorOf(id)
      const distance = Math.max(.01, from.distanceTo(to))
      const arch = distance * .084
      const breath = id === 'FireDragon' || id === 'IceDragon' || id === 'SkeletalDragon'
      const bow = id === 'Archer' || id === 'BoneArcher'
      body.visible = streak.mesh.visible = true
      core.visible = !bow
      core.scale.set(1, breath ? 2 : 1, 1)
      arrow.visible = bow
      function path(point: T.Vector3, phase: number) {
        point.lerpVectors(from, to, phase)
        point.y += 4*arch*phase*(1-phase)
        tangent.subVectors(to, from)
        tangent.y += 4*arch*(1-2*phase)
        tangent.normalize()
      }
      path(body.position,t)
      body.quaternion.setFromUnitVectors(up, tangent)
      // Project the moving light onto the stones. The pool softens and
      // spreads as a shot climbs away from the ground.
      spill.visible = !bow
      spill.position.set(body.position.x, .035, body.position.z)
      spill.scale.setScalar(1.3 + Math.max(0, body.position.y)*.53)
      spill.material.color.setHex(color)
      spill.material.opacity = .48 / (1 + body.position.y*body.position.y)
      halo.scale.setScalar(bow ? .53 : 1.02)
      halo.material.color.setHex(color).multiplyScalar(1.82)
      streak.sweep(color, bow ? .84 : 1, (u,a,b) => {
        path(center, Math.max(0,t-(1-u)*Math.min(.83,2.82/distance)))
        // The outer edge of a dragon's breath ripples away from its
        // mouth, while the centre follows the same arc as every shot.
        const width = bow ? .089 : breath ? .38 + .065*Math.sin(u*22-t*18) : .228
        const w = width * (.1+.9*u)
        perpendicular.crossVectors(eye,tangent).normalize().multiplyScalar(w)
        a.copy(center).add(perpendicular)
        b.copy(center).sub(perpendicular)
      })
    },
  }
}
