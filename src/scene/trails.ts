import * as T from 'three'
import { clamp, flank } from './view.ts'

// A swept strip, sampled along a weapon arc or the same ballistic path as the
// projectile. The width and brightness fall off separately towards the tail.
export function trail() {
  const segments = 22
  const geometry = new T.PlaneGeometry(1, 1, segments, 1)
  const vertices = geometry.attributes.position as T.BufferAttribute
  vertices.setUsage(T.DynamicDrawUsage)
  const tint = new T.Color()
  const energy = { value: 1 }
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    uniforms: { tint: { value: tint }, energy },
    vertexShader: `
      varying vec2 v;
      void main() {
        v = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 v;
      uniform vec3 tint;
      uniform float energy;
      void main() {
        // At multisampled edges the pixel centre can lie outside the
        // strip. A negative base to pow() leaves black specks in bloom.
        float d = min(1.,abs(2.*v.y-1.));
        float hot = 1. - smoothstep(.025,.18,d);
        float falloff = pow(1. - d, 2.2);
        float edge = .64 * (1.-smoothstep(.0,.071,abs(d-.71))) * (1.-smoothstep(.69,1.,v.x));
        vec3 color = tint * (1.96*falloff+edge) + vec3(1.18,1.14,1.)*hot;
        // The transparent canvas sits on a painted sky. Fade coverage
        // with light output so the unlit strip edges leave the sky clear.
        float coverage = min(1., max(color.r,max(color.g,color.b)));
        gl_FragColor = vec4(color/max(coverage,.001), coverage*energy*smoothstep(.0,.76,v.x));
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  const top = new T.Vector3(), bottom = new T.Vector3()
  return {
    mesh,
    sweep(color: number, brightness: number, sample: (u: number, a: T.Vector3, b: T.Vector3) => void) {
      tint.setHex(color)
      energy.value = brightness
      for (let i = 0; i <= segments; i++) {
        sample(i/segments, top, bottom)
        vertices.setXYZ(i, top.x, top.y, top.z)
        vertices.setXYZ(i+segments+1, bottom.x, bottom.y, bottom.z)
      }
      vertices.needsUpdate = true
    },
  }
}

export function swing(side: number) {
  const arc = trail()
  const sign = -flank(side)
  return {
    mesh: arc.mesh,
    draw(t: number, height: number, scale: number, position: T.Vector3) {
      arc.mesh.visible = t > 0 && t < 1
      if (!arc.mesh.visible) return
      arc.mesh.position.copy(position)
      arc.mesh.position.y = height
      arc.mesh.scale.setScalar(scale)
      arc.sweep(side ? 0xff8235 : 0x45dfff, Math.sin(t*Math.PI), (u, a, b) => {
        const k = clamp(t*1.55 - (1-u)*.68)
        const angle = 1.76 - k*2.87
        const r = .97, w = .181 * Math.sin(u*Math.PI) ** .56
        const x = sign * Math.cos(angle), y = Math.sin(angle)*.87
        const z = .18 + .45*k
        a.set((r+w)*x, (r+w)*y, z)
        b.set((r-w)*x, (r-w)*y, z)
      })
    },
  }
}

// Sparks share one draw call and follow a fixed set of trajectories. Deriving
// positions from phase lets pause and playback speed work at any frame rate.
export function spray() {
  const mat = new T.MeshBasicMaterial({
    transparent: true, blending: T.AdditiveBlending, depthWrite: false,
  })
  const particles = new T.InstancedMesh(new T.OctahedronGeometry(), mat, 26)
  particles.frustumCulled = false
  particles.renderOrder = 6
  const point = new T.Object3D()
  const direction = new T.Vector3()
  const axis = new T.Vector3(0, 1, 0)
  const paths = Array.from({ length: particles.count }, (_, i) => {
    const angle = 2.39996 * i
    const velocity = .58 + .85*Math.cos(i*28.732)**2
    return new T.Vector3(velocity*Math.sin(angle), velocity*Math.cos(angle)+.32, .83*Math.cos(17*i))
  })
  return {
    particles,
    draw(t: number, color: number, rising: boolean) {
      mat.color.setHex(color).multiplyScalar(2.15)
      mat.opacity = 1 - t*t
      const flight = 1 - (1-t)**2
      paths.forEach((p, i) => {
        if (rising) {
          point.position.set(p.x*.53*flight, (1.35+p.y*.54)*t, p.z*.56+.23)
          point.rotation.set(0, i+t*2, .13*Math.cos(i+t*7))
        } else {
          point.position.copy(p).multiplyScalar(flight)
          point.position.y -= t*t*.78
          direction.copy(p)
          direction.y -= t*.78
          point.quaternion.setFromUnitVectors(axis, direction.normalize())
        }
        point.scale.set(.029, rising ? .091 : (i%3 ? .089 : .24)*(1-t), .029)
        point.scale.multiplyScalar((1-.54*t) * (.85+.36*Math.sin(i*3.3)))
        point.updateMatrix()
        particles.setMatrixAt(i, point.matrix)
      })
      particles.instanceMatrix.needsUpdate = true
    },
  }
}
