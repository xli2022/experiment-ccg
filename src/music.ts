import { useEffect, useRef } from 'react'
import { asset } from './assets.ts'
import type { Phase } from './game.ts'
import tracks from './music.json' with { type: 'json' }

type Track = keyof typeof tracks

function musicChannel() {
  const context = new AudioContext()
  const buffers = new Map<Track, Promise<AudioBuffer>>()

  function load(track: Track) {
    const cached = buffers.get(track)
    if (cached) return cached
    const buffer = fetch(asset(tracks[track].path))
      .then(response => {
        if (!response.ok) throw new Error('Missing ' + tracks[track].path)
        return response.arrayBuffer()
      })
      .then(data => context.decodeAudioData(data))
    buffers.set(track, buffer)
    return buffer
  }

  function play(track: Track, positions: Record<Track, number>) {
    let cancelled = false
    let fadeOut: (() => void) | undefined
    void load(track).then(buffer => {
      if (cancelled) return
      const spec = tracks[track]
      const source = context.createBufferSource()
      source.buffer = buffer
      source.loop = spec.loop
      // Some decoders already trim the MP3 encoder delay included in Hades' timestamps.
      source.loopStart = buffer.duration >= spec.loopEnd ? spec.loopStart : 0
      source.loopEnd = source.loopStart ? spec.loopEnd : buffer.duration
      const length = source.loopEnd - source.loopStart
      const offset = positions[track] % length
      const gain = context.createGain()
      source.connect(gain).connect(context.destination)
      const start = context.currentTime
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(spec.volume * .35, start + .65)
      source.start(start, source.loopStart + offset)
      fadeOut = () => {
        const now = context.currentTime
        const end = context.state === 'running' ? now + .5 : now
        positions[track] = (offset + end - start) % length
        if (context.state === 'closed') return
        const level = gain.gain.value
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(level, now)
        gain.gain.linearRampToValueAtTime(0, end)
        source.stop(end)
      }
    }).catch(() => buffers.delete(track)) // Missing music must never block a round.
    return () => { cancelled = true; fadeOut?.() }
  }

  return { context, play }
}

export function useMusic(phase: Phase, enabled: boolean, paused: boolean) {
  const channel = useRef<ReturnType<typeof musicChannel> | null>(null)
  const positions = useRef({ shop: 0, battle: 0 })

  useEffect(() => {
    if (!enabled || !window.AudioContext) return
    let player: ReturnType<typeof musicChannel>
    try { player = musicChannel() } catch { return } // The audio device may be unavailable.
    channel.current = player
    return () => {
      channel.current = null
      void player.context.close()
    }
  }, [enabled])

  useEffect(() => {
    const context = channel.current?.context
    if (!context) return
    // A browser may keep a new context suspended until a tap, click or keypress.
    const resume = () => {
      if (!paused && !document.hidden && context.state !== 'running')
        void context.resume().catch(() => {})
    }
    const sync = () => {
      if (paused || document.hidden) void context.suspend()
      else resume()
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pointerup', resume)
    window.addEventListener('click', resume)
    window.addEventListener('keydown', resume)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pointerup', resume)
      window.removeEventListener('click', resume)
      window.removeEventListener('keydown', resume)
    }
  }, [enabled, paused])

  useEffect(() => {
    if (phase !== 'result') return channel.current?.play(phase, positions.current)
  }, [phase, enabled])
}
