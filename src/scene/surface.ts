import * as T from 'three'
import type { RigId } from './rig.ts'

// Reflect a soft sky and sun in DW's metal maps. The orthographic camera
// gives us a constant eye direction, so no HDR environment map is needed.
export function teamEdge(source: T.MeshStandardMaterial, side: 0 | 1) {
  const material = source.clone()
  if (material.map) material.map.anisotropy = 4
  material.normalScale.multiplyScalar(.74)
  material.onBeforeCompile = shader => {
    shader.uniforms.sideLight = { value: new T.Color(side ? 0xff593b : 0x3cacff) }
    shader.fragmentShader = 'uniform vec3 sideLight;\n' + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = max(roughnessFactor, .34);
      `).replace(
      '#include <opaque_fragment>', `
        // At subpixel edges MSAA may extrapolate a vertex colour below
        // zero. Clamp before the square root used for metal reflections.
        vec3 paint = max(diffuseColor.rgb, vec3(0.));
        float top = smoothstep(-.48,.72,normal.y);
        float rim = 1. - saturate(normal.z);
        float gloss = 1. - roughnessFactor;
        vec3 ray = reflect(vec3(0.,0.,-1.),normal);
        float sky = smoothstep(-.16,.28,ray.y) * (1. - smoothstep(.36,.94,ray.y));
        float glint = pow(saturate(dot(ray,vec3(.51,.68,.526))),16.);
        vec3 bounce = mix(vec3(.24,.14,.23),vec3(.16,.23,.38),top);
        vec3 metal = paint * mix(vec3(.28,.19,.24), vec3(.56,.73,.96), top);
        metal += (.085 + sqrt(paint)) * (vec3(.25,.44,.77)*sky + vec3(1.32,1.02,.63)*glint)
          * (.24 + gloss);
        outgoingLight += mix(paint*bounce, metal, metalnessFactor);
        // Soft light on sun-facing hair and shoulders. Reflect the colour
        // of the team ring most strongly along the lower silhouette.
        vec3 edge = mix(sideLight,vec3(1.38,.91,.45),top);
        outgoingLight += edge * rim*rim * (.12 + .42*rim);
        outgoingLight += vec3(.003,.004,.009);
        #include <opaque_fragment>
      `,
    )
  }
  return material
}

// Highlights, soft fibres and edge glow for the remaining Hades skins.
type Finish = [enamel: number, velvet: number, glow: number]
const finishes: Partial<Record<RigId, Finish>> = {
  Banshee: [.18,.54,.43], Soulfire: [.19,.1,.82], FallenMage: [.26,.45,.24],
  DeathKnight: [.66,.17,.07], Reaper: [.13,.73,.08], FrostLich: [.34,.16,.3],
  Zombie: [.12,.18,0], BoneArcher: [.26,.14,0], Necromancer: [.29,.44,.08],
  Sphinx: [.63,.25,.04], Succubus: [.27,.35,.05], SkeletalDragon: [.25,.1,.06],
}

export function unitSurface(id: RigId, map: T.Texture) {
  const finish = finishes[id] ?? [.94,.04,.05]
  const material = new T.MeshPhongMaterial({
    map, vertexColors: true, specular: 0x575467, shininess: 23 + finish[0]*15, side: T.DoubleSide,
  })
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      finish: {value: new T.Vector3(...finish)},
      warmSkin: {value: id === 'Banshee' || id === 'Succubus'},
    })
    shader.fragmentShader = `
      uniform vec3 finish;
      uniform bool warmSkin;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 paint = max(diffuseColor.rgb, vec3(0.));
      float skin = warmSkin ? smoothstep(.12,.49,paint.r) * smoothstep(.025,.14,paint.r-paint.b)
        * smoothstep(.24,.54,paint.b/max(.02,paint.g)) : 0.;
      // Brass trim appears on both cloth and armour. Use the paint for
      // its mask so highlights follow the details on both team skins.
      float brass = smoothstep(.21,.51,paint.r) * smoothstep(.08,.23,paint.g)
        * (1. - smoothstep(.16,.46,paint.b/max(.02,paint.g)));
      float metal = max(finish.x * (1.-skin), brass*.82);
      float fibre = finish.y * (1.-skin);
      float cavity = 1.;
      #ifdef USE_COLOR
        cavity = smoothstep(.45,1.,vColor.g);
      #endif
      float rim = 1. - saturate(normal.z);
      float top = smoothstep(-.48,.76,normal.y);
      vec3 diffuseLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
      // Peach bounce under chins, lavender in the shadows and a cool fill
      // across front-facing planes. Keep shadows cast by the real arena sun.
      vec3 bounce = mix(vec3(.17,.098,.21),vec3(.12,.18,.27),top);
      bounce = mix(bounce,vec3(.31,.16,.14),skin);
      // A broad transition from the sky light to the underside keeps
      // curved volumes readable from the overhead battle camera.
      float key = dot(normal,vec3(-.32,.74,.59));
      float light = smoothstep(-.18,.68,key);
      vec3 lit = diffuseLight * mix(vec3(.79,.79,.98),vec3(1.25,1.16,1.15),light);
      lit += paint*bounce * mix(.62,1.,cavity);
      lit += skin * vec3(.062,.025,.014) * (.55+rim) + vec3(.002,.001,.006) * (1.-top);
      // A broad sky reflection and a softbox glint, both on curved metal.
      vec3 ray = reflect(vec3(0.,0.,-1.),normal);
      float sky = smoothstep(.09,.27,ray.y) * (1. - smoothstep(.33,.96,ray.y));
      float panel = pow(saturate(dot(ray,vec3(-.54,.68,.496))), 23.);
      float sheen = pow(saturate(dot(normal,vec3(.66,.57,.49))), 13.);
      vec3 reflection = mix(vec3(.54,.71,1.),vec3(1.,.82,.58),panel);
      vec3 spec = metal * reflection * (sky*.103 + panel*.31 + sheen*.135) * (.18+sqrt(paint));
      spec += reflectedLight.directSpecular * (.14 + metal*.46);
      lit += spec * (.18 + .82*cavity);
      // Plush edge light on fur and cloth, narrow glints on hard edges.
      vec3 lightEdge = mix(vec3(.20,.38,.84),vec3(1.32,.75,.35),top);
      float edge = pow(rim,3.6)*.56 + fibre*pow(rim,1.8)*.22;
      lit += lightEdge * edge * (.12 + .88*cavity);
      lit += (.072 + .13*fibre) * vec3(.56,.76,1.) * pow(max(0.,normal.y),8.) * cavity;
      lit += finish.z * (paint + .09) * (.195 + 1.16*rim*rim);
      float lum = dot(lit,vec3(.213,.715,.072));
      lit = max(vec3(.002), mix(vec3(lum),lit,1.1));
      outgoingLight = lit + totalEmissiveRadiance;
      #include <opaque_fragment>
    `)
  }
  return material
}
