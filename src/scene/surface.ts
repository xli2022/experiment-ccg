import * as T from 'three'
import { roster } from '../units.ts'
import type { RigId } from './rig.ts'

// Per-character finish on top of the painted Hades team colours. The three
// weights control hard highlights, soft fibres, and a translucent outer edge.
type Finish = [enamel: number, velvet: number, glow: number]
const finishes: Partial<Record<RigId, Finish>> = {
  Footman: [.94,.1,0], Archer: [.12,.86,0], Knight: [.68,.15,0],
  Valkyrie: [.68,.18,.08], GriffinRider: [.34,.56,0], Blunderbuss: [.4,.5,0],
  Boomerang: [.17,.68,0], Sniper: [.4,.44,0], Cleric: [.12,.74,0],
  FireMage: [.14,.72,.04], DarkMage: [.24,.5,.06], IceMage: [.24,.77,.07],
  Banshee: [.18,.54,.43], Soulfire: [.19,.1,.82], FallenMage: [.26,.45,.24],
  DeathKnight: [.66,.17,.07], Reaper: [.13,.73,.08], FrostLich: [.34,.16,.3],
  Zombie: [.12,.18,0], BoneArcher: [.26,.14,0], Necromancer: [.29,.44,.08],
  Sphinx: [.63,.25,.04], Succubus: [.27,.35,.05], SkeletalDragon: [.25,.1,.06],
  Squirrel: [.02,1,0], ShadowWolf: [.06,.95,0], Treant: [.05,.53,0],
  Alligator: [.29,.14,0], Toad: [.33,.1,0], SlimeGiant: [.35,.04,.42],
  Infector: [.32,.1,.03], Spider: [.47,.09,.05], Mushroom: [.17,.38,0],
  IceDragon: [.39,.1,.33], FireDragon: [.22,.2,.12], DragonPup: [.24,.17,.06],
}

export function unitSurface(id: RigId, map: T.Texture) {
  const family = id === 'SentryFixed' ? 'Robot' : roster[id].family
  const finish = finishes[id] ?? [.94,.04,.05]
  const material = new T.MeshPhongMaterial({
    map, vertexColors: true, specular: 0x575467, shininess: 23 + finish[0]*15, side: T.DoubleSide,
  })
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      finish: {value: new T.Vector3(...finish)},
      warmSkin: {value: family === 'Human' || id === 'Banshee' || id === 'Succubus'},
    })
    shader.fragmentShader = `
      uniform vec3 finish;
      uniform bool warmSkin;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 paint = diffuseColor.rgb;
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
