import { asset } from '../assets.ts'
import { voices, type Clip } from '../audio.ts'
import type { Frame } from '../battle.ts'

const skill = { file: 'skill.mp3', volume: .16, seconds: .146 }

export function combatCues(frame: Frame, previous?: Frame) {
  const start = new Set<Clip>()
  const impact = new Set<Clip>()
  const attackers = new Set(frame.strikes.map(s => s.from))
  const old = new Map(previous?.lines.flat().map(u => [u.key, u.health]))
  for (const unit of frame.lines.flat()) {
    const voice = voices[unit.id]
    // One swing per attacker, even when its projectile hits several targets.
    if (attackers.has(unit.key)) {
      start.add(voice.attack)
      if (voice.hit) impact.add(voice.hit)
    }
    // A fallen unit can remain in subsequent frames while buffs resolve.
    if ((old.get(unit.key) ?? 0) > 0 && unit.health <= 0) impact.add(voice.die)
  }
  if (frame.kind === 'skill' && !start.size) start.add(skill)
  return { start: [...start], impact: [...impact] }
}

export function battleAudio(frames: Frame[]) {
  const cues = frames.map((frame, i) => combatCues(frame, frames[i-1]))
  const players = new Map<Clip, HTMLAudioElement>()
  const active = new Set<HTMLAudioElement>()
  const last = new Map<Clip, number>()
  let enabled = false, paused = false, rate = 1

  function sync(on: boolean, stopped: boolean, speed: number) {
    if (enabled === on && paused === stopped && rate === speed) return
    if (on && !players.size) {
      // Preload only the sounds this fight needs, while the rigs load.
      for (const { start, impact } of cues) for (const clip of [...start, ...impact]) {
        if (players.has(clip)) continue
        const player = new Audio(asset('audio/' + clip.file))
        player.onended = () => active.delete(player)
        players.set(clip, player)
      }
    }
    for (const player of active) {
      player.playbackRate = speed
      if (!on || stopped) player.pause()
      else if (paused) void player.play().catch(() => active.delete(player))
    }
    if (!on) { active.clear(); last.clear() }
    enabled = on
    paused = stopped
    rate = speed
  }

  function play(index: number, phase: 'start' | 'impact', time: number) {
    if (!enabled || paused) return
    const clips = cues[index][phase]
    for (const clip of clips) {
      // Hades suppresses repeated clips for a quarter of their duration.
      if (time - (last.get(clip) ?? -Infinity) < clip.seconds * .25) continue
      last.set(clip, time)
      const player = players.get(clip)!
      player.currentTime = 0
      player.playbackRate = rate
      player.volume = clip.volume / Math.sqrt(Math.max(1, clips.length / 2))
      active.add(player)
      void player.play().catch(() => active.delete(player))
    }
  }

  return { sync, play, stop: () => sync(false, true, rate) }
}
