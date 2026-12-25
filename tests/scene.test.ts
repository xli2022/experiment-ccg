import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'three/addons/libs/fflate.module.js'
import { AnimationMixer, Bone, Box3, CanvasTexture, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  Scene, SkinnedMesh, Texture, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { fight } from '../src/battle.ts'
import { ids, makeUnit, roster } from '../src/units.ts'
import { formation, lens, type Space } from '../src/scene/view.ts'
import { Actor } from '../src/scene/actor.ts'
import { missile } from '../src/scene/effects.ts'
import { authored, Models, Rig, sockets, type RigId } from '../src/scene/rig.ts'
import profiles from '../src/rigs.json' with { type: 'json' }

const maps = {
  light: new CanvasTexture(), bases: [new CanvasTexture(), new CanvasTexture()], ripple: new CanvasTexture(),
}

function mockMarker() {
  const tag = { style: {} }, change = { style: {} }
  return {
    style: {}, classList: { toggle() {} },
    querySelector: (selector: string) => selector === '.tag' ? tag : selector === '.change' ? change : null,
  } as unknown as HTMLElement
}

function loadModel(id: string) {
  const bytes = gunzipSync(readFileSync(`public/models/${id}.glb.gz`))
  // Chrome decodes the embedded images in the browser test. Node only needs
  // texture objects for the Three.js skeleton and material tests.
  return new GLTFLoader().register(() => ({
    name: 'EXT_texture_webp', loadTexture: async () => new Texture(),
  })).parseAsync(Uint8Array.from(bytes).buffer, '')
}

test('every recruit and the deployed Sentry use the correct rig, materials and attack timing', async () => {
  assert.deepEqual(new Set(Object.keys(profiles)), new Set([...ids, 'SentryFixed']))
  assert.deepEqual(ids.filter(authored), ids.filter(id => ['Human', 'Monster'].includes(roster[id].family)))
  for (const id of Object.keys(profiles) as RigId[]) {
    const model = await loadModel(id)
    const rig = new Rig(id, model, new Texture())
    assert.ok(rig.focus > 0 && Number.isFinite(rig.focus), id)
    assert.equal(rig.scene.position.y, profiles[id].lift)
    assert.deepEqual(rig.scene.scale.toArray(), Array(3).fill(profiles[id].scale))
    rig.damageScale(1)
    const damage = profiles[id].takeDamageScale
    assert.deepEqual(rig.scene.scale.toArray(), damage.map(s => profiles[id].scale * s))
    rig.damageScale(0)
    assert.equal(rig.scene.scale.x, profiles[id].scale)
    assert.ok(rig.spec.strike > 0 && rig.spec.strike < 1, id)
    const bones: Bone[] = []
    let skinned = false
    rig.scene.traverse(obj => {
      if (obj instanceof SkinnedMesh) skinned = true
      if (obj instanceof Bone) bones.push(obj)
    })
    assert.ok(skinned && bones.length, id)
    const pose = () => bones.flatMap(bone => [...bone.position, ...bone.quaternion, ...bone.scale])
    const clips = [rig.spec.attack, rig.spec.die]
    if (rig.spec.special) clips.push(rig.spec.special.name)
    // Only the mobile Sentry walks. The deployed prefab defines a still pose here.
    if (id === 'SentryFixed') assert.equal(rig.spec.move, rig.spec.idle)
    else clips.push(rig.spec.move)
    for (const clip of clips) {
      rig.pose(clip, .1)
      const a = pose()
      rig.pose(clip, .68)
      const b = pose()
      assert.ok(b.every(Number.isFinite), id + ' ' + clip)
      assert.ok(a.some((n, i) => Math.abs(n - b[i]) > .00001), id + ' ' + clip)
    }
    if (authored(id)) {
      assert.deepEqual(model.animations.map(a => a.name), ['idle', 'attack', 'move', 'die'])
      const attack = model.parser.json.animations[1].extras
      assert.ok(Math.abs(rig.spec.strike * model.animations[1].duration - (attack.release ?? attack.impact)) < 1e-6)
      if (rig.spec.ranged) assert.ok(rig.muzzle, id)
      const other = new Rig(id, model, null, 1)
      assert.deepEqual(other.space(), rig.space())
      assert.equal(other.focus, rig.focus)
      const clearance = (clip: string, phase: number) => {
        rig.pose(clip, phase)
        rig.scene.updateMatrixWorld(true)
        return new Box3().setFromObject(rig.scene, true).min.y
      }
      const airborne = ['GriffinRider', 'DragonPup', 'IceDragon', 'FireDragon'].includes(id)
      assert.equal(rig.spec.altitude, 0, id)
      assert.equal(rig.spec.lift, 0, id)
      assert.equal(rig.spec.scale, 1, id)
      assert.ok(model.asset.extras?.battleScale > 0, id)
      const speed = model.parser.json.animations[2].extras.speed
      assert.ok('stride' in rig.spec, id)
      if (airborne) assert.equal(rig.spec.stride, null, id)
      else assert.ok(rig.spec.stride && Math.abs(rig.spec.stride - speed * model.animations[2].duration) < 1e-6, id)
      const height = clearance('idle', 0)
      assert.ok(airborne ? height > 1 && height < 2 : Math.abs(height) < .005, id)
      assert.ok(Math.abs(clearance('die', 1)) < .005, id)
      const body = (r: Rig) => {
        const meshes: Mesh[] = []
        r.scene.traverse(n => { if (n instanceof Mesh && n.material.map) meshes.push(n) })
        assert.ok(meshes.length, id)
        const material = meshes[0].material
        assert.ok(material instanceof MeshStandardMaterial)
        return material
      }
      const blue = body(rig), red = body(other)
      assert.ok(blue.normalMap && blue.roughnessMap && blue.metalnessMap, id)
      assert.equal(blue.map, red.map)
      rig.flash(0xff0000, .45)
      assert.ok(blue.emissive.r > 0 && red.emissive.r === 0, id)
      continue
    }
    for (const team of ['blue', 'red']) {
      const skin = readFileSync(`public/models/${id}-${team}.webp`)
      assert.equal(skin.toString('ascii', 8, 12), 'WEBP')
    }
  }
})

test('battle rigs preserve the authored bone proportions, including heads, jaws and mounts', async () => {
  for (const id of Object.keys(profiles) as RigId[]) {
    const model = await loadModel(id)
    const rig = new Rig(id, model, new Texture())
    const original = new AnimationMixer(model.scene)
    original.clipAction(model.animations.find(clip => clip.name === profiles[id].idle)!).play()
    original.update(0)
    model.scene.traverse(node => {
      if (!(node instanceof Bone)) return
      const copy = rig.scene.getObjectByName(node.name)!
      assert.ok(copy.scale.distanceTo(node.scale) < 1e-6, id + ' ' + node.name)
    })
  }
})

test('the refined meshes have complete surfaces and valid joint weights on every part', async () => {
  for (const id of Object.keys(profiles) as RigId[]) {
    const { scene } = await loadModel(id)
    scene.traverse(node => {
      if (!(node instanceof Mesh)) return
      const { geometry } = node
      const { position, uv, normal, color, skinIndex, skinWeight } = geometry.attributes
      const label = id + ' ' + node.name
      if (!normal) assert.ok(node.material instanceof MeshBasicMaterial && color, label)
      else assert.equal(normal.count, position.count, label)
      if (authored(id)) {
        // DW bodies carry UVs and painted maps. Props use vertex colours.
        assert.equal((uv ?? color).count, position.count, label)
        if (node.material.normalMap) assert.equal(geometry.attributes.tangent.count, position.count, label)
      } else {
        assert.equal(uv.count, position.count, label)
        assert.ok(color.count === position.count && color.normalized && color.itemSize === 3, label)
        assert.equal(geometry.index!.count % 12, 0, label)
      }
      assert.ok(geometry.index!.count > 0 && geometry.index!.count % 3 === 0, label)
      for (const index of geometry.index!.array) assert.ok(index < position.count, label)
      assert.ok(position.array.every(Number.isFinite) && (uv ?? color).array.every(Number.isFinite), label)
      const direction = new Vector3()
      for (let i = 0; normal && i < position.count; i++)
        assert.ok(Math.abs(direction.fromBufferAttribute(normal, i).length() - 1) < .001, label)
      if (!(node instanceof SkinnedMesh)) return
      assert.equal(skinIndex.count, position.count, label)
      assert.equal(skinWeight.count, position.count, label)
      for (let i = 0; i < position.count; i++) {
        let total = 0
        for (let k = 0; k < 4; k++) {
          assert.ok(skinIndex.getComponent(i,k) < node.skeleton.bones.length, label)
          const w = skinWeight.getComponent(i,k)
          assert.ok(w >= 0 && w <= 1, label)
          total += w
        }
        assert.ok(Math.abs(total - 1) < .0001, label)
      }
    })
  }
})

test('the Banshee mesh keeps the head and hair but drops the floating mask', async () => {
  const { scene } = await loadModel('Banshee')
  const active = new Set<string>()
  scene.traverse(node => {
    if (!(node instanceof SkinnedMesh)) return
    const { skinIndex, skinWeight } = node.geometry.attributes
    for (let i = 0; i < skinIndex.count; i++) {
      for (let k = 0; k < 4; k++) {
        if (skinWeight.getComponent(i, k) > 0)
          active.add(node.skeleton.bones[skinIndex.getComponent(i, k)].name)
      }
    }
  })
  assert.ok(active.has('Bip001_Head') && active.has('Bone001'))
  assert.ok(!active.has('Bone009'))
})

test('every idle moves the skinned mesh, loops smoothly and leaves the rest pose intact', async () => {
  for (const id of Object.keys(profiles) as RigId[]) {
    const model = await loadModel(id)
    const rig = new Rig(id, model, new Texture())
    const meshes: SkinnedMesh[] = []
    rig.scene.traverse(node => { if (node instanceof SkinnedMesh) meshes.push(node) })
    const sample = () => {
      rig.scene.updateMatrixWorld(true)
      const points: Vector3[] = []
      for (const mesh of meshes) {
        for (let i = 0; i < mesh.geometry.attributes.position.count; i += 7)
          points.push(mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld))
      }
      return points
    }
    const rest = sample()
    rig.pose('idle', 0)
    const start = sample()
    let travel = 0
    for (let i = 1; i <= 24; i++) {
      rig.pose('idle', i / 24)
      for (const [j, p] of sample().entries()) {
        const distance = start[j].distanceTo(p)
        assert.ok(Number.isFinite(distance), id)
        travel = Math.max(travel, distance)
        if (i === 24) assert.ok(distance < .01, id + ' jumps at the loop boundary')
        if (rig.spec.altitude) assert.ok(p.y + rig.spec.altitude > 0, id + ' clips the ground')
        if (id === 'Reaper') assert.ok(p.y > 0, 'The scythe and cloak must float clear of the floor')
      }
    }
    assert.ok(travel > .025, id + ' never moves')
    rig.pose(rig.spec.idle, 0)
    assert.ok(sample().every((p, i) => p.distanceTo(rest[i]) < .0001), id + ' drifts after idling')
  }
})

