import { asset } from './assets.ts'
import type { UnitId } from './units.ts'
import sounds from './unit-sounds.json' with { type: 'json' }

export type Clip = { file: string; volume: number; seconds: number }
type Voice = { ready: Clip; attack: Clip; hit: Clip | null; die: Clip }

// The Undead have no recordings in Hades. Use the same related unit in
// the shop and on the battlefield so each card has a consistent voice.
export const voices: Record<UnitId, Voice> = {
  Zombie: sounds.Footman, BoneArcher: sounds.Archer, Succubus: sounds.Valkyrie,
  FallenMage: sounds.DarkMage, Soulfire: sounds.FireMage, Reaper: sounds.ShadowWolf,
  Necromancer: sounds.DarkMage, DeathKnight: sounds.Knight, Banshee: sounds.IceMage,
  Sphinx: sounds.GriffinRider, SkeletalDragon: sounds.FireDragon, FrostLich: sounds.IceMage,
  ...sounds,
}

type Sound = 'select' | 'freeze' | 'move' | 'sell' | 'reroll' | 'start'
  | 'win' | 'loss' | 'draw'

function play(file: string, volume: number) {
  const audio = new Audio(asset('audio/' + file))
  audio.volume = volume
  void audio.play().catch(() => {})
  return audio
}

export function sound(on: boolean, effect: Sound) {
  if (on) play(effect + '.mp3', .34)
}

export function purchaseSound(id: UnitId, merge: boolean) {
  const { ready } = voices[id]
  play(merge ? 'upgrade.mp3' : 'buy.mp3', .17)
  return play(ready.file, ready.volume * .4)
}
