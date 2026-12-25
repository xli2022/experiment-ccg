import * as T from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'

// Headless measurements use the same skinned vertices as the battle renderer.
const loader = new GLTFLoader().register(() => ({
  name: 'EXT_texture_webp', loadTexture: async () => new T.Texture(),
}))
export const load = (bytes: Uint8Array) => loader.parseAsync(Uint8Array.from(bytes).buffer, '')

export function sample<T>(model: GLTF, clip: T.AnimationClip, count: number, measure: () => T) {
  const mixer = new T.AnimationMixer(model.scene)
  const action = mixer.clipAction(clip).setLoop(T.LoopOnce, 1).play()
  action.clampWhenFinished = true
  const values = Array.from({ length: count+1 }, (_, i) => {
    action.time = clip.duration * i / count
    mixer.update(0)
    model.scene.updateMatrixWorld(true)
    return measure()
  })
  mixer.stopAllAction()
  return values
}