test('idle glances stay centered on the lane through both halves of the loop', async () => {
  for (const id of Object.keys(profiles) as RigId[]) {
    const rig = new Rig(id, await loadModel(id), new Texture())
    const head = rig.scene.getObjectByName('Bip001_Head') ?? rig.scene.getObjectByName('Bip01_Head')
    if (!head) continue
    // On Hades biped skeletons local +Z runs across the head toward -X.
    // Project it onto the ground to ignore nods and differences in posture.
    const across = new Vector3()
    let total = 0
    const samples = 64
    for (let i = 0; i < samples; i++) {
      rig.pose('idle', i / samples)
      head.updateWorldMatrix(true, false)
      across.setFromMatrixColumn(head.matrixWorld, 2)
      const yaw = Math.atan2(across.z, -across.x) * 180 / Math.PI
      assert.ok(Math.abs(yaw) < 10, id + ' looks off the lane by ' + yaw + ' degrees')
      total += yaw
    }
    assert.ok(Math.abs(total / samples) < 3, id + ' consistently looks to one side')
  }
})

test('ready stances keep both feet planted between keyframes while the knees flex', async () => {
  const fighters = ['Footman','Archer','Sniper','Boomerang','Valkyrie','Blunderbuss',
    'IceMage','DarkMage','FireMage','Zombie','BoneArcher','Cleric','Arclight','DarkGolem',
    'IceGolem','Slicebot','Fixomatic','Mushroom','Succubus'] as const
  for (const id of fighters) {
    const rig = new Rig(id, await loadModel(id), new Texture())
    const joint = (name: string) => rig.scene.getObjectByName(name)!.getWorldPosition(new Vector3())
    const points = authored(id) ? ['FootL', 'FootR', 'ToeL', 'ToeR', 'ToesL', 'ToesR'].filter(n => rig.scene.getObjectByName(n))
      : ['Bip001_L_Foot','Bip001_L_Toe0','Bip001_R_Foot','Bip001_R_Toe0']
    assert.ok(points.length >= 2, id)
    const knee = authored(id) ? 'ShinL' : 'Bip001_L_Calf'
    rig.idle(0, 0)
    const feet = points.map(joint)
    const start = joint(knee)
    let flex = 0
    for (let i = 1; i <= 57; i++) {
      rig.pose('idle', i / 57)
      for (const [j, name] of points.entries()) {
        const position = joint(name)
        // The taller ankles of Slicebot and Succubus sit above the sole.
        const height = authored(id) ? (name.startsWith('Toe') ? .06 : .18)
          : name.endsWith('Toe0') ? .05 : id === 'Slicebot' || id === 'Succubus' ? .2 : .16
        assert.ok(position.y < height, id + ' raised ' + name)
        assert.ok(position.distanceTo(feet[j]) < .001, id + ' slides ' + name)
      }
      flex = Math.max(flex, start.distanceTo(joint(knee)))
    }
    assert.ok(flex > .007, id + ' knees are rigid')
  }
})

