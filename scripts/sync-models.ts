import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { polishModel } from './sculpt.ts'

interface BasisFile {
  getWidth(): number
  getHeight(): number
  startTranscoding(): boolean
  transcodeImage(data: Uint8Array, mip: number, layer: number, face: number, format: number,
    flags: number, alpha: number, channel: number): boolean
  close(): void
  delete(): void
}
interface Basis {
  initializeBasis(): void
  KTX2File: new (bytes: Uint8Array) => BasisFile
}

// The Three.js distribution ships Basis as UMD inside an ES module package.
// Give the Node importer a .cjs copy, keeping the decoder out of the game.
async function textureDecoder(): Promise<Basis> {
  const require = createRequire(import.meta.url)
  const cache = resolve('node_modules/.cache/rumble-row')
  mkdirSync(cache, { recursive: true })
  const modulePath = join(cache, 'basis.cjs')
  copyFileSync(require.resolve('three/addons/libs/basis/basis_transcoder.js'), modulePath)
  const wasmBinary = readFileSync(require.resolve('three/addons/libs/basis/basis_transcoder.wasm'))
  const basis: Basis = await require(modulePath)({ wasmBinary })
  basis.initializeBasis()
  return basis
}

// Keep the native resolution of the unit atlas for painted faces. Suppress
// small compression marks on broad colour patches without bleeding across
// high-contrast boundaries such as eyelashes or the edges of UV islands.
async function unitAtlas(data: Uint8Array, width: number, height: number) {
  const raw = { width, height, channels: 4 as const }
  const nearby = await sharp(data, { raw }).blur(1.45).raw().toBuffer()
  for (let i = 0; i < data.length; i += 4) {
    const r = nearby[i] - data[i], g = nearby[i+1] - data[i+1], b = nearby[i+2] - data[i+2]
    const blend = .87 * Math.max(0, 1 - (r*r + g*g + b*b) / 576)
    data[i] += Math.round(r * blend)
    data[i+1] += Math.round(g * blend)
    data[i+2] += Math.round(b * blend)
  }
}

async function texture(basis: Basis, path: string, output: string, size?: number) {
  const file = new basis.KTX2File(new Uint8Array(readFileSync(path)))
  try {
    const width = file.getWidth()
    const height = file.getHeight()
    const data = new Uint8Array(width * height * 4)
    const rgba32 = 13
    if (!file.startTranscoding() || !file.transcodeImage(data, 0, 0, 0, rgba32, 0, -1, -1))
      throw new Error('Cannot decode ' + path)
    if (!size) await unitAtlas(data, width, height)
    const rgb = sharp(data, { raw: { width, height, channels: 4 } }).removeAlpha()
    if (size) rgb.resize(size, size, { fit: 'inside', withoutEnlargement: true })
    await rgb.webp({ quality: size ? 91 : 88 }).toFile(output)
  } finally {
    file.close()
    file.delete()
  }
}

type Motion = { clip: string; frameRate: number; keyFrame: number }
type PrefabNode = {
  TagComponent: { Tag: string }
  MeshComponent?: { MeshPath: string }
  TransformComponent: { Scale: number[]; Rotation: number[]; Position: number[] }
}

export async function syncModels(root: string, ranged: Map<string, boolean>) {
  const basis = await textureDecoder()
  const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
  const target = 'public/models'
  const source = join(root, 'native/assets/battle/units')
  // Keep the full resolution of the forest arena for the horizontal lane.
  const arena = read(join(root, 'native/assets/battle/arenas/Arena6/Arena6_Baked.mat'))
  mkdirSync('public/art', { recursive: true })
  await texture(basis, join(root, 'native/assets', arena.albedoTexture), 'public/art/arena6.webp', 2048)
  mkdirSync(target, { recursive: true })
  const profiles: Record<string, object> = {}
  // Sentry deploys into its stationary turret rig to fire.
  for (const [id, shoots] of new Map([...ranged, ['SentryFixed', true] as const])) {
    const folder = join(source, id)
    const unit = read(join(folder, 'unit.json'))
    const entities: PrefabNode[] = read(join(folder, 'prefab.json')).Entities
    const transform = entities.find(e => e.MeshComponent)!.TransformComponent
    const animator = entities.find(e => e.TagComponent.Tag === 'Animator')!.TransformComponent
    // The Model transform already contains fileScale * unit.scale. The
    // Animator is a separate parent with a uniform scale for each size tier.
    if ([animator, transform].some(t => !t.Scale.every(n => n === t.Scale[0])) ||
        !unit.sizeScales?.length || !unit.takeDamageScale?.length)
      throw new Error('Unexpected unit scale data on ' + id)
    const shield: PrefabNode | undefined = id === 'Footman'
      ? read(join(folder, 'extras/Shield/prefab.json')).Entities.find((e: PrefabNode) => e.MeshComponent)
      : undefined
    const glb = readFileSync(join(folder, id + '.glb'))
    const motions = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))).animations
    const names = new Set(motions.map((anim: { name: string }) => anim.name))
    const take = (motion: Motion, loop = false) => {
      const name = motion.clip + (!motion.frameRate ? '#pose0' : loop ? '#loop' : '')
      if (!names.has(name)) throw new Error(`Missing ${name} on ${id}`)
      return name
    }
    const attack: Motion = unit.clips.cast[0]
    const special: Motion | undefined = unit.clips.cast[1]
    const cue = (motion: Motion) => motion.keyFrame
      ? motion.keyFrame / motion.frameRate / unit.clipSeconds[motion.clip]
      : .45
    const profile = {
      scale: transform.Scale[0], turn: Math.abs(transform.Rotation[0]) > 3,
      sizeScales: unit.sizeScales.map((scale: number) => scale * animator.Scale[0]),
      takeDamageScale: unit.takeDamageScale,
      radius: unit.radius, altitude: unit.altitude, lift: transform.Position[1], ranged: shoots,
      shieldScale: shield?.TransformComponent.Scale[0],
      idle: take(unit.clips.idle[0]), move: take(unit.clips.move[0], true),
      attack: take(attack), die: take(unit.clips.die[0]),
      strike: cue(attack),
      special: special ? { name: take(special), strike: cue(special) } : null,
    }
    profiles[id] = profile
    writeFileSync(join(target, id + '.glb.gz'), gzipSync(await polishModel(glb), { level: 9 }))
    for (const team of ['blue', 'red']) {
      const file = unit.textures[team].replace(/\.png$/, '.ktx2')
      await texture(basis, join(folder, file), join(target, id + '-' + team + '.webp'))
    }
  }
  const shield = readFileSync(join(source, 'Footman/extras/Shield/FootmanShield.glb'))
  writeFileSync(join(target, 'Shield.glb.gz'), gzipSync(await polishModel(shield)))
  writeFileSync('src/rigs.json', JSON.stringify(profiles, null, 2) + '\n')
  console.log('Synced', Object.keys(profiles).length, 'rigs and their team textures.')
}
