import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gunzipSync, gzipSync } from 'three/addons/libs/fflate.module.js'
import { GLB_BUFFER, NodeIO, type GLTF } from '@gltf-transform/core'
import sharp from 'sharp'
import roster from '../src/roster.json' with { type: 'json' }
import profiles from '../src/rigs.json' with { type: 'json' }

const root = resolve(process.argv[2] ?? '../../dw')
const io = new NodeIO()

// Repack only the texture views. Keep the source geometry, skeleton, sockets,
// unlit effects and animation samples byte-for-byte, including the dense hits.
async function pack(doc: GLTF.IGLTF, bin: Uint8Array) {
  const views = doc.bufferViews!
  const chunks = views.map(view => {
    const start = view.byteOffset ?? 0
    return bin.subarray(start, start + view.byteLength)
  })
  const atlas = doc.materials![0].pbrMetallicRoughness!
  const mask = doc.textures![atlas.metallicRoughnessTexture!.index].source
  for (const [i, image] of doc.images!.entries()) {
    const view = image.bufferView!
    const size = i === mask ? 512 : 1024
    chunks[view] = await sharp(chunks[view])
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 90 }).toBuffer()
    image.mimeType = 'image/webp'
  }
  const webp = 'EXT_texture_webp'
  for (const texture of doc.textures!) {
    texture.extensions = { ...texture.extensions, [webp]: { source: texture.source } }
    delete texture.source
  }
  doc.extensionsUsed = [...doc.extensionsUsed ?? [], webp]
  doc.extensionsRequired = [...doc.extensionsRequired ?? [], webp]

  let length = 0
  const parts: Uint8Array[] = []
  for (const [i, bytes] of chunks.entries()) {
    const padding = (4 - bytes.length % 4) % 4
    views[i].byteOffset = length
    views[i].byteLength = bytes.length
    parts.push(bytes, Buffer.alloc(padding))
    length += bytes.length + padding
  }
  doc.buffers![0].byteLength = length
  const json = Buffer.from(JSON.stringify(doc))
  const spaces = Buffer.alloc((4 - json.length % 4) % 4, 32)
  const header = Buffer.alloc(20), body = Buffer.alloc(8)
  header.write('glTF')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + json.length + spaces.length + length, 8)
  header.writeUInt32LE(json.length + spaces.length, 12)
  header.write('JSON', 16)
  body.writeUInt32LE(length)
  body.write('BIN', 4)
  const glb = Buffer.concat([header, json, spaces, body, ...parts])
  const packed = gzipSync(glb, { mtime: 0 })
  if (!glb.equals(gunzipSync(packed))) throw new Error('Invalid compressed model')
  return packed
}

const rigs: Record<string, object> = { ...profiles }
let models = 0
for (const id of Object.keys(roster) as (keyof typeof roster)[]) {
  const { family } = roster[id]
  const folder = join(root, family, id)
  const portrait = id + '.webp'
  copyFileSync(join(folder, portrait), join('public/units', portrait))
  if (family !== 'Human' && family !== 'Monster') continue

  const source = readFileSync(join(folder, id + '-animated.glb'))
  const { json, resources } = await io.binaryToJSON(source)
  const clips = json.animations!
  if (clips.map(c => c.name).join() !== 'idle,attack,move,die') throw new Error('Unexpected clips on ' + id)
  const [, attack, move] = clips
  const duration = (clip: GLTF.IAnimation) =>
    Math.max(...clip.samplers.map(s => json.accessors![s.input].max![0]))
  const cue = Number(attack.extras?.release ?? attack.extras?.impact)
  const strike = cue / duration(attack)
  const { sizeScales, takeDamageScale, radius, ranged } = profiles[id]
  if (!(strike > 0 && strike < 1) || ranged !== (attack.extras?.release !== undefined))
    throw new Error('Unexpected attack cue on ' + id)
  // Keep the Hades silhouette calibration across texture or animation
  // refreshes. Only a first-time DW import starts at the file's own scale.
  const previous = profiles[id]
  const scale = 'source' in previous && previous.source === 'dw' ? previous.scale : 1
  rigs[id] = {
    source: 'dw', scale, turn: true, sizeScales, takeDamageScale, radius,
    altitude: 0, lift: 0, ranged, idle: 'idle', move: 'move', attack: 'attack', die: 'die',
    strike, special: null, stride: move.extras?.speed ? Number(move.extras.speed) * duration(move) : null,
  }
  const output = await pack(json, resources[GLB_BUFFER])
  writeFileSync(join('public/models', id + '.glb.gz'), output)
  models++
}
writeFileSync('src/rigs.json', JSON.stringify(rigs, null, 2) + '\n')
console.log('Imported', Object.keys(roster).length, 'portraits and', models, 'animated DW models.')