test('the painted side of the Footman shield faces out through both guard poses', async () => {
  const rig = new Rig('Footman', await loadModel('Footman'), null)
  const shield = rig.scene.getObjectByName('Shield')!
  assert.ok(shield instanceof Mesh && shield.geometry.attributes.color)
  for (let i = 0; i < 48; i++) {
    rig.pose('idle', i / 48)
    const face = shield.localToWorld(new Vector3(0, 0, 1))
    const outward = face.sub(shield.getWorldPosition(new Vector3())).normalize()
    assert.ok(outward.z < -.5, 'Shield is facing the wielder')
  }
})

test('weapons stay in their grips through a complete idle and return after an attack', async () => {
  const grips: [RigId, string, string][] = [
    ['Archer', 'HandL', 'Bow'], ['Archer', 'HandR', 'Arrow'],
    ['Sniper', 'HandL', 'Rifle'], ['Sniper', 'HandR', 'Rifle'],
    ['Footman', 'HandL', 'Shield'], ['Footman', 'HandR', 'Sword'], ['Cleric', 'HandR', 'Book'],
    ['Blunderbuss', 'HandR', 'Blunderbuss_1'], ['Knight', 'RiderHandR', 'Lance'],
    ['Valkyrie', 'HandR', 'HammerR'], ['Valkyrie', 'HandL', 'HammerL'],
    ['Boomerang', 'HandR', 'Boomerang_1'],
    ['Reaper', 'Bip001_L_Hand', 'Bone040'], ['Reaper', 'Bip001_R_Hand', 'Bone040'],
    ['BoneArcher', 'Bip001_L_Hand', 'Point003'],
  ]
  for (const [id, wrist, weapon] of grips) {
    const model = await loadModel(id)
    const rig = new Rig(id, model, new Texture())
    const hand = rig.scene.getObjectByName(wrist)!, prop = rig.scene.getObjectByName(weapon)!
    rig.pose('idle', 0)
    const local = () => hand.worldToLocal(prop.getWorldPosition(new Vector3()))
    // The hand constraints are specified in the DW rig's original bind space.
    const scale = authored(id) ? model.asset.extras!.battleScale : 1
    const grip = local()
    const start = prop.getWorldPosition(new Vector3())
    let travel = 0
    for (let i = 1; i <= 47; i++) {
      rig.pose('idle', i / 47)
      const error = hand.localToWorld(grip.clone()).distanceTo(prop.getWorldPosition(new Vector3()))
      assert.ok(error / scale < .003, id + ' loses ' + weapon + ' at ' + i)
      travel = Math.max(travel, start.distanceTo(prop.getWorldPosition(new Vector3())))
    }
    assert.ok(travel / scale > .025, id + ' has no weapon movement')
    rig.pose(rig.spec.attack, rig.spec.strike, 10)
    rig.pose(rig.spec.attack, rig.spec.strike, 10.2)
    rig.pose('idle', 0, 11)
    rig.pose('idle', 0, 11.2)
    assert.ok(start.distanceTo(prop.getWorldPosition(new Vector3())) < .0001, id)
  }
})

