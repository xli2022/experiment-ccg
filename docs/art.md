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

[Compare the cards at the same width](portraits.jpg) for Archer, Piercebot, Reaper, Alligator and Banshee. Most faces sit near the upper third of the picture. Robots with overhead weapons have a lower eye line to leave room for both the weapon and the lens. The same [framing](../src/Card.tsx) follows a unit from the shop into the squad, including during dragging and inspection. The rank stars sit along the top edge, with attack, health and name on the paper below. Shine and frost fade toward the center to keep faces clear.

[Compare three crops for Boomwalker and Plasmodrone](zoom.jpg). The center column shows the current shop and squad framing. Both lenses stay prominent while the running legs and curved tail make the two machines easy to tell apart. The [browser checks](../tests/visuals.browser.ts) keep the key features of all 12 Robots in view and check that they fill at least 60% of the picture along one axis.

Open a portrait in the guide to see the [complete picture](gallery.jpg) without the card crop, frame or badges. Use the arrows or swipe to browse. Escape closes the picture and returns focus to the card.

The Hades import preserves these files. When adding a unit, place its illustration in `public/units/<UnitId>.webp` and check it at both shop and gallery sizes. Start with the full painting centered. If needed, set the width and horizontal and vertical offsets in `framing` as percentages of the picture area. Check the face and signature equipment with three stars and the freeze badge visible.

### Robot portraits

[Compare the 12 Hades portraits with their Rumble Row cards](robots.jpg). Each [Robot painting](portrait-prompts.md#robot-portraits) follows the original pose, lens shape and weapon proportions. The battle models provided a reference for details outside the source portraits, including Slicebot’s legs and Arclight’s boots.

In the [shop](robot-shop.jpg), Boomwalker’s bright lens sits just below the brass tank, and Plasmodrone’s green crest stands out against the sunset. The barrel and muzzle flash identify Sentry even at phone size. Open the full paintings in the Unit Guide to see the tops of Boomwalker’s tanks and the lightning from Plasmodrone’s tail cannon.

## The forest arena

The [3D field](../src/scene/field.ts) uses the same valley as a distant backdrop. The [model importer](../scripts/sync-models.ts) reads the baked material for Hades’ Arena 6 and converts its ground texture to a [2048 × 2048 WebP](../public/art/arena6.webp). The field maps the clearing across a horizontal plane, rotating the path to align with the two squads and centering the stone inlay between the lead units. The floor receives real-time shadows.

The [verges](../src/scene/architecture.ts) are triangle meshes with vertex colors. A vertex shader bends the foliage in the wind. Each bank draws in a single call. The flags ripple above rocks and blue crystals, and [instanced leaves](../src/scene/atmosphere.ts) drift along the edges. These animations share the battle clock and respect pause and reduced motion.

The [renderer](../src/scene/finish.ts) adds depth-based contact shading and a soft glow when floating-point color buffers are available. The fallback uses the same units, backdrop, arena, lighting and camera.

## Character models

![Six characters before and after the model update, shown at matching camera distances](models.jpg)

The two rows use the same camera, lighting and team skins. The top row shows the source Hades geometry. The bottom row shows the smoothed geometry with soft shading baked into the vertex colours.

The [importer](../scripts/sync-models.ts) starts from the Hades files each time. It keeps both team skins at 1024 × 1024 and reduces small compression marks in areas of similar colour. Eyes, expressions and markings come from those skins. The skeleton, character proportions, equipment and animations come from the original models.

The [Banshee](banshee.jpg) has a clear silhouette on both teams. Her floating mask shares a mesh with the character in Hades. The importer omits the triangles attached to the mask joint (`Bone009`) before smoothing and baking shadows. This preserves her head, flowing hair, skeleton and animation clips.

The [mesh processing step](../scripts/sculpt.ts) removes collapsed faces, merges redundant vertices and adds more segments along curves. It rounds solid rims slightly while preserving open edges on hair, cloth and blades. Triangles on opposite sides of a texture seam share the same curve and keep their own texture coordinates. New points inherit up to four joint weights. The [battle material](../src/scene/surface.ts) uses the painted colours to pick out brass trim. Shadows under overlapping parts dampen reflections so polished metal stays distinct from cloth and fur.

## Unit motion

![Idle poses from all four factions before and after aligning their stances](facing.jpg)

Both squads face inward, turned about 22° toward the camera. The [battle view](../src/scene/view.ts) keeps that angle when a reserve takes the lead. Some Hades wind-ups start with the character turned sideways. The idle poses adjust the feet, shoulders and head separately so a unit can hold a bow or shield at an angle while looking toward the opposing squad. The comparison shows the same moment in each idle loop from the battle camera.

[See the earlier pose study for Footman, Archer, Fix-o-matic, Alligator and Reaper](stances.jpg).

The [idle reel](idle.mp4) shows all four factions, including both forms of Sentry. Several Hades idle poses use the first frame of a run. The [stance settings](../src/scene/idle.ts) select planted poses from the opening of the corresponding attack clips. The attack animations and their release timing stay intact.

The [idle tracks](../src/scene/idleTracks.ts) alternate larger gestures with quieter ones. Robots pause on a target as they scan. Beasts turn their heads before their tails follow. The Archer lifts her gaze above the bow, the Footman presents the painted side of the shield, and the Reaper raises the blade clear of the floor. Paired grips share a pivot, and separate props follow the hand rotations. On 19 rigs, [two-bone inverse kinematics](../src/scene/footwork.ts) bends each knee as the unit shifts its weight while keeping both feet planted. Rumble Row prepares these keyframes when it loads the unit.

Flying units keep the rhythm of their wing or rotor cycle. During hover, a five-frame filter smooths sharp turns in the joint rotations, including across the loop boundary. A slow bank or glance spans several cycles, and the two largest dragons use a shorter downstroke to clear the ground. The [rig](../src/scene/rig.ts) samples the tracks on the battle clock and blends into movement, attacks and death. Each combatant’s number sets its starting phase and pace. Turning off animations holds the ready pose.

## Preview

The [earlier playthrough](playthrough.mp4) predates the model update. It follows the first two rounds against demo squads in Chrome at 1600 × 900. The player starts with an [empty squad](preview.jpg), recruits three units, then upgrades Valkyrie and recruits Ice Dragon and Knight in the second shop. Swapping Knight and Dragon Pup puts Knight in the middle. Compare the [prepared squad](formation.jpg) with the [battle lineup](battle.jpg). The browser frames and game soundtrack were assembled at 30 frames per second in Blender.

The [card importer](../scripts/sync-units.ts) and [model importer](../scripts/sync-models.ts) bring in regular Hades units, skins, animations, audio, Mont and the arena floor. The earlier [Blender study](../scripts/forge.py) can still render the metal and slate pieces for comparison in `.work/classic/public/art`.
