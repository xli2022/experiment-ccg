import { NodeIO, VertexLayout, type Primitive } from '@gltf-transform/core'
import * as T from 'three'

const io = new NodeIO().setVertexLayout(VertexLayout.SEPARATE)

// Keep animation channels, joint indices, bind matrices and attachment nodes
// in the source file. Only replace the mesh attributes and triangle lists.
export async function polishModel(glb: Uint8Array) {
  const model = await io.readBinary(glb)
  for (const node of model.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (mesh?.getName() !== 'Banshee') continue
    const mask = node.getSkin()?.listJoints().findIndex(joint => joint.getName() === 'Bone009')
    if (mask == null || mask < 0) throw new Error('Missing Banshee mask joint')
    for (const part of mesh.listPrimitives()) removeMask(part, mask)
  }
  for (const mesh of model.getRoot().listMeshes()) for (const part of mesh.listPrimitives()) {
    // The Skeletal Dragon reuses some accessors across limbs with
    // different topology. Editing a shared one corrupts subsequent limbs.
    for (const name of part.listSemantics()) {
      const attr = part.getAttribute(name)!
      if (attr.listParents().filter(p => p.propertyType === 'Primitive').length > 1)
        part.setAttribute(name, attr.clone())
    }
    subdivide(part, true)
    subdivide(part, false)
    const shade = ambientShade(part)
    // Some original rigs have unused, all-black vertex colours.
    const color = part.getAttribute('COLOR_0') ?? model.createAccessor().setBuffer(model.getRoot().listBuffers()[0])
    part.setAttribute('COLOR_0', color.setType('VEC3').setNormalized(true).setArray(shade))
  }
  return io.writeBinary(model)
}

// The Banshee and floating mask share a primitive. Only the mask is rigidly
// bound to Bone009. Subdivision compacts the unreferenced vertices away.
function removeMask(part: Primitive, mask: number) {
  const joints = part.getAttribute('JOINTS_0')!
  const weights = part.getAttribute('WEIGHTS_0')!
  const masked = Array.from({ length: joints.getCount() }, (_, i) => {
    const joint = joints.getElement(i, [] as number[]).indexOf(mask)
    if (joint < 0) return false
    const weight = weights.getElement(i, [] as number[])[joint]
    if (weight !== 0 && weight !== 1) throw new Error('Unexpected Banshee mask weight')
    return weight === 1
  })
  const index = part.getIndices()!
  const source = index.getArray()!
  const body: number[] = []
  for (let t = 0; t < source.length; t += 3) {
    const a = source[t], b = source[t+1], c = source[t+2]
    if (masked[a] !== masked[b] || masked[a] !== masked[c])
      throw new Error('Banshee mask shares a face with the body')
    if (!masked[a]) body.push(a, b, c)
  }
  index.setArray(new Uint16Array(body))
}