test('each recruit keeps its calibrated size at all three star levels', async () => {
  const marker = mockMarker()
  for (const id of ids) {
    const model = await loadModel(id)
    const models = new Models()
    models.create = async key => new Rig(key, key === id ? model : await loadModel(key), new Texture())
    const { frames } = fight([1, 2, 3].map(level => makeUnit(id, level)), [makeUnit(id)])
    const frame = frames[0]
    const { slots, previous: prior } = formation([frame])[0]
    const actors = frame.lines[0].map(unit => new Actor(new Scene(), maps, unit, 0, marker))
    const spaces = await Promise.all(actors.map(actor => actor.load(models)))
    assert.deepEqual(spaces[1], spaces[0], id)
    assert.deepEqual(spaces[2], spaces[0], id)
    const view = lens(1280, 720, [frame], new Map(frame.lines.flat().map(u => [u.key, spaces[0]])))
    // Check both the entrance and the settled formation, including Sentry's turret.
    for (const shift of [.5, 1]) for (const actor of actors) {
      actor.draw({ view, frame, slots, prior, time: 1, shift, action: .8, sinceHit: -1, motion: true })
      const body = actor.root.children.find(child => child.visible)!
      const expected = profiles[id === 'Sentry' && shift === 1 ? 'SentryFixed' : id].scale
      const scale = body.getWorldScale(new Vector3())
      assert.ok(scale.toArray().every(axis => Math.abs(axis - expected) < 1e-6), id)
      assert.equal(actor.center.y, actors[0].center.y, id)
    }
  }
})

