import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { currentUnitId, hadesUnitId } from '../src/unit-ids.ts'
import { syncModels } from './sync-models.ts'

// Offline import. The game only needs the checked-in result.
const root = resolve(process.argv[2] ?? '../../hades')
const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'))
const cards: { Id: string; Name: string; Rarity: number; Tags: number[] }[] =
  read('protocol/src/bundled/GameConfig.json').Collection.Cards
const units: { guid: string; name: string }[] = read('native/assets/combat/units.json')
const labels = read('web/public/localization/Units/en-US.json')
// Factions are Hades unit tags, e.g. 03HumanUnitTag. Match by TagId, not the tag asset's id.
const tags: { name: string; f: { TagId: number } }[] = read('native/assets/combat/tags.json')
const families = new Map<number, string>()
for (const tag of tags) {
  const faction = /^\d+(Human|Robot|Monster|Undead)UnitTag$/.exec(tag.name)?.[1]
  if (faction) families.set(tag.f.TagId, faction)
}
const roster: Record<string, { name: string; family: string }> = {}
const ranged = new Map<string, boolean>()

// The paintings in public/units are original to Rumble Row. Only sync game data and shared assets.
mkdirSync('public/audio', { recursive: true })
for (const card of cards) {
  if (card.Rarity === 5) continue // Hero cards have their own rules in Hades.
  const source = units.find(u => u.guid === card.Id)?.name
  if (!source) throw new Error('Unknown unit for ' + card.Name)
  const id = currentUnitId(source)
  const family = card.Tags.map(tag => families.get(tag)).find(Boolean)
  const name = id === source ? labels[card.Name + '.Name'] : id
  if (!family || !id || !name || id in roster) throw new Error('Invalid card ' + card.Name)
  roster[id] = { name, family }
  ranged.set(id, !card.Tags.includes(7))
}

writeFileSync('src/roster.json', JSON.stringify(roster, null, 2) + '\n')
copyFileSync(join(root, 'web/public/fonts/Mont-Bold.woff2'), 'public/Mont-Bold.woff2')

const sounds = {
  buy: 'battle/ui_battle_coin_buy',
  reroll: 'battle/ui_battle_refresh',
  upgrade: 'ui/ui_card_upgrade',
  sell: 'ui/ui_currency_goldCoin_hit',
  freeze: 'ui/ui_currency_gem_spawn',
  move: 'battle/ui_battle_card_hand2barracks',
  select: 'battle/ui_battle_card_select',
  start: 'battle/ui_battle_alert',
  skill: 'battle/ui_battle_perk_reveal',
  win: 'battle/ui_battle_victory_jingle',
  loss: 'battle/ui_battle_defeat_jingle',
  draw: 'ui/network_search_success',
}
for (const [key, path] of Object.entries(sounds)) {
  copyFileSync(join(root, 'native/assets/sound', path + '.mp3'), 'public/audio/' + key + '.mp3')
}

// Rumble Row has a single battlefield. Follow Hades' starting arena and
// lobby, including the native loop boundaries and source volumes.
const music = read('native/assets/music/music.json')
const tracks = {
  shop: music.Lobby,
  battle: read('native/assets/battle/arenas/Arena1/arena.json').music,
}
mkdirSync('public/music', { recursive: true })
for (const track of Object.values(tracks)) {
  if (!track?.loop || !(track.loopEnd > track.loopStart) || !(track.volume > 0))
    throw new Error('Missing Hades music or loop settings')
  copyFileSync(join(root, 'native/assets', track.path), join('public', track.path))
}
writeFileSync('src/music.json', JSON.stringify(tracks, null, 2) + '\n')

// Hades' battle effect table resolves the sound for each event, including
// shared clips such as the deployed Sentry's death. Keep the original MP3s.
type Effect = { kind: string; name: string; sound: string; volume: number }
const effects: Record<string, Effect> = read('native/assets/battle/effects.json')
const manifest: Record<string, { path: string; seconds: number }> = read('native/assets/sound/sounds.json')
const byName = new Map(Object.values(effects).filter(e => e.kind === 'sfx').map(e => [e.name, e]))
function clip(path: string, volume: number) {
  const source = basename(path)
  const entry = manifest[basename(source, '.mp3')]
  if (!entry || entry.path !== path) throw new Error('Missing Hades sound entry for ' + path)
  const file = source.replace(/^shadow_wolf_/, 'wolf_').replace(/^slime_giant_/, 'slime_')
  copyFileSync(join(root, 'native/assets', path), join('public/audio', file))
  return { file, volume, seconds: entry.seconds }
}

function effectClip(id: string, event: string) {
  const effect = byName.get(id + event + 'SFX')
  return effect ? clip(effect.sound, effect.volume) : null
}

const unitSounds: Record<string, object> = {}
for (const id of Object.keys(roster)) {
  // The shop uses the original unit's ready cue, even for the mobile Sentry.
  // Hades names the source WAV in unit.json and the exported MP3 in the manifest.
  const source = hadesUnitId(id)
  const { sounds } = read('native/assets/battle/units/' + source + '/unit.json')
  const readyName = sounds?.ready && basename(sounds.ready, '.wav')
  const recording = readyName && manifest[readyName]
  if (readyName && !recording) throw new Error('Missing Hades ready sound for ' + id)
  const actor = id === 'Sentry' ? 'SentryFixed' : source
  const attack = effectClip(actor, 'Attack')
  const hit = effectClip(actor, 'Hit')
  const die = effectClip(actor, 'Death')
  if (!recording && !attack && !die) continue
  if (!recording || !attack || !die) throw new Error('Incomplete unit audio for ' + id)
  const ready = clip(recording.path, sounds.readyVolume ?? 1)
  unitSounds[id] = { ready, attack, hit, die }
}
writeFileSync('src/unit-sounds.json', JSON.stringify(unitSounds, null, 2) + '\n')
console.log('Synced', Object.keys(roster).length, 'unit cards and', Object.keys(unitSounds).length, 'unit sound sets.')
await syncModels(root, ranged)
