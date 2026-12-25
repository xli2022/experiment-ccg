# Rumble Row

A TypeScript auto-battler with 48 regular units from the local Hades project. Build a squad of five from a shop of cards and items, then watch them fight in a 3D arena. Win ten trophies before losing five lives. Each battle automatically picks another player’s squad from the same round.

![Rumble Row shop with three cards and an item above an empty squad](docs/preview.jpg)

[Browse all 48 cards](docs/cards.jpg), [watch the earlier idle animations](docs/idle.mp4), [compare the lineup angles](docs/facing.jpg) or [watch an earlier two-round playthrough](docs/playthrough.mp4).

## Play

With Node.js 24.2 or newer, run these commands in the project directory.

```sh
npm ci
npm run build
npm start
```

Open [Rumble Row](http://127.0.0.1:4173/) in a browser with WebGL 2 and hardware acceleration. Players sharing the same running server can encounter each other’s squads, even if they play at different times. To try this on one computer, play a round in one browser profile, then open the same URL in a second profile.

For offline play, open [dist/RumbleRow.html](dist/RumbleRow.html) directly. This single file includes the game, fonts, art, 3D models, animations and sound. Offline battles use demo squads.

Every run starts with five empty slots and 10 gold. The first shop offers three cards and one item. **Battle** unlocks when you have at least one unit. While your squad is empty, rerolls leave enough gold for a recruit.

- Click a shop card to recruit it for 3 gold. On touchscreens, tap to inspect and confirm, or drag straight into an empty slot.
- Arrange your squad in the bottom row. Drag a card to move it. You can also select one unit and then another slot to move or swap. Select a unit to sell it for one gold per star.
- Buy a matching card to merge. Every copy adds 1 attack and 1 health. Two copies earn the second star and three more the third, and the dots under a card’s stars count the copies so far. The ability’s number doubles at two stars and triples at three. The Unit Guide lists each ability at every star level.
- Earning a star replaces the card you just bought with an offer from the next tier up, at the usual price.
- Items cost 3 gold as well. Supplies such as Rations raise a unit’s attack and health for good. Gear such as the Whetstone stays on its unit and works in every battle. A unit carries one piece of gear, and new gear replaces the old. Click an item and then a unit, or drag it onto one. A Banquet feeds the whole squad.
- Spend 1 gold to reroll. **Freeze** keeps the whole shop for the next round. While frozen, you can buy cards and items, and rerolls only fill empty slots. The shop thaws at the start of the next round or when you choose **Thaw**. Each round resets gold to 10.
- The shop opens in six tiers of eight cards, two from each faction. Tier I is on sale from the start and a stronger tier joins every two rounds, up to Tier VI in round 11, at the same price. Items arrive with their tier. The first shop of those rounds shows at least one of the new cards if a slot is available, and a small numeral marks Tiers II to VI. The shop itself grows to two items in round 3 and four cards in round 5. The shop heading tells you when the next tier opens.
- When space allows, a new round’s shop offers a copy of a card in your squad. No shop shows the same card twice.
- Ten cards work in the shop instead of the fight, and what they give is permanent. The Cleric trains the ally ahead before each battle, the Squirrel brings an extra gold each round and the Reaper grows whenever you sell another unit.
- Select **Battle**. Your rightmost occupied card leads. Only the two leads trade blows, so the cards behind help through their abilities. A card tagged **No ally ahead** or **No ally behind** has an ability that does nothing in its current slot. Combat damage resets after each battle. Attack and health stop at 50. Use pause, double speed or skip, then check the log on the results screen.
- During combat, point at a stat tag, or tap it, to read that unit’s ability and gear. This works for both squads and while paused.

The book opens the Unit Guide. Filter by Human, Robot, Monster or Undead to see each faction’s 12 units in the order the shop opens them, or choose Items for the nine items. Select a card to [open its full illustration](docs/gallery.jpg). Swipe or use the arrows to browse the selected faction. Close the artwork to return to the same place in the guide.

The question mark opens the rules. Settings include separate Music and Sound effects switches, animations and a new run. The browser saves your progress locally when storage is available. Reloading during battle restarts the same matchup.

### Touch controls

Hold your phone or tablet in landscape. On short screens, **Reroll** and **Freeze** sit on the left and **Battle** sits on the right.

![Rumble Row on a landscape phone in the second shop](docs/landscape.jpg)

- Tap a shop card to see its ability, then choose **Recruit** or **Merge**. To buy directly, drag the card to an empty squad slot.
- Tap an item to read it and choose **Choose**, then tap the unit to give it to. Dragging the item onto a unit works too.
- Tap a squad card, then tap another slot to move or swap. The [selected unit panel](docs/selection.jpg) also lets you sell the card. Dragging a squad card works too.
- During combat, tap **Pause**, the speed button or **Skip**. Use **View battle log** on the result screen to review the fight. **Next Round** stays in place while you read the log. At the end of a run, **New Run** takes its place.

## Automatic matching

When you choose **Battle**, the [game client](src/matchmaking.ts) submits your round number, ordered squad and a random browser ID to `POST /api/match` on the game server. The [server](server/matchmaking.ts) picks another player uniformly from the same round and adds or replaces your squad. Two identical lineups from different players can meet. The response contains only the round and the opposing units.

- **Player Squad** means another browser submitted the lineup earlier. Each [squad](src/squads.ts) contains the unit IDs, levels, merged copies, gear and permanent stats before the current round’s training. Both teams get their training once, then your browser simulates the fight.
- **Demo Squad** appears if the round has no other player or the server is unavailable. Sixteen built-in players, who between them field all 48 cards and every piece of gear, use the same shop as you. Each recruits three units in round one, then makes three purchases a round, or two in rounds 5, 9 and 13. They fill the squad first, then merge matching cards and buy items. When a tier opens, each replaces their weakest unit with the first new card on offer. They line up with first-strike cards in front and growing or supporting cards behind. The first player in a round contributes a squad even when they face a demo opponent.

The pool lives in memory in one server process and clears on restart. It keeps one squad per browser per round, up to 512 players in each of the 128 most recently used rounds. The server keeps no battle history. Your current opponent stays in your local run save until the next shop.

By default `npm start` listens on `127.0.0.1:4173`. Set `HOST` and `PORT` to choose a different listening address and port. Serve all players from the same process to share a pool. Hosting only the static files gives demo opponents. The demo checks squad shape, unit IDs, levels, stat bounds, gear and that each card and item could have been bought by that round, and relies on browser identity and client-reported progression.

## Battle view

The 12 Human and 12 Monster units use the DW animated models with their painted materials, equipment and effects. Robot and Undead units keep their Hades rigs and team textures. The [card art](docs/art.md#card-art) shows each character in its own scene.

All units can idle, move, attack and fall. Idle timing varies between copies. Pause and double speed apply to the entire battle. The [earlier model comparison](docs/models.jpg) and [idle reel](docs/idle.mp4) show the previous Hades lineup.

Compare the [bottom row during preparation](docs/formation.jpg) with the blue squad below. Sniper holds the middle slot, with Valkyrie behind Footman at the front.

![Blue and red squads facing each other on a mossy stone path between a castle and a waterfall](docs/battle.jpg)

Your blue squad enters from the left. Its units stay in the same left-to-right order as the cards below the shop. Empty slots close up. The rightmost unit faces the opponent first. The red squad mirrors yours. Both stand on one horizontal line, with a gap of more than two standard slots between the leads. The yellow tags mark the two leads. Each tag shows one to three gold stars above the attack and health numbers. The colored bar underneath tracks remaining health. The marks beside each team name count its surviving units, including summoned copies.

The orthographic camera looks down at 29° in landscape and 36° on narrower screens. It frames the largest formation in the fight and moves slightly closer for each clash. Survivors advance when a unit falls. Pulls and summoned copies change the order immediately. Stat labels line up under each unit, with attack and health stacked on small screens. Pause freezes the action, including projectiles. Turn off animations in Settings to hold each unit in its ready stance with the same battle results.

The [DW lineup](docs/lineup.png) shows the current Human and Monster battle sizes, including the larger Footman and shorter Fire and Ice Dragons. The [size calibration](docs/art.md#battle-sizes) measures how much of the screen the character covers during idle and movement. Each unit keeps its base size at every star level and in every slot. The camera and spacing account for tails, weapons and wings. Griffin Rider and the three DW dragons keep their original flight paths and ground-level pivots.

The battlefield uses the mossy stone floor from Hades’ Arena 6. The same castle and waterfall frame the shop and the fight. Units cast shadows on the path, pennants ripple in the wind and leaves drift past the edges of the lineup. Browsers supporting floating-point color buffers also get depth-based contact shading and a soft glow on bright objects. See [artwork and rendering](docs/art.md) for the scene and texture sources.

### Shop and battle audio

[Background music](src/music.ts) uses Hades’ Lobby during preparation and Arena 1 during combat. If the browser blocks autoplay, click, tap or press a key to start the music. Each track loops and resumes where it left off between rounds. Battle music follows pause and keeps its tempo at 2× speed. It fades out for the result jingle. Switching tabs suspends the music.

Each successful purchase plays the unit’s [ready sound](src/audio.ts), including when the card merges with a unit in your squad. The next purchase cuts off the previous voice. Muting sound or leaving the shop also stops it.

[Battle playback](src/scene/sounds.ts) uses Hades’ attack, impact and death recordings. A volley plays a single attack per weapon. Death sounds play when the unit falls, including defeats from blasts or opening shots. Pause, battle speed and the sound switch also control these clips.

Hades supplies dedicated ready, attack and death audio for 36 of the 48 units. The 12 Undead use similar Hades units’ recordings, such as Archer for Bone Archer. Sentry uses its own ready and death sounds and the deployed turret’s weapon. Boomwalker has no separate impact clip.

## Develop

Run `npm run dev` for the Vite development server. Use `npm run build` for type checking, the site in `dist/` and the single-file demo. Use `npm run preview` to preview the build. Both Vite commands start their own in-memory matchmaker.

- `npm test` covers gameplay, squad validation, matching over HTTP, camera framing, formation and animation.
- `npm run balance` prints a balance report from simulated fights and full bot runs. See [Balance](#balance).
- After building, `npm run test:matchmaking` runs the game server with three isolated Chrome profiles. It checks automatic matches, card order, page reloads, round isolation and fallback when the service is unreachable.
- `npm run test:audio` decodes all 143 unit clips in Chrome and checks purchases, merges, failed buys, attacks, impacts, deaths, pause, double speed and mute. It measures music playback in the hosted and offline builds and checks loop points, tab visibility and saved settings.
- `npm run test:visuals` exercises the standalone file in Chrome. It checks the framing of all 48 cards, the full illustration viewer, star counts on both teams, labels and formation at five viewport sizes, pausing, a complete battle, reduced motion and the graphics fallback.
- `npm run test:touch` uses Chrome’s touch emulation at ten portrait and landscape sizes. It checks button sizes, safe areas, taps, swipes, canceled drags, items, merges, battle controls and the results screen with the log open and closed.

## Balance

`npm run balance` runs the [balance report](scripts/balance.ts) on the shipped rules. It takes about five minutes. Add `-- --quick` for a rougher pass in about a minute, or name the part you want.

- `npm run balance -- demo` plays full runs against Demo Squads with a careful bot and a casual one.
- `npm run balance -- pool` matches the bots against each other’s squads, the way players meet. It then rates every card and item by what one more adds to squads the careful bot built, in the round its tier opens and four rounds later.
- Both show, round by round, wins and draws, the stars, stats and gear on each unit, how many purchases were merges or items, which tiers the bot bought and what its squad was made of.
- `npm run balance -- pool --try "Sniper 8/8 7, Toad 4/5"` tests other numbers without editing the cards. Each entry is a unit ID, attack/health and optionally the ability amount.

A bot buys whatever wins more fights against a sample of that round’s squads, and the careful one also rearranges its line. Neither plans ahead. The ten cards that work in the shop pay off in later rounds, so their ratings are a lower bound.

The current numbers aim for these bands.

| Measure | Target | Now |
| --- | --- | --- |
| Squads a new Tier II to VI battle card improves in the round its tier opens | at least half | 54% to 94% |
| Squads the same Tier II to V card improves four rounds later | at most about half | 0% to 54% |
| The new tier’s share of the careful bot’s card purchases in the round it opens | 40% to 55% | 44% to 54% |
| Items’ share of the careful bot’s purchases in rounds 2 to 12 | 25% to 65% | 25% to 64% |
| Draws between bots in round one | under 35% | 34% |
| Draws between bots from round five | under 12% | 3% to 10% |
| Careful bot reaching ten trophies against Demo Squads | 70% to 80% | 73% |
| Casual bot reaching ten trophies against Demo Squads | 20% to 30% | 22% |

A run lasts about 11 rounds between bots and 12 to 13 against Demo Squads. Among equals only one run in six reaches ten trophies, because that takes ten wins before five losses.

Each tier has about one more point of attack and health than the last, often with a larger ability number, so a new one-star card is worth taking instead of another copy of a card you already own. Four rounds later it no longer is, and the next tiers and merges take over. By round 12 the careful bot’s squad is about 30% Tier I and 20% Tier VI, with the rest spread across the tiers between, and a unit averages one and a half stars.

A third of round-one fights between bots end in a draw, because three Tier I cards a side are close in strength. That falls to one in five in round two.

Demo difficulty is set by `purchases` in [squads.ts](src/squads.ts), the number of purchases a demo player makes each round.

## Updating the portraits and models

The [DW importer](scripts/sync-dw.ts) copies all 48 WebP portraits and packs the 24 Human and Monster models. From this directory, run `npm run sync:dw` for a checkout at `../../dw` or `npm run sync:dw -- path/to/dw`. It reads `<Faction>/<Unit>/<Unit>.webp` and `<Faction>/<Unit>/<Unit>-animated.glb`. It preserves the four clips, reads strike cues and strides, and measures the camera bounds for flying units. DW rigs already carry their battle sizes and flight paths. The importer sets their game scale to 1 and their lift to 0. Run `npm test`, `npm run build` and `npm run test:visuals` after an update.

## Hades integration

The checked-in [roster](src/roster.json) and assets are sufficient to build the game. To refresh the assets from Hades, run `npm run sync:units`, or `npm run sync:units -- path/to/hades` if the source is outside `../../hades`.

The [card importer](scripts/sync-units.ts) joins the card collection and unit specs by ID, reads the English names and omits Hero rarity. It matches each card’s faction to the Hades combat tags and copies the Mont font and sound effects. It leaves the illustrations in [public/units](public/units) intact. It reads each unit’s sound settings, Hades’ battle effect table and the sound manifest to write [the unit sound index](src/unit-sounds.json) with the original volumes and durations. Wolf and Slime use their DW names for card IDs, models, portraits and sound files. The [unit ID mapping](src/unit-ids.ts) connects them to the correct Hades assets and lets older runs resume with the same offers, squad and opponent.

The same command copies the two original music MP3s into [public/music](public/music) and records the source volumes and loop times in [music.json](src/music.json). The music player accounts for browsers that trim MP3 encoder delay during decoding.

The [Hades importer](scripts/sync-models.ts) refreshes combat sizes and hit reactions in [rigs.json](src/rigs.json) while preserving the DW models and their cues. For Robot and Undead units it [refines the meshes](scripts/sculpt.ts), converts both team textures to WebP and records the prefab transforms and clips. It also imports Sentry’s deployed turret and the floor texture from Arena 6. Each combatant has an independent skeleton and animation mixer.

Use `npm run sync:sizes` (or `npm run sync:sizes -- path/to/hades`) to refresh the Hades scale data and [compare DW silhouettes](docs/art.md#battle-sizes). The command prints the current and suggested DW factors for review. Make permanent size adjustments in DW and rerun `npm run sync:dw`.

The demo uses its own [stats and abilities](src/units.ts), [shop rules](src/game.ts) and [combat simulation](src/battle.ts). Older saved battles without an opponent snapshot keep their original seeded rival. The [renderer](src/scene/playback.ts) replays the simulation. The web build fetches models for the current matchup when battle begins.

[Artwork and rendering](docs/art.md)
