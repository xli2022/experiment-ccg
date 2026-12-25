import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import * as T from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { load, sample } from './sample-model.ts'
import { lens, lineupYaw } from '../src/scene/view.ts'
import { hadesUnitId } from '../src/unit-ids.ts'
import profiles from '../src/rigs.json' with { type: 'json' }

const root = resolve(process.argv[2] ?? '../../hades', 'native/assets/battle/units')
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const view = new T.Matrix4().extractRotation(lens(1600, 900).camera.matrixWorldInverse)
const cameras = [0, 1].map(side => view.clone().multiply(new T.Matrix4().makeRotationY(lineupYaw(side))))

// Scan the projected triangles into a binary mask. Overlapping limbs count
// once, and a spear tip or a wing can't inflate the empty space around it.
function silhouette(scene: T.Object3D, camera: T.Matrix4, hidden: string[]) {
  const bounds = new T.Box3()
  const parts: { vertices: T.Vector3[]; index: T.BufferAttribute }[] = []
  scene.traverseVisible(mesh => {
    if (!(mesh instanceof T.Mesh) || mesh.material instanceof T.MeshBasicMaterial ||
        hidden.includes(mesh.name) || hidden.includes(mesh.userData.name)) return
    const matrix = new T.Matrix4().multiplyMatrices(camera, mesh.matrixWorld)
    const vertices = Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) => {
      const p = mesh.getVertexPosition(i, new T.Vector3()).applyMatrix4(matrix).multiplyScalar(128)
      bounds.expandByPoint(p)
      return p
    })
    parts.push({ vertices, index: mesh.geometry.index })
  })
  const left = Math.floor(bounds.min.x), top = Math.floor(bounds.min.y)
  const width = Math.ceil(bounds.max.x) - left
  const mask = new Uint8Array(width * (Math.ceil(bounds.max.y) - top))
  function span(a: T.Vector3, b: T.Vector3, c: T.Vector3) {
    // The long edge a-c meets a-b on the first half and b-c on the second.
    for (let y = Math.ceil(a.y); y < c.y; y++) {
      const start = y < b.y ? a : b, end = y < b.y ? b : c
      const x = a.x + (c.x-a.x) * (y-a.y)/(c.y-a.y)
      const other = start.x + (end.x-start.x) * (y-start.y)/(end.y-start.y)
      const row = (y-top)*width - left
      mask.fill(1, row + Math.ceil(Math.min(x,other)), row + Math.ceil(Math.max(x,other)))
    }
  }
  for (const { vertices, index } of parts) {
    for (let i=0; i<index.count; i+=3) {
      let a = vertices[index.getX(i)], b = vertices[index.getX(i+1)], c = vertices[index.getX(i+2)]
      if (a.y > b.y) [a,b] = [b,a]
      if (a.y > c.y) [a,c] = [c,a]
      if (b.y > c.y) [b,c] = [c,b]
      span(a,b,c)
    }
  }
  return mask.reduce((sum, n) => sum + n, 0)
}

function area(model: GLTF, clip: string, hidden: string[] = []) {
  const motion = model.animations.find(a => a.name === clip)
  if (!motion) throw new Error('Missing size reference clip ' + clip)
  const count = clip.endsWith('#pose0') ? 1 : 8
  const pixels = sample(model, motion, count, () =>
    silhouette(model.scene, cameras[0], hidden) + silhouette(model.scene, cameras[1], hidden))
  // Each loop contributes equally, without counting the first pose twice.
  return pixels.slice(0, -1).reduce((sum, n) => sum + n, 0) / (2 * count)
}

type Motion = { clip: string; frameRate: number; hiddenMeshes?: string[] }
function reference(model: GLTF, motion: Motion) {
  return area(model, motion.clip + (motion.frameRate ? '#loop' : '#pose0'), motion.hiddenMeshes)
}

for (const [id, profile] of Object.entries(profiles)) {
  const sourceId = hadesUnitId(id)
  const folder = join(root, sourceId)
  const unit = read(join(folder, 'unit.json'))
  const entities: { MeshComponent?: object; TagComponent: { Tag: string }; TransformComponent: {
    Scale: number[]; Rotation: number[]; Position: number[]
  } }[] = read(join(folder, 'prefab.json')).Entities
  const model = entities.find(e => e.MeshComponent)!.TransformComponent
  const animator = entities.find(e => e.TagComponent.Tag === 'Animator')!.TransformComponent
  profile.sizeScales = unit.sizeScales.map((n: number) => n * animator.Scale[0])
  if (!('source' in profile) || profile.source !== 'dw') {
    // These rigs still use Hades file units, including the deployed Sentry.
    profile.scale = model.Scale[0]
    continue
  }
  const original = await load(readFileSync(join(folder, sourceId+'.glb')))
  original.scene.scale.setScalar(model.Scale[0])
  original.scene.rotation.y = Math.abs(model.Rotation[0]) > 3 ? Math.PI : 0
  const dw = await load(gunzipSync(readFileSync(join('public/models', id+'.glb.gz'))))
  dw.scene.rotation.y = profile.turn ? Math.PI : 0
  const target = reference(original, unit.clips.idle[0]) + reference(original, unit.clips.move[0])
  const pixels = area(dw, profile.idle) + area(dw, profile.move)
  const scale = Math.sqrt(target / pixels)
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid visual size on ' + id)
  // Report the absolute DW rig factor for a future re-bake. Raster rounding
  // or a manual adjustment in DW should never introduce a second game scale.
  const baked = dw.asset.extras?.battleScale
  if (!(typeof baked === 'number' && baked > 0)) throw new Error('Missing DW scale on ' + id)
  profile.scale = 1
  console.log(id, 'DW', baked, 'Hades fit', Number((baked * scale).toFixed(3)))
}
writeFileSync('src/rigs.json', JSON.stringify(profiles, null, 2) + '\n')
console.log('Updated Hades scales and checked DW silhouettes.')