// Keep the charts and weights separate even when opposite sides of a seam
// occupy the same point. Only the geometric subdivision uses shared indices.
function subdivide(part: Primitive, adaptive: boolean) {
  const position = part.getAttribute('POSITION')!
  const normal = part.getAttribute('NORMAL')!
  const uv = part.getAttribute('TEXCOORD_0')!
  const skinIndex = part.getAttribute('JOINTS_0')
  const skinWeight = part.getAttribute('WEIGHTS_0')
  const source = part.getIndices()!.getArray()!
  const count = position.getCount()
  const p = Array.from({length: count}, (_, i) => new T.Vector3().fromArray(position.getArray()!, 3*i))
  const n = Array.from({length: count}, (_, i) => new T.Vector3().fromArray(normal.getArray()!, 3*i).normalize())
  const span = new T.Box3().setFromPoints(p).getSize(new T.Vector3()).length()
  const scale = 100000 / span
  const weld = new Map<string, number>()
  const ids = p.map(({x,y,z},i) => {
    const key = Math.round(x*scale) + ',' + Math.round(y*scale) + ',' + Math.round(z*scale)
    if (!weld.has(key)) weld.set(key, i)
    return weld.get(key)!
  })
  const smooth = p.map(() => new T.Vector3())
  const shortest = new Float32Array(count).fill(Infinity)
  type Edge = { a: number, b: number, plane: T.Vector3, sides: number, fold: number, mid?: T.Vector3 }
  const edges = new Map<number, Edge>()
  const key = (a: number, b: number) => Math.min(a,b) * count + Math.max(a,b)
  const face = new T.Vector3(), ab = new T.Vector3(), ac = new T.Vector3()
  function corner(a: number,b: number,c: number) {
    const i = ids[a], j = ids[b]
    ab.subVectors(p[b],p[a])
    ac.subVectors(p[c],p[a])
    smooth[i].addScaledVector(face, Math.atan2(ab.clone().cross(ac).length(), ab.dot(ac)))
    shortest[i] = Math.min(shortest[i], ab.length(), ac.length())
    const edgeKey = key(i,j), edge = edges.get(edgeKey)
    if (edge) {
      edge.sides++
      edge.fold = Math.min(edge.fold, edge.plane.dot(face))
    } else {
      edges.set(edgeKey,{a:i,b:j,plane:face.clone(),sides:1,fold:1})
    }
  }
  const triangles: number[] = []
  for (let t = 0;t<source.length;t+=3) {
    const a = source[t], b = source[t+1], c = source[t+2]
    // Collapsed faces otherwise introduce pinches and unstable normals.
    if (ids[a]===ids[b] || ids[b]===ids[c] || ids[c]===ids[a]) continue
    face.crossVectors(ab.subVectors(p[b],p[a]), ac.subVectors(p[c],p[a]))
    if (face.lengthSq() < span**4*1e-22) continue
    face.normalize()
    triangles.push(a,b,c)
    corner(a,b,c)
    corner(b,c,a)
    corner(c,a,b)
  }
  for (const i of weld.values()) smooth[i].normalize()

  // Follow the edge of an armour plate or an open surface like a curve.
  // Preserve tips, corners and junctions. Rounding them in the direction
  // of the average normal would blunt a blade or warp the front of a shield.
  const sharp = (e: Edge) => e.sides !== 2 || e.fold < .32
  const crease: number[][] = p.map(()=>[])
  const ring: number[][] = p.map(()=>[])
  for (const e of edges.values()) {
    const {a,b}=e
    ring[a].push(b)
    ring[b].push(a)
    if (sharp(e)) {
      crease[a].push(b)
      crease[b].push(a)
    }
  }
  const tangent: (T.Vector3 | undefined)[] = []
  const relaxed = p.map(v=>v.clone())
  for (const i of weld.values()) {
    const line = crease[i], links = line.length?line:ring[i]
    if (!links.length) continue
    // Round a solid rim very slightly into its adjacent panels on the
    // last pass. Both sides of a UV seam use the same inset. Open hems,
    // hair cards and the tips of blades keep their exact boundary.
    if (!adaptive && line.length >= 2 && line.every(j => edges.get(key(i,j))!.sides === 2)) {
      let bend = 0
      for (const j of ring[i]) bend += smooth[i].dot(ab.subVectors(p[j],p[i]).normalize())
      const radius = Math.min(span * .0025, shortest[i] * .12)
      relaxed[i].addScaledVector(smooth[i], radius * T.MathUtils.clamp(3 * bend / ring[i].length, -1, 1))
    }
    if (line.length) {
      if (line.length!==2) continue
      const a = ab.subVectors(p[line[0]],p[i]).normalize()
      const b = ac.subVectors(p[line[1]],p[i]).normalize()
      if (a.dot(b)>-.53) continue
      tangent[i]=a.clone().sub(b).normalize()
    }
    // Use an inverse-distance average. A long, thin triangle should not
    // drag a short neighbouring feature towards its far end.
    const offset = new T.Vector3()
    for (const j of links) offset.add(ab.subVectors(p[j],p[i]).normalize())
    offset.multiplyScalar(shortest[i]*(adaptive ? .243 : .18)/links.length)
    offset.clampLength(0, shortest[i]*(adaptive ? .079 : .058))
    relaxed[i].add(offset)
  }
  const lift = new T.Vector3(), delta = new T.Vector3()
  for (const e of edges.values()) {
    const {a,b}=e, u = smooth[a], v = smooth[b]
    delta.subVectors(p[b],p[a])
    const length = delta.length()
    lift.set(0,0,0)
    if (sharp(e)) {
      const s = tangent[a], t = tangent[b]
      if (s) lift.addScaledVector(s,s.dot(delta)).sub(delta)
      if (t) lift.sub(ab.copy(t).multiplyScalar(t.dot(delta))).add(delta)
      lift.multiplyScalar(.117)
    } else {
      // The endpoint tangent planes define a cubic edge, shared by every
      // UV island touching it. Limit the correction near folds.
      lift.copy(v).multiplyScalar(v.dot(delta)).addScaledVector(u,-u.dot(delta))
      lift.multiplyScalar(.121*T.MathUtils.smoothstep(u.dot(v),-.55,.45))
    }
    lift.addScaledVector(delta,-lift.dot(delta)/delta.lengthSq())
    lift.clampLength(0,.21*Math.min(shortest[a],shortest[b]))
    // Allocate the extra ring only where the curve is visible. Flat panels
    // and small painted details stay inexpensive even at the highest tier.
    if (adaptive && (length<span*.015 || lift.length()<span*.00084)) continue
    e.mid = new T.Vector3().lerpVectors(relaxed[a],relaxed[b],.5).add(lift)
  }

  const positions: number[] = [], normals: number[] = [], coords: number[] = []
  const indices: number[] = [], joints: number[] = [], weights: number[] = []
  const cached = new Map<string,number>()
  const old = new Int32Array(count).fill(-1)
  const texels = uv.getArray()!
  function vertex(i: number) {
    if (old[i]>=0) return old[i]
    const j = ids[i], s = smooth[j], alignment = s.dot(n[i])
    if (alignment>.05) {
      // Share the complete normal on a continuous surface. Retain the
      // authored split on the two sides of a hard ridge.
      const blend = crease[j].length ? .26 + .68 * T.MathUtils.smoothstep(alignment,.52,.98) : 1
      // Keep the coarse tangent field through the second pass so extra
      // triangles on a curved patch do not create ripples in the highlights.
      n[i].lerp(s, adaptive ? blend : crease[j].length ? .22 : .1).normalize()
    }
    const bones = skinIndex?.getElement(i,[]), influences = skinWeight?.getElement(i,[])
    const u = texels[2*i], v = texels[2*i+1]
    const signature=[j,u,v,...n[i].toArray(),...(bones??[]),...(influences??[])].join(',')
    const duplicate = cached.get(signature)
    if (duplicate!==undefined) return old[i]=duplicate
    const id = positions.length/3
    cached.set(signature,id)
    relaxed[j].toArray(positions,3*id)
    n[i].toArray(normals,3*id)
    coords.push(u,v)
    if (bones && influences) {
      joints.push(...bones)
      weights.push(...influences)
    }
    return old[i]=id
  }

  // A midpoint at a joint can inherit up to eight different influences.
  // Combine duplicates before retaining the four strongest for WebGL.
  function bindEdge(a: number, b: number) {
    const blend = new Map<number, number>()
    for (const i of [a,b]) for (let k = 0; k < 4; k++) {
      const w = weights[4*i+k], j = joints[4*i+k]
      if (w > 0) blend.set(j, (blend.get(j) ?? 0) + w)
    }
    const top = [...blend].sort((a,b) => b[1]-a[1] || a[0]-b[0]).slice(0,4)
    const sum = top.reduce((s,v) => s+v[1], 0)
    for (let k = 0; k < 4; k++) {
      joints.push(top[k]?.[0] ?? 0)
      weights.push(top[k] ? top[k][1]/sum : 0)
    }
  }

  const split = new Map<number,number>()
  function midpoint(a: number,b: number,i: number,j: number) {
    const mid = edges.get(key(ids[a],ids[b]))!.mid
    if (!mid) return -1
    const edgeKey = key(i,j), hit = split.get(edgeKey)
    if (hit!==undefined) return hit
    const index = positions.length/3
    split.set(edgeKey,index)
    mid.toArray(positions,3*index)
    // A curved edge's tangent at the midpoint is nearly parallel to its
    // chord. Remove the along-edge error that linear normal interpolation
    // leaves on uneven triangles. Retain split normals along hard edges.
    ab.addVectors(n[a],n[b])
    if (!crease[ids[a]].length && !crease[ids[b]].length) {
      delta.subVectors(p[b],p[a]).normalize()
      ab.addScaledVector(delta, -.42 * delta.dot(ab))
    }
    if (ab.lengthSq()<1e-10) ab.copy(n[a])
    ab.normalize().toArray(normals,3*index)
    coords.push((coords[2*i]+coords[2*j])*.5,(coords[2*i+1]+coords[2*j+1])*.5)
    if (skinIndex) bindEdge(i,j)
    return index
  }
  // Triangulate mixed-resolution patches with all the shared edge points.
  // This avoids T-junctions even on a moving limb.
  function stitch(a: number,b: number,c: number,d: number,e: number,f: number) {
    if (e<0 && f<0) indices.push(a,d,c, d,b,c)
    else if (e<0) indices.push(a,d,f, d,b,c, d,c,f)
    else if (f<0) indices.push(a,d,c, d,e,c, d,b,e)
    else indices.push(a,d,f, d,b,e, f,e,c, d,e,f)
  }
  for (let t = 0;t<triangles.length;t+=3) {
    const i = triangles[t], j = triangles[t+1], k = triangles[t+2]
    const a = vertex(i), b = vertex(j), c = vertex(k)
    const d = midpoint(i,j,a,b), e = midpoint(j,k,b,c), f = midpoint(k,i,c,a)
    if (d>=0) stitch(a,b,c,d,e,f)
    else if (e>=0) stitch(b,c,a,e,f,d)
    else if (f>=0) stitch(c,a,b,f,d,e)
    else indices.push(a,b,c)
  }
  if (positions.length/3 > 65535) throw new Error('Refined mesh exceeds 16-bit indices')
  part.getIndices()!.setArray(new Uint16Array(indices))
  position.setArray(new Float32Array(positions))
  // Reduce noisy mantissa bits for gzip. Never clamp repeating islands
  // (some models deliberately sample outside the first texture tile).
  normal.setArray(Float32Array.from(normals, v => Math.round(v*4096)/4096))
  if (!adaptive && coords.every(v => v >= 0 && v <= 1))
    uv.setNormalized(true).setArray(Uint16Array.from(coords, v => Math.round(v*65535)))
  else uv.setNormalized(false).setArray(new Float32Array(coords))
  if (skinIndex && skinWeight) {
    skinIndex.setArray(joints.every(j => j < 256) ? new Uint8Array(joints) : new Uint16Array(joints))
    skinWeight.setArray(new Float32Array(weights))
  }
}

