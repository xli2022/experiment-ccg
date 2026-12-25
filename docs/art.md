# Rumble Row artwork

## The shop

The [kingdom](../public/art/kingdom.webp) frames the shop with a castle, a waterfall and blue crystals. The illustration was generated for Rumble Row with ImageGen using the Hades portraits of Footman, Archer and Dragon Pup as style references. The castle and waterfall sit outside the card rows on wide screens. The open center keeps the squad visible on narrow screens.

The [cards](../src/cards.css) pair full-width illustrations with warm paper, dark outlines and slight variations in angle. The [print texture](../public/art/paper.svg) is a repeating SVG grain filter. The [crown](../public/crest.svg), [interface icons](../src/Icons.tsx) and [prize](../public/art/prize.svg) are SVGs.

Luckiest Guy and Lilita One provide the lettering. Longer descriptions use Mont from Hades. Both web and offline builds bundle the fonts.

## Card art

![The 48 illustrated cards grouped by faction](cards.jpg)

The built-in ImageGen tool used the regular Hades portraits as references for [48 new illustrations](../public/units). The [first pass](portrait-prompts.md) established a setting and an action for each unit. The [second pass](portrait-prompts.md#foreground-and-background) brought the characters closer, sharpened the light along their silhouettes and softened distant scenery. The Banshee’s amber eyes stand out against a violet sky, with the moon and castle out of focus beyond her.

The [taller paintings](portrait-prompts.md#taller-illustrations) extend the scene above and below the original composition. Each is a 656 × 738 WebP named after its unit ID. The [shop cards](../src/Card.tsx) and [Unit Guide](../src/Guide.tsx) share these files. At 1600 × 900 the visible illustration on a shop card is 192 pixels tall, up from 150.

Each faction has six portraits facing left and six facing right. For nearly head-on poses, the weapon or gesture determines the direction. The [portrait component](../src/Card.tsx) mirrors selected illustrations and their horizontal crop offsets together. Each unit faces the same direction in the shop, squad and full gallery. The source files and battle models stay unchanged.

[Compare earlier card crops at the same width](portraits.jpg) for Archer, Piercebot, Reaper, Alligator and Banshee. Most faces sit near the upper third of the picture. Robots with overhead weapons have a lower eye line to leave room for both the weapon and the lens. The same [framing](../src/Card.tsx) follows a unit from the shop into the squad, including during dragging and inspection. The rank stars sit along the top edge, with attack, health and name on the paper below. Shine and frost fade toward the center to keep faces clear.

[Compare three crops for Boomwalker and Plasmodrone](zoom.jpg). The center column shows the current shop and squad framing. Both lenses stay prominent while the running legs and curved tail make the two machines easy to tell apart. The [browser checks](../tests/visuals.browser.ts) keep the key features of all 12 Robots in view and check that they fill at least 60% of the picture along one axis.

Open a portrait in the guide to see the [complete picture](gallery.jpg) without the card crop, frame or badges. Use the arrows or swipe to browse. Escape closes the picture and returns focus to the card.

The Human and Monster portraits follow the current DW rigs and equipped models. Wolf has ivory claws, Slime bites with a rippling, limbless body and Fire Dragon has a bare neck. Keep manufactured decorations off all Monster units.

The [DW importer](../scripts/sync-dw.ts) copies the 48 paintings from the unit folders. The Hades import preserves these files. When adding a unit, place its illustration in `public/units/<UnitId>.webp` and check it at both shop and gallery sizes. Start with the full painting centered. If needed, set the width and horizontal and vertical offsets in `framing` as percentages of the picture area. Check the face and signature equipment with three stars and the frozen shop effect visible.

### Robot portraits

[Compare the 12 Hades portraits with their Rumble Row cards](robots.jpg). Each [Robot painting](portrait-prompts.md#robot-portraits) follows the original pose, lens shape and weapon proportions. The battle models provided a reference for details outside the source portraits, including Slicebot’s legs and Arclight’s boots.

In the [shop](robot-shop.jpg), Boomwalker’s bright lens sits just below the brass tank, and Plasmodrone’s green crest stands out against the sunset. The barrel and muzzle flash identify Sentry even at phone size. Open the full paintings in the Unit Guide to see the tops of Boomwalker’s tanks and the lightning from Plasmodrone’s tail cannon.

## The forest arena

The [3D field](../src/scene/field.ts) uses the same valley as a distant backdrop. The [model importer](../scripts/sync-models.ts) reads the baked material for Hades’ Arena 6 and converts its ground texture to a [2048 × 2048 WebP](../public/art/arena6.webp). The field maps the clearing across a horizontal plane, rotating the path to align with the two squads and centering the stone inlay between the lead units. Warm sunlight falls across the centre stones. Vertex colours on the path soften into cool shade under the trees. The floor also receives real-time shadows, with the shadow resolution matched to the projected size of the fighters.

The [verges](../src/scene/architecture.ts) are triangle meshes with vertex colors. A vertex shader bends the foliage in the wind. Each bank draws in a single call. The flags ripple above instanced rocks and crystals in each team's colour. [Leaves and pollen](../src/scene/atmosphere.ts) share one draw call. These animations share the battle clock and respect pause and reduced motion.

The [renderer](../src/scene/finish.ts) uses the depth of the combat line to keep fighters sharp as the grass softens in front of and behind them. Light from sparks, polished metal and spells blooms at quarter resolution. Both effects share the final colour pass with contact shading. On devices without floating-point colour buffers, the game draws the lit scene directly. The interface stays sharp on both paths.

The [team rings](../src/scene/effects.ts) combine the contact shadow, coloured rim and gold inlays in one decal. Spell light travels along the ground and fades as the projectile rises. Impacts send a separate ripple across the stones.

## Character models

The [Human and Monster lineup](battle.jpg) uses DW's complete animated scenes. The importer keeps the skeleton, weights, tangents, vertex colours and animation samples. It packs the embedded images as WebP, with a maximum side of 1024 pixels for colour and normal maps and 512 for metallic roughness. The [battle material](../src/scene/surface.ts) uses the metal and roughness maps to reflect a cool sky and warm sunlight. A blue or red edge light echoes the team's base ring. Unlit effects retain their own colours.

### Battle sizes

The [DW lineup](lineup.png) compares all 24 equipped models in their opening poses at the same scale. Footman is 10% larger than in the previous set. Fire Dragon and Ice Dragon have shorter bodies, tails and legs. Their wingtips can dip below their claws in flight.

The [size importer](../scripts/sync-sizes.ts) reads each Hades model's prefab scale. Robot and Undead models use that scale directly. For each DW replacement, the importer measures the silhouette of both models from each side of the desktop battle camera at 128 pixels per metre. It gives equal weight to idle and movement. A long spear or tail counts only where it fills pixels. The importer multiplies the DW rig’s current factor by the square root of the ratio of the two average areas to report a suggested factor. It leaves each DW unit at 1× in CCG.

The battle uses each model’s `scale` at every star level. The imported `sizeScales` remain in the rig data for reference. The [stat bars](../src/Arena.tsx) show the same gold stars as the shop cards.

To resize a unit, run `python -B Human/set_scale.py Monster/FireDragon/FireDragon-rigged.glb 1.624` from DW with Python and NumPy, substituting the rig and its absolute factor. This updates both files and adjusts ground speed or flight clearance. Run `npm run sync:dw` in CCG to repack the models and refresh the [camera bounds](../src/flight.json).

For Griffin Rider and the three dragons, the animated GLB contains the complete flight path. The importer measures each flyer’s reach and height during idle, movement and attacks. The [camera](../src/scene/view.ts) reserves space for both lead units to cast at once, including when three-star dragons advance later in the battle.

### Hades models for Robot and Undead units

![Six characters before and after the model update, shown at matching camera distances](models.jpg)

This earlier comparison uses the same camera, lighting and team skins in both rows. The top row shows the source Hades geometry. The bottom row shows the smoothed geometry with soft shading baked into the vertex colours.

The [importer](../scripts/sync-models.ts) starts from the Hades files each time. It keeps both team skins at 1024 × 1024 and reduces small compression marks in areas of similar colour. Eyes, expressions and markings come from those skins. The skeleton, character proportions, equipment and animations come from the original models.

The [Banshee](banshee.jpg) has a clear silhouette on both teams. Her floating mask shares a mesh with the character in Hades. The importer omits the triangles attached to the mask joint (`Bone009`) before smoothing and baking shadows. This preserves her head, flowing hair, skeleton and animation clips.

The [mesh processing step](../scripts/sculpt.ts) removes collapsed faces, merges redundant vertices and adds more segments along curves. It rounds solid rims slightly while preserving open edges on hair, cloth and blades. Triangles on opposite sides of a texture seam share the same curve and keep their own texture coordinates. New points inherit up to four joint weights. The [battle material](../src/scene/surface.ts) uses the painted colours to pick out brass trim. Shadows under overlapping parts dampen reflections so polished metal stays distinct from cloth and fur.

## Unit motion

Both squads face inward, turned about 22° toward the camera. The [battle view](../src/scene/view.ts) keeps that angle when a reserve takes the lead.

DW units use the baked `idle`, `attack`, `move` and `die` clips. The [actor](../src/scene/actor.ts) advances a ground unit's stride by distance travelled and aligns its hit or launch with the corresponding event in the battle. Toad's pull and Fire Dragon's double breath use their primary attack. The game supplies the targets and projectile paths. Griffin Rider and the three dragons have height baked into their poses, including their landings.

Several Hades idle poses use the first frame of a run. For the remaining Hades rigs, the [stance settings](../src/scene/idle.ts) select planted poses and the [idle tracks](../src/scene/idleTracks.ts) add gestures, scanning, hovering and [foot planting](../src/scene/footwork.ts). The [rig](../src/scene/rig.ts) samples both kinds of animation on the battle clock and staggers the timing of identical units. Turning off animations holds the ready pose.

The [stance study](stances.jpg), [lineup angles](facing.jpg) and [idle reel](idle.mp4) show earlier versions.

## Preview

The [earlier playthrough](playthrough.mp4) predates the model update. It follows the first two rounds against demo squads in Chrome at 1600 × 900. The player starts with an [empty squad](preview.jpg), recruits three units, then upgrades Valkyrie and recruits Ice Dragon and Knight in the second shop. Swapping Knight and Dragon Pup puts Knight in the middle. The browser frames and game soundtrack were assembled at 30 frames per second in Blender. For the current DW models, compare the [round 11 shop](formation.jpg) with the [battle lineup](battle.jpg).

The [card importer](../scripts/sync-units.ts) and [model importer](../scripts/sync-models.ts) bring in regular Hades units, skins, animations, audio, Mont and the arena floor. The earlier [Blender study](../scripts/forge.py) can still render the metal and slate pieces for comparison in `.work/classic/public/art`.