test('both teams face inward at a common angle in every idle slot', async () => {
  const team = () => Array.from({ length: 5 }, () => makeUnit('FireMage'))
  const { frames } = fight(team(), team())
  const frame = frames[0]
  const { slots, previous: prior } = formation(frames)[0]
  const marker = mockMarker()
  const models = new Models()
  const model = await loadModel('FireMage')
  models.create = async id => new Rig(id, model, new Texture())
  const size = (await models.create('FireMage', 0)).space()
  const view = lens(1280, 720, [frame], new Map(frame.lines.flat().map(u => [u.key, size])))
  let angle: number | undefined
  for (const side of [0, 1] as const) for (const unit of frame.lines[side]) {
    const actor = new Actor(new Scene(), maps, unit, side, marker)
    await actor.load(models)
    for (const motion of [true, false]) {
      actor.draw({ view, frame, slots, prior, time: 1, shift: 1, action: .5, sinceHit: -1, motion })
      const yaw = actor.root.rotation.y * (side ? 1 : -1)
      assert.ok(yaw > Math.PI / 2 && yaw < Math.PI * .75)
      angle ??= yaw
      assert.equal(yaw, angle)
    }
  }
})

test('waiting units follow battle time, stagger their motion and respect reduced motion', async () => {
  const { frames } = fight([makeUnit('Knight'), makeUnit('Footman')], [makeUnit('Zombie')])
  const frame = frames[0], unit = frame.lines[0][1]
  const marker = mockMarker()
  const actor = new Actor(new Scene(), maps, unit, 0, marker)
  const rig = new Rig('Footman', await loadModel('Footman'), null)
  const models = new Models()
  models.create = async () => rig
  const space = await actor.load(models)
  const view = lens(1280, 720, [frame], new Map(frame.lines.flat().map(u => [u.key, space])))
  const { slots, previous: prior } = formation(frames)[0]
  const plume = rig.scene.getObjectByName('Plume')!
  const draw = (time: number, motion = true) => {
    actor.draw({ view, frame, slots, prior, time, shift: 1, action: .5, sinceHit: -1, motion })
    return plume.getWorldPosition(new Vector3())
  }
  const rest = draw(0, false)
  draw(.1)
  const first = draw(.5)
  assert.deepEqual(draw(.5), first)
  assert.ok(draw(1).distanceTo(first) > .01)
  const current = draw(1)
  rig.idle(1, unit.key + 1)
  assert.ok(plume.getWorldPosition(new Vector3()).distanceTo(current) > .01)
  assert.ok(draw(2, false).distanceTo(rest) < .0001)
})

