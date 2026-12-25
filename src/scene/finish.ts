import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import type { Lens } from './view.ts'

const vertexShader = `
  varying vec2 coord;
  void main() {
    coord = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }`

// The capture is linear HDR until the final pass. Blur only the bright parts
// of the scene at quarter resolution, leaving labels and the sky alone.
const extract = `
  varying vec2 coord;
  uniform sampler2D source;
  uniform vec2 texel;
  vec3 bright(vec2 delta) {
    vec3 c = clamp(texture2D(source, coord + delta * texel).rgb, 0., 16.);
    // Keep the colour of saturated spells, and reserve a full halo for
    // light sources. A bright diffuse texture should still show its grain.
    float peak = max(c.r, max(c.g, c.b));
    float l = mix(peak, dot(c,vec3(.213,.715,.072)), .38);
    return c * (min(1., 4./max(peak,.01)) * smoothstep(.72, 1.64, l));
  }
  void main() {
    gl_FragColor = .25 * vec4(bright(vec2(-1,-1)) + bright(vec2(-1,1)) +
                              bright(vec2(1,-1)) + bright(vec2(1,1)), 4.);
  }`

const blur = `
  varying vec2 coord;
  uniform sampler2D source;
  uniform vec2 delta;
  vec3 pair(float k) {
    return texture2D(source, coord + k*delta).rgb + texture2D(source, coord - k*delta).rgb;
  }
  void main(){
    vec3 c = .22703 * texture2D(source,coord).rgb + .316216 * pair(1.3846) + .07027 * pair(3.2308);
    gl_FragColor = vec4(c, 1.);
  }`

const composite = `
  varying vec2 coord;
  uniform sampler2D source, glow, depth;
  uniform vec2 radius, texel;
  uniform float range, focus, falloff;
  float occlusion(vec2 offset, float z) {
    vec2 dx = offset * radius;
    // Opposite samples cancel sloping surfaces. Fade distant silhouettes
    // before they occlude a surface they are not in contact with.
    vec2 d = (z - vec2(texture2D(depth, coord+dx).r, texture2D(depth, coord-dx).r)) * range;
    vec2 near = smoothstep(.035,.26,d) * (1. - smoothstep(.38,1.18,d));
    return max(near.x,near.y) * smoothstep(.02,.14,d.x+d.y);
  }
  vec4 soften(vec2 offset) {
    return texture2D(source, coord+offset) + texture2D(source, coord-offset);
  }
  void main(){
    vec4 c = texture2D(source, coord);
    if (c.a == 0.) {
      gl_FragColor = vec4(0.);
      return;
    }
    float z = texture2D(depth, coord).r;
    // The camera is orthographic. Measure distance from the combat line
    // in scene units, so a dragon in front of the far bank stays sharp.
    float distanceToLane = (z - focus) * range / falloff;
    float farBank = smoothstep(1.65,3.15,distanceToLane);
    float blur = farBank + smoothstep(3.1,5.,-distanceToLane);
    if (z < 1. && blur > .0) {
      vec2 stepUV = texel * clamp(.0017/texel.y, 1., 2.1);
      vec4 soft = soften(stepUV*vec2(.92,.38)) + soften(stepUV*vec2(-.38,.92));
      c = mix(c, .25*soft, .72*blur);
      c.rgb = mix(c.rgb, vec3(.32,.51,.64)*c.a, .087*farBank);
    } else if (z < 1.) {
      float shadow = occlusion(vec2(1,0),z) + occlusion(vec2(0,1),z)
                    + occlusion(vec2(.37,.37),z) + occlusion(vec2(-.37,.37),z);
      c.rgb *= 1. - vec3(.135,.135,.104)*shadow;
    }
    // Resolve MSAA coverage in linear colour before grading, then restore
    // premultiplied alpha for compositing over the CSS landscape.
    c.a = min(c.a, 1.);
    c.rgb /= max(c.a, .001);
    c.rgb += texture2D(glow, coord).rgb * .285;
    float lum = dot(c.rgb,vec3(.2126,.7152,.0722));
    c.rgb = max(vec3(0.), mix(vec3(lum),c.rgb,1.085));
    c.rgb *= mix(vec3(.89,.94,1.04), vec3(1.06,1.035,.99), smoothstep(.02,.42,lum));
    vec3 excess = max(c.rgb-.64, vec3(0.));
    c.rgb = min(c.rgb, .64) + .36*(1.-exp(-excess/.36));
    gl_FragColor = c;
    #include <colorspace_fragment>
    gl_FragColor.rgb *= c.a;
  }`

export function finish(renderer: T.WebGLRenderer) {
  if (!renderer.extensions.has('EXT_color_buffer_float')) return null
  // Float color buffers can support fewer samples than the default framebuffer.
  const gl = renderer.getContext() as WebGL2RenderingContext
  const levels: Int32Array = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)
  const depthLevels: Int32Array = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, gl.SAMPLES)
  const samples = levels.find(n => n <= 4 && depthLevels.includes(n)) ?? 0
  const makeTarget = (main = false) => new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType, depthBuffer: main,
    samples: main ? samples : 0,
    ...(main ? { depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType) } : {}),
  })
  const color = makeTarget(true), bright = makeTarget(), temp = makeTarget()
  const source = { value: color.texture }, texel = { value: new T.Vector2() }
  const radius = { value: new T.Vector2() }, range = { value: 1 }
  const focus = { value: 0 }, falloff = { value: 1 }
  const delta = { value: new T.Vector2() }
  const pass = (fragmentShader: string, uniforms: Record<string, T.IUniform>) => new T.ShaderMaterial({
    vertexShader, fragmentShader, uniforms, depthWrite: false, depthTest: false,
  })
  const isolate = pass(extract, { source, texel })
  const diffuse = pass(blur, { source: { value: bright.texture }, delta })
  const grade = pass(composite, {
    source, glow: { value: bright.texture }, depth: { value: color.depthTexture }, radius, range, focus, falloff, texel,
  })
  const quad = new FullScreenQuad(isolate)
  function render(effect: T.ShaderMaterial, target: T.WebGLRenderTarget | null) {
    renderer.setRenderTarget(target)
    quad.material = effect
    quad.render(renderer)
  }
  return {
    resize(view: Lens) {
      const size = renderer.getDrawingBufferSize(new T.Vector2())
      color.setSize(size.x, size.y)
      bright.setSize(Math.ceil(size.x/4), Math.ceil(size.y/4))
      temp.setSize(bright.width, bright.height)
      texel.value.set(1/size.x, 1/size.y)
      radius.value.set(.09/view.span, .09/view.vertical)
      range.value = view.camera.far - view.camera.near
      focus.value = (-view.camera.matrixWorldInverse.elements[14] - view.camera.near) / range.value
      falloff.value = Math.max(1, view.vertical * (view.portrait ? .062 : .095))
    },
    draw(scene: T.Scene, camera: T.Camera) {
      renderer.setRenderTarget(color)
      renderer.render(scene, camera)
      render(isolate, bright)
      diffuse.uniforms.source.value = bright.texture
      delta.value.set(1/bright.width, 0)
      render(diffuse, temp)
      diffuse.uniforms.source.value = temp.texture
      delta.value.set(0, 1/bright.height)
      render(diffuse, bright)
      render(grade, null)
    },
    dispose() {
      for (const item of [color, bright, temp, isolate, diffuse, grade, quad]) item.dispose()
    },
  }
}
