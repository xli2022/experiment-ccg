import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Document, NodeIO } from '@gltf-transform/core'
import { polishModel } from '../scripts/sculpt.ts'

// Two adjacent panels of a curved shell share the middle edge in space
// but live on different parts of the texture. Include a collapsed triangle
// and a redundant point as found in the Hades exports.
test('mesh cleanup smooths a curve across a UV seam without joining its paint', async () => {
  const io = new NodeIO()
  const doc = new Document()
  const buf = doc.createBuffer()
  const xyz = [-1,0,0, 0,0,.5, 0,1,.5, -1,1,0, 0,0,.5, 1,0,0, 1,1,0, 0,1,.5, 1,1,0]
  const uv = [0,0, .25,0, .25,1, 0,1, .75,0, 1,0, 1,1, .75,1, .5,.5]
  const attr = (type: 'VEC3' | 'VEC2', data: number[]) => doc.createAccessor().setBuffer(buf)
    .setType(type).setArray(new Float32Array(data))
  const patch = doc.createPrimitive()
    .setAttribute('POSITION', attr('VEC3', xyz))
    .setAttribute('NORMAL', attr('VEC3', Array(9).fill([0,0,1]).flat()))
    .setAttribute('TEXCOORD_0', attr('VEC2', uv))
    .setIndices(doc.createAccessor().setBuffer(buf).setType('SCALAR')
      .setArray(new Uint16Array([0,1,2, 0,2,3, 4,5,6, 4,6,7, 6,8,7])))
  doc.createScene().addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(patch)))
  const refined = await io.readBinary(await polishModel(await io.writeBinary(doc)))
  const part = refined.getRoot().listMeshes()[0].listPrimitives()[0]
  const position = part.getAttribute('POSITION')!, map = part.getAttribute('TEXCOORD_0')!
  const left: number[][] = [], right: number[][] = []
  for (let i = 0; i < position.getCount(); i++) {
    const point = position.getElement(i, [] as number[])
    const [u] = map.getElement(i, [] as number[])
    assert.ok(u < .26 || u > .74)
    if (Math.abs(point[0]) < 1e-6) (u < .5 ? left : right).push(point)
  }
  assert.ok(left.length >= 3)
  assert.deepEqual(left.sort(), right.sort())
  assert.equal(new Set(part.getIndices()!.getArray()!).size, position.getCount())
  assert.ok(part.getIndices()!.getCount() > 4 * 12)
})