test('spell light tracks the projectile and clears when a shot is reused for an arrow', () => {
  const scene = new Scene()
  const shot = missile(scene, maps.light)
  const spill = scene.children.find(obj => obj instanceof Mesh && obj.material.map === maps.light)
  assert.ok(spill instanceof Mesh)
  const start = new Vector3(-3,1,0), end = new Vector3(3,1,0)
  shot.draw(start, end, 'IceDragon', .27)
  assert.ok(spill.visible && spill.position.x < 0 && spill.position.y < start.y)
  const opacity = spill.material.opacity
  shot.draw(start, end, 'IceDragon', .4)
  assert.ok(spill.position.x > 0 && spill.material.opacity < opacity, 'The pool dims as the shot rises')
  shot.hide()
  assert.ok(scene.children.every(obj => !obj.visible))
  shot.draw(start, end, 'Archer', .4)
  assert.equal(spill.visible, false)
})

test('ranged attack sockets resolve close to the animated units at release', async () => {
  for (const id of Object.keys(sockets) as RigId[]) {
    const rig = new Rig(id, await loadModel(id), new Texture())
    rig.pose(rig.spec.attack, rig.spec.strike)
    assert.ok(rig.muzzle, id)
    const origin = rig.muzzle.getWorldPosition(new Vector3()).add(new Vector3(0, rig.spec.altitude, 0))
    assert.ok(origin.y > 0 && origin.y < rig.space().top + 1 && origin.length() < 5, id)
  }
})

test('DW flyers carry their full hover, dive and landing in the GLB', async () => {
  // Mean clearance of the whole silhouette at eight phases of each loop.
  // Both the griffin and the shorter-legged dragons can dip a wing below
  // their paws. DW measures the dragons' claw clearance separately.
  const hover = { GriffinRider: [1.426, 1.320], DragonPup: [1.242, 1.203],
    FireDragon: [1.567, 1.613], IceDragon: [1.572, 1.597] }
  for (const id of Object.keys(hover) as (keyof typeof hover)[]) {
    const glb = await loadModel(id)
    const rig = new Rig(id, glb, null)
    const original = new AnimationMixer(glb.scene)
    const space = rig.space()
    for (const clip of glb.animations) {
      const reference = original.clipAction(clip).play()
      let clearance = 0
      for (let i = 0; i < 8; i++) {
        const phase = i / 8
        reference.time = phase * clip.duration
        original.update(0)
        glb.scene.updateMatrixWorld(true)
        rig.pose(clip.name, phase)
        rig.scene.updateMatrixWorld(true)
        const raw = new Box3().setFromObject(glb.scene, true)
        const fitted = new Box3().setFromObject(rig.scene, true)
        const label = id + ' ' + clip.name + ' at ' + phase
        clearance += raw.min.y / 8
        assert.equal(rig.scene.position.y, 0, label)
        assert.ok(Math.abs(fitted.min.y - raw.min.y) < .0001, label)
        assert.ok(fitted.getSize(new Vector3()).distanceTo(raw.getSize(new Vector3())) < .0001, label)
        if (clip.name === 'die') continue
        assert.ok(fitted.max.y <= space.top + .005, label)
        assert.ok(-fitted.min.z <= space.front + .005 && fitted.max.z <= space.back + .005, label)
      }
      if (clip.name === 'idle' || clip.name === 'move') {
        const target = hover[id][clip.name === 'idle' ? 0 : 1]
        assert.ok(Math.abs(clearance - target) < .01, id + ' ' + clip.name)
      }
      reference.stop()
    }
  }
})

test('large opposing flyers have casting room even before advancing to the front', async () => {
  const { frames } = fight([makeUnit('Footman'), makeUnit('IceDragon',3)], [makeUnit('FireDragon',3)])
  const sizes = new Map<number, Space>()
  for (const unit of frames[0].lines.flat()) {
    const rig = new Rig(unit.id, await loadModel(unit.id), null)
    sizes.set(unit.key, rig.space())
  }
  for (const [w,h] of [[390,844],[1640,920]]) {
    const view = lens(w,h,frames,sizes)
    const [left,right] = frames[0].lines
    const a = view.position(0,0,left), b = view.position(1,0,right)
    assert.ok(b.x - a.x > sizes.get(left[1].key)!.front + sizes.get(right[0].key)!.front)
    const opening = lens(w,h,[frames[0]],sizes)
    assert.equal(opening.span, view.span)
    assert.equal(opening.position(0,0,left).x, a.x)
    for (const { lines } of frames) for (const side of [0,1]) {
      if (lines[side].length) assert.equal(view.position(side,0,lines[side]).x, side ? b.x : a.x)
    }
  }
})

