# Rumble Row

A TypeScript auto-battler with 48 regular units from the local Hades project. Build a squad of five with cards, then watch them fight in a 3D arena. Win five trophies before losing three lives. Each battle automatically picks another player’s squad from the same round.

![Rumble Row shop with five offers above an empty squad](docs/preview.jpg)

[Browse all 48 cards](docs/cards.jpg), [watch the idle animations](docs/idle.mp4), [compare the lineup angles](docs/facing.jpg) or [watch an earlier two-round playthrough](docs/playthrough.mp4).

## Play

With Node.js 24.2 or newer, run these commands in the project directory.

```sh
npm ci
npm run build
npm start
```

Open [Rumble Row](http://127.0.0.1:4173/) in a browser with WebGL 2 and hardware acceleration. Players sharing the same running server can encounter each other’s squads, even if they play at different times. To try this on one computer, play a round in one browser profile, then open the same URL in a second profile.

For offline play, open [dist/RumbleRow.html](dist/RumbleRow.html) directly. This single file includes the game, fonts, art, 3D models, animations and sound. Offline battles use demo squads.

Every run starts with five empty slots and 10 gold. You can recruit up to three units in the first shop. **Battle** unlocks when you have at least one unit. While your squad is empty, rerolls leave enough gold for a recruit.

- Click a shop card to recruit it for 3 gold. On touchscreens, tap to inspect and confirm, or drag straight into an empty slot.
- Arrange your squad in the bottom row. Drag a card to move it. You can also select one unit and then another slot to move or swap. Select a unit to sell it for one gold per star.
- Buy a matching card to merge. The first two merges each add one star, 2 attack and 2 health. Further copies grant 1 attack and 1 health.
- Spend 1 gold to reroll. Freeze a single offer or the entire shop. Frozen offers survive rerolls and thaw next round. Each round resets gold to 10.
- Select **Battle**. Your rightmost occupied card leads. Combat damage resets after each battle. Use pause, double speed or skip, then check the log on the results screen.

The book opens the Unit Guide. Filter by Human, Robot, Monster or Undead to see each faction’s 12 units. Select a card to [open its full illustration](docs/gallery.jpg). Swipe or use the arrows to browse the selected faction. Close the artwork to return to the same place in the guide.

The question mark opens the rules. Settings include separate Music and Sound effects switches, animations and a new run. The browser saves your progress locally when storage is available. Reloading during battle restarts the same matchup.

### Touch controls

Hold your phone or tablet in landscape. On short screens, **Reroll** and **Freeze** sit on the left and **Battle** sits on the right.

![Rumble Row on a landscape phone in the second shop](docs/landscape.jpg)

- Tap a shop card to see its ability, then choose **Recruit**, **Merge** or **Freeze**. To buy directly, drag the card to an empty squad slot.
- Tap a squad card, then tap another slot to move or swap. The [selected unit panel](docs/selection.jpg) also lets you sell the card. Dragging a squad card works too.
- During combat, tap **Pause**, the speed button or **Skip**. Use **View battle log** on the result screen to review the fight.

## Automatic matching

When you choose **Battle**, the [game client](src/matchmaking.ts) submits your round number, ordered squad and a random browser ID to `POST /api/match` on the game server. The [server](server/matchmaking.ts) picks another player uniformly from the same round and adds or replaces your squad. Two identical lineups from different players can meet. The response contains only the round and the opposing units.

- **Player Squad** means another browser submitted the lineup earlier. Each [squad](src/squads.ts) contains the unit IDs, levels and permanent stats before the current round’s training. Both teams get their training once, then your browser simulates the fight.
- **Demo Squad** appears if the round has no other player or the server is unavailable. Eight built-in squads each recruit three units in round one, then buy two more and an upgrade in round two. The first player in a round contributes a squad even when they face a demo opponent.

The pool lives in memory in one server process and clears on restart. It keeps one squad per browser per round, up to 512 players in each of the 128 most recently used rounds. The server keeps no battle history. Your current opponent stays in your local run save until the next shop.

By default `npm start` listens on `127.0.0.1:4173`. Set `HOST` and `PORT` to choose a different listening address and port. Serve all players from the same process to share a pool. Hosting only the static files gives demo opponents. The demo checks squad shape, unit IDs and stat bounds, and relies on browser identity and client-reported progression.

## Battle view

The [character comparison](docs/models.jpg) shows the original Hades models and the smoothed battle meshes from the same camera. Both use the original faces, equipment and proportions. The [card art](docs/art.md#card-art) depicts these characters in individual scenes.

[Watch the idle animations](docs/idle.mp4) for all 48 units and the deployed Sentry. The Archer shifts her weight and lifts a nocked arrow. The Sniper steadies her rifle, turrets scan the line and dragons turn their heads over several wingbeats. Identical units have different timing. Pause and double speed apply to these movements as well as attacks.

Compare the [bottom row during preparation](docs/formation.jpg) with the blue squad below. The Knight holds the middle slot, with Fire Mage behind Valkyrie at the front.

![Blue and red squads facing each other on a mossy stone path between a castle and a waterfall](docs/battle.jpg)

Your blue squad enters from the left. Its units stay in the same left-to-right order as the cards below the shop. Empty slots close up. The rightmost unit faces the opponent first. The red squad mirrors yours. Both stand on one horizontal line, with a gap of more than two standard slots between the leads. The yellow tags mark the two leads. Each tag shows attack, health and a health bar. The colored marks beside each team name count its surviving units, including summoned copies.

The orthographic camera looks down at 29° in landscape and 36° on narrower screens. It frames the largest formation in the fight and moves slightly closer for each clash. Survivors advance when a unit falls. Pulls and summoned copies change the order immediately. Stat labels line up under each unit, with attack and health stacked on small screens. Pause freezes the action, including projectiles. Turn off animations in Settings to hold each unit in its ready stance with the same battle results.

Units keep the scale and vertical offset of their Hades prefabs. One, two and three stars use the first three Hades size tiers (1×, 1.1× and 1.2×). Reaching the front leaves that scale unchanged. The camera and the spacing between neighbors accommodate large bodies, tails and wings. Flying units use the original flight altitude, and damage briefly applies each unit’s own hit animation scale.

The battlefield uses the mossy stone floor from Hades’ Arena 6. The same castle and waterfall frame the shop and the fight. Units cast shadows on the path, pennants ripple in the wind and leaves drift past the edges of the lineup. Browsers supporting floating-point color buffers also get depth-based contact shading and a soft glow on bright objects. See [artwork and rendering](docs/art.md) for the scene and texture sources.

### Shop and battle audio

[Background music](src/music.ts) uses Hades’ Lobby during preparation and Arena 1 during combat. If the browser blocks autoplay, click, tap or press a key to start the music. Each track loops and resumes where it left off between rounds. Battle music follows pause and keeps its tempo at 2× speed. It fades out for the result jingle. Switching tabs suspends the music.

Each successful purchase plays the unit’s [ready sound](src/audio.ts), including when the card merges with a unit in your squad. The next purchase cuts off the previous voice. Muting sound or leaving the shop also stops it.

[Battle playback](src/scene/sounds.ts) uses Hades’ attack, impact and death recordings. A volley plays a single attack per weapon. Death sounds play when the unit falls, including defeats from blasts or opening shots. Pause, battle speed and the sound switch also control these clips.

Hades supplies dedicated ready, attack and death audio for 36 of the 48 units. The 12 Undead use similar Hades units’ recordings, such as Archer for Bone Archer. Sentry uses its own ready and death sounds and the deployed turret’s weapon. Boomwalker has no separate impact clip.

## Develop

Run `npm run dev` for the Vite development server. Use `npm run build` for type checking, the site in `dist/` and the single-file demo. Use `npm run preview` to preview the build. Both Vite commands start their own in-memory matchmaker.

- `npm test` covers gameplay, squad validation, matching over HTTP, camera framing, formation and animation.
- After building, `npm run test:matchmaking` runs the game server with three isolated Chrome profiles. It checks automatic matches, card order, page reloads, round isolation and fallback when the service is unreachable.
- `npm run test:audio` decodes all 143 unit clips in Chrome and checks purchases, merges, failed buys, attacks, impacts, deaths, pause, double speed and mute. It measures music playback in the hosted and offline builds and checks loop points, tab visibility and saved settings.
- `npm run test:visuals` exercises the standalone file in Chrome. It checks the framing of all 48 cards, the full illustration viewer, labels and formation at five viewport sizes, pausing, a complete battle, reduced motion and the graphics fallback.
- `npm run test:touch` uses Chrome’s touch emulation at seven landscape sizes. It checks button sizes, safe areas, taps, swipes, canceled drags, upgrades and battle controls.

## Hades integration

The checked-in [roster](src/roster.json) and assets are sufficient to build the game. To refresh the assets from Hades, run `npm run sync:units`, or `npm run sync:units -- path/to/hades` if the source is outside `../../hades`.

The [card importer](scripts/sync-units.ts) joins the card collection and unit specs by ID, reads the English names and omits Hero rarity. It matches each card’s faction to the Hades combat tags and copies the Mont font and sound effects. It leaves the illustrations in [public/units](public/units) intact. It reads each unit’s sound settings, Hades’ battle effect table and the sound manifest to write [the unit sound index](src/unit-sounds.json) with the original filenames, volumes and durations.

The same command copies the two original music MP3s into [public/music](public/music) and records the source volumes and loop times in [music.json](src/music.json). The music player accounts for browsers that trim MP3 encoder delay during decoding.

The [model importer](scripts/sync-models.ts) reads the Hades native battle assets. It [refines the meshes and bakes soft shading](scripts/sculpt.ts) before compressing the GLBs with gzip. It converts both teams’ KTX2 textures to 1024 × 1024 WebP files and records the prefabs’ scale, size tiers, flight altitude, hit scaling, facing, clip names and strike timing in [rigs.json](src/rigs.json). It also imports the Footman’s shield, Sentry’s deployed turret and the floor texture from Arena 6. Three.js gives each combatant its own skeleton and animation mixer. The vegetation, lighting and hit effects are built for Rumble Row.

The demo uses its own [stats and abilities](src/units.ts), [shop rules](src/game.ts) and [combat simulation](src/battle.ts). Older saved battles without an opponent snapshot keep their original seeded rival. The [renderer](src/scene/playback.ts) replays the simulation. The web build fetches models for the current matchup when battle begins.

[Artwork and rendering](docs/art.md)