// Approximate each nearby triangle as a disc. Its apparent solid angle
// darkens crevices under overlapping plates, collars and tufts of hair.
// Work in bind space with a short reach so a moving arm doesn't leave a
// permanent shadow on the torso. Store cool, soft shade in vertex colours.
function ambientShade(part: Primitive) {
  const xyz = part.getAttribute('POSITION')!.getArray()!
  const normal = part.getAttribute('NORMAL')!.getArray()!
  const tri = part.getIndices()!.getArray()!
  const box = new T.Box3()
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  const faces = new Float32Array(7 * tri.length/3)
  for (let i = 0, f = 0; i<tri.length; i+=3, f+=7) {
    a.fromArray(xyz, 3*tri[i])
    b.fromArray(xyz, 3*tri[i+1])
    c.fromArray(xyz, 3*tri[i+2])
    box.expandByPoint(a).expandByPoint(b).expandByPoint(c)
    faces[f] = (a.x+b.x+c.x)/3
    faces[f+1] = (a.y+b.y+c.y)/3
    faces[f+2] = (a.z+b.z+c.z)/3
    b.sub(a).cross(c.sub(a))
    faces[f+6] = b.length() / (2*Math.PI)
    b.normalize().toArray(faces, f+3)
  }
  const range2 = box.getSize(a).lengthSq() * .12**2
  const colors = new Uint8Array(xyz.length)
  for (let i = 0; i<xyz.length; i+=3) {
    const x = xyz[i], y = xyz[i+1], z = xyz[i+2]
    const nx = normal[i], ny = normal[i+1], nz = normal[i+2]
    let blocked = 0
    for (let f = 0; f<faces.length; f+=7) {
      const dx = faces[f]-x, dy = faces[f+1]-y, dz = faces[f+2]-z
      const d2 = dx*dx + dy*dy + dz*dz
      if (d2 >= range2 || d2 === 0) continue
      const visible = nx*dx + ny*dy + nz*dz
      const facing = -(faces[f+3]*dx + faces[f+4]*dy + faces[f+5]*dz)
      if (visible <= 0 || facing <= 0) continue
      const area = faces[f+6]
      blocked += visible*facing/d2 * (area/(area+d2)) * (1-d2/range2)**2
    }
    const depth = 1 - Math.exp(-1.32 * blocked)
    colors[i] = Math.round(255-123*depth)
    colors[i+1] = Math.round(255-134*depth)
    colors[i+2] = Math.round(255-98*depth)
  }
  return colors
}
