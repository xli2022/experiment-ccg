import * as T from 'three'
import type { Battle, Fighter } from '../battle.ts'
import { battleAudio } from './sounds.ts'
import { Actor } from './actor.ts'
import { effects, missile } from './effects.ts'
import { finish } from './finish.ts'
import { field } from './field.ts'
import { Models, ranged } from './rig.ts'
import { clamp, formation, hitAt, lens, releaseAt, type Space } from './view.ts'

type PlaybackOptions = {
  speed: number
  audio: boolean
  motion: boolean
  stopped: boolean
  onFinish: () => void
}

export function participants(battle: Battle) {
  const fighters = new Map<number, { unit: Fighter; side: 0 | 1 }>()
  for (const frame of battle.frames) {
    for (const side of [0, 1] as const) {
      for (const unit of frame.lines[side]) {
        if (!fighters.has(unit.key)) fighters.set(unit.key, { unit, side })
      }
    }
  }
  return fighters
}

function release(scene: T.Scene) {
  const resources = new Set<{ dispose: () => void }>()
  scene.traverse(obj => {
    if (obj instanceof T.DirectionalLight || obj instanceof T.InstancedMesh) resources.add(obj)
    if (obj instanceof T.SkinnedMesh) resources.add(obj.skeleton)
    if (obj instanceof T.Mesh || obj instanceof T.Points || obj instanceof T.Sprite) {
      if (!(obj instanceof T.Sprite)) resources.add(obj.geometry)
      resources.add(obj.material)
      for (const value of Object.values(obj.material)) {
        if (value instanceof T.Texture) resources.add(value)
      }
    }
  })
  for (const item of resources) {
    if (item instanceof T.Texture) item.image?.close?.()
    item.dispose()
  }
}

export function playback(canvas: HTMLCanvasElement, battle: Battle, settings: () => PlaybackOptions,
  report: (index: number, hit: boolean) => void, fail: () => void) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const post = finish(renderer)
  const scene = new T.Scene()
  const maps = effects()
  const world = field(scene)
  const models = new Models()
  const beats = formation(battle.frames)
  const sounds = battleAudio(battle.frames)
  const actors = new Map<number, Actor>()
  const missiles = Array.from({ length: Math.max(...battle.frames.map(f => f.strikes.length)) },
    () => missile(scene, maps.light))
  const sizes = new Map<number, Space>()
  let view = lens(1, 1)
  let ready = false, disposed = false, finished = false
  let index = 0, elapsed = 0, time = 0, last = 0, raf = 0
  let impacted = false, sounded = false
  let stillFrame = -1

  function syncAudio() {
    const { stopped, speed, audio } = settings()
    sounds.sync(audio, stopped || document.hidden, speed)
  }

  function draw() {
    const { motion } = settings()
    const frame = battle.frames[index]
    const previous = battle.frames[index - 1]
    const beat = beats[index]
    const shift = beat.advance && motion ? clamp(elapsed / beat.advance) : 1
    const action = clamp((elapsed - beat.advance) / beat.act)
    // With reduced motion the board is static between events. Leave the
    // clock, audio and damage labels running, and redraw for death fades.
    const still = !motion && stillFrame === index
    if (still && action < hitAt) return
    const push = frame.kind === 'clash' ? .028 * Math.sin(action * Math.PI) ** 2 : 0
    view.camera.zoom = motion ? 1 + push + .045 * Math.max(0, 1 - time / 1.32) ** 2 : 1
    view.camera.updateProjectionMatrix()
    world.update(motion ? time : 0)
    const moment = { frame, previous, view, shift, action, time, motion, slots: beat.slots, prior: beat.previous,
      sinceHit: (action - hitAt) * beat.act }
    for (const actor of actors.values()) actor.draw(moment)
    if (still && !frame.lines.some(line => line.some(unit => unit.health <= 0))) return
    stillFrame = motion ? -1 : index
    missiles.forEach(m => m.hide())
    if (motion && action > releaseAt && action < hitAt) {
      frame.strikes.forEach(({ from, to }, i) => {
        const source = frame.lines.flat().find(u => u.key === from)!
        if (!ranged(source.id) && frame.kind !== 'skill') return
        missiles[i].draw(actors.get(from)!.origin, actors.get(to)!.center, source.id, action)
      })
    }
    if (post) post.draw(scene, view.camera)
    else renderer.render(scene, view.camera)
  }

  function resize() {
    if (disposed || !canvas.clientWidth || !canvas.clientHeight) return
    view = lens(canvas.clientWidth, canvas.clientHeight, ready ? battle.frames : [], sizes)
    canvas.parentElement!.style.setProperty('--slot-width', view.slotWidth + 'px')
    const ratio = Math.min(window.devicePixelRatio, 2, 2400 / view.width, Math.sqrt(3200000 / (view.width * view.height)))
    renderer.setDrawingBufferSize(view.width, view.height, ratio)
    post?.resize(view)
    world.resize(view, canvas.width)
    stillFrame = -1
    if (ready) draw()
  }

  function tick(now: number) {
    if (disposed || finished) return
    const { stopped, speed, onFinish } = settings()
    syncAudio()
    const delta = last ? Math.min(.1, (now - last) / 1000) * speed : 0
    last = now
    if (!stopped && !document.hidden) {
      elapsed += delta
      time += delta
      const beat = beats[index]
      if (!sounded && elapsed >= beat.advance) {
        sounded = true
        sounds.play(index, 'start', time)
      }
      if (!impacted && elapsed >= beat.advance + beat.act * hitAt) {
        impacted = true
        report(index, true)
        sounds.play(index, 'impact', time)
      }
      if (elapsed >= beat.duration) {
        if (index === battle.frames.length - 1) {
          finished = true
          sounds.stop()
          onFinish()
          return
        }
        elapsed -= beat.duration
        index++
        sounded = impacted = false
        report(index, false)
      }
      draw()
    }
    raf = requestAnimationFrame(tick)
  }

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  syncAudio()
  document.addEventListener('visibilitychange', syncAudio)
  const lost = () => { finished = true; sounds.stop(); if (!disposed) fail() }
  canvas.addEventListener('webglcontextlost', lost)
  const loads = Array.from(participants(battle).values(), ({ unit, side }) => {
    const marker = canvas.parentElement!.querySelector<HTMLElement>(`[data-key="${unit.key}"]`)!
    const actor = new Actor(scene, maps, unit, side, marker)
    actors.set(unit.key, actor)
    return actor.load(models).then(space => sizes.set(unit.key, space))
  })
  void Promise.all([...loads, world.tiles]).then(() => {
    if (disposed) return
    ready = true
    resize()
    report(0, false)
    raf = requestAnimationFrame(tick)
  }).catch(error => {
    if (!disposed) { console.error(error); lost() }
  })

  return () => {
    disposed = true
    cancelAnimationFrame(raf)
    observer.disconnect()
    document.removeEventListener('visibilitychange', syncAudio)
    sounds.stop()
    canvas.removeEventListener('webglcontextlost', lost)
    release(scene)
    post?.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