test('a three-star dragon keeps its original size and flight height when it moves to the front', async () => {
  const { frames } = fight([makeUnit('Footman'), makeUnit('FireDragon',3)], [makeUnit('Knight',3)])
  const unit = frames[0].lines[0][1]
  const beats = formation(frames)
  const promoted = beats.findIndex(beat => beat.slots.get(unit.key) === 0)
  assert.ok(promoted > 0)
  const marker = mockMarker()
  const actor = new Actor(new Scene(), maps, unit, 0, marker)
  const models = new Models()
  const rig = new Rig('FireDragon', await loadModel('FireDragon'), new Texture())
  models.create = async () => rig
  const size = await actor.load(models)
  const sizes = new Map(frames[0].lines.flat().map(u => [u.key, u === unit ? size : {front:.7, back:.7, top:1.5}]))
  const view = lens(1280, 720, frames, sizes)
  for (const i of [0, promoted]) {
    actor.draw({
      view, frame: frames[i], previous: frames[i-1], slots: beats[i].slots, prior: beats[i].previous,
      time: 0, shift: 1, action: 0, sinceHit: -1, motion: false,
    })
    assert.equal(actor.root.position.y, 0)
    actor.root.updateMatrixWorld(true)
    const clearance = new Box3().setFromObject(rig.scene, true).min.y
    assert.ok(Math.abs(clearance - 1.57) < .03, 'The baked hover should not get a second lift')
    assert.equal(actor.root.position.z, 0)
    const worldScale = rig.scene.getWorldScale(new Vector3())
    for (const axis of worldScale.toArray()) assert.ok(Math.abs(axis - rig.spec.scale) < 1e-6)
  }
})

test('survivors advance in deck order after a defeat', () => {
  const squad = ['Footman','Valkyrie','Sentry','IceMage','Archer'] as const
  const { frames } = fight(squad.map(id => makeUnit(id)), [makeUnit('Knight', 3)])
  const beats = formation(frames)
  const initial = frames[0].lines[0]
  const promotion = beats.find(beat => beat.slots.get(initial[1].key) === 0)!
  assert.ok(promotion.advance > 0)
  assert.ok(!promotion.slots.has(initial[0].key))
  frames[beats.indexOf(promotion)].lines[0].forEach((u, i) => {
    assert.equal(promotion.slots.get(u.key), i)
    assert.equal(promotion.previous.get(u.key), beats[0].slots.get(u.key))
  })
})

test('strikes have opposing targets and every combatant has its own place, including copies', () => {
  const team = (start: number) => Array.from({length: 5}, (_, i) => makeUnit(ids[(start + i) % ids.length]))
  for (let n = 0; n < ids.length; n++) {
    const { frames } = fight(team(n), team((n * 7) % ids.length))
    const beats = formation(frames)
    frames.forEach(({ lines, strikes }, i) => {
      const { slots } = beats[i]
      for (const line of lines) {
        const seats = line.map(u => slots.get(u.key)!)
        assert.deepEqual(seats, line.map((_, index) => index))
        assert.ok(seats.length <= 5)
      }
      for (const { from, to } of strikes) {
        const side = lines.findIndex(line => line.some(u => u.key === from))
        assert.ok(side >= 0 && lines[1 - side].some(u => u.key === to))
      }
    })
  }
})

test('a straight lineup mirrors the deck, separates the two leads and fits all screens', () => {
  for (const [width, height] of [[390,844], [768,1024], [1024,1024], [1280,720], [1920,800]]) {
    const { camera, position } = lens(width, height)
    for (const side of [0, 1]) for (let slot = 0; slot < 5; slot++) {
      const point = position(side, slot)
      const feet = point.clone().project(camera)
      const head = point.clone().setY(slot === 0 ? 2 : 1.65).project(camera)
      assert.equal(Math.sign(feet.x), side ? 1 : -1)
      if (slot > 0) {
        const prior = position(side, slot - 1).project(camera)
        assert.ok(side ? feet.x > prior.x : feet.x < prior.x)
        assert.equal(feet.y, prior.y)
        assert.equal(point.z, 0)
        const gap = position(1, 0).x - position(0, 0).x
        const stride = Math.abs(point.x - position(side, slot - 1).x)
        assert.ok(gap > 2 * stride)
        assert.ok(Math.abs(stride - (position(0, 0).x - position(0, 1).x)) < 1e-6)
      }
      assert.ok(Math.abs(feet.x) <= .88 && feet.y > -.55)
      assert.ok(head.y < .62 && head.y > feet.y)
    }
  }
})
