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
  const base = paint(256, 256, ctx => {
    ctx.translate(128, 128)
    // Broad brush marks echo the uneven edges on the paper cards.
    ctx.strokeStyle = 'white'
    ctx.lineCap = 'round'
    ctx.lineWidth = 10
    ctx.beginPath()
    ctx.ellipse(0, 0, 96, 94, .09, .14, Math.PI*2+.02)
    ctx.fillStyle = '#ffffff31'
    ctx.fill()
    ctx.stroke()
    ctx.lineWidth = 3
    for (let i = 0; i < 3; i++) {
      ctx.rotate(2.06)
      ctx.beginPath()
      ctx.arc(0, 0, 108, .14, 1.14+i*.2)
      ctx.stroke()
    }
  })
  const shadow = paint(256, 256, ctx => {
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 125)
    for (const [k,c] of [[0,'#fff'],[.27,'#ffffffdd'],[.47,'#ffffff81'],[.74,'#ffffff27'],[1,'#ffffff00']] as const)
      g.addColorStop(k,c)
    ctx.fillStyle = g
    ctx.fillRect(0,0,256,256)
  })
  return { light, base, shadow }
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
  const pad = flat(maps.base, side ? 0xff6549 : 0x51ecff)
  const shadow = flat(maps.shadow, 0x05041a)
  const flash = glow(maps.light, 0xffffff)
  const burst = new T.Group()
  const arc = swing(side)
  const sparks = spray()
  const shock = flat(maps.base, 0xffffff)
  shock.material.blending = T.AdditiveBlending
  flash.renderOrder = 5
  burst.add(sparks.particles, flash)
  const root = new T.Group()
  root.add(pad, shadow, burst, shock, arc.mesh)
  scene.add(root)
  return {
    hide() { root.visible = false },
    draw({ position, height, scale, radius, lead, active, impact, tint, aid, slash, opacity, time, fall }: Cue) {
      root.visible = true
      pad.position.set(position.x, .024, position.z)
      shadow.position.set(position.x, .018, position.z)
      const footprint = Math.min(1.92, Math.max(1.35, radius * 2.1) * scale)
      shadow.scale.set(1.25 * footprint, footprint, 1)
      shadow.material.opacity = .92 * opacity
      pad.scale.setScalar(footprint * (lead ? 1.06 : 1))
      pad.rotation.z = side ? time*.13 : -time*.13
      pad.material.opacity = (lead ? .92 + .08*Math.cos(time*3) : active ? .91 : .72) * opacity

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
      shock.scale.setScalar((1.32+Math.sqrt(t)*2.15)*scale)
      shock.material.color.setHex(tint)
      shock.material.opacity = .76*(1-t)**1.6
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
  halo.renderOrder = 6
  steel.color.multiplyScalar(2.3)
  body.add(core, arrow, halo)
  scene.add(body, streak.mesh)
  const tangent = new T.Vector3(), perpendicular = new T.Vector3()
  const eye = new T.Vector3(0,.5,.866)
  const center = new T.Vector3()
  return {
    hide() { body.visible = streak.mesh.visible = false },
    draw(from: T.Vector3, to: T.Vector3, id: UnitId, progress: number) {
      const t = clamp((progress - releaseAt) / (hitAt - releaseAt))
      const color = colorOf(id)
      const distance = Math.max(.01, from.distanceTo(to))
      const arch = distance * .084
      const breath = id === 'FireDragon' || id === 'IceDragon' || id === 'SkeletalDragon'
      const bow = id === 'Archer' || id === 'BoneArcher'
      body.visible = streak.mesh.visible = true
      core.visible = !bow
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
      halo.scale.setScalar(bow ? .53 : 1.02)
      halo.material.color.setHex(color).multiplyScalar(1.82)
      streak.sweep(color, bow ? .84 : 1, (u,a,b) => {
        path(center, Math.max(0,t-(1-u)*Math.min(.83,2.82/distance)))
        const w = (bow ? .089 : breath ? .36 : .228) * (.1+.9*u)
        perpendicular.crossVectors(eye,tangent).normalize().multiplyScalar(w)
        a.copy(center).add(perpendicular)
        b.copy(center).sub(perpendicular)
      })
    },
  }
}
