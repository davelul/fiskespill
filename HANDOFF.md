# Saltwhistle: hand-off for the next session

Read this first, then `README.md` (features and code map) and `docs/gameplay-plan.md` (the approved plan, in
Norwegian). This file says what the game is, what is done, what comes next, and how the owner likes to work.
Last updated 10 December 2026 (milestone 4, part 1).

## 1. What this is

Saltwhistle is an original deep-sea fishing game for the browser, made by the repository owner (with one
friend as fellow player). It is a no-build static site: ES modules, an import map, three.js in `vendor/`.
It is live at https://davelul.github.io/fiskespill/.

You start in a hungry harbour town without a boat, fish from the pier, get a leaky dinghy, and rebuild the
town quest by quest. Each chapter sends you one zone further out to sea, gives the shipyard a new ship to
build, and makes the town visibly bigger. Under it all, something huge woke in the deep and drove the fish
away. The story ends with a choice: kill it or let it sleep.

## 2. Rules from the owner (binding)

- **Language.** The owner writes Norwegian: answer in Norwegian. **All in-game text is English.**
  Character names are exclusively English.
- **Look.** Real 3D (three.js), 45° isometric orthographic camera, everything modelled in code. The one
  exception is the start-menu painting `assets/ui/title.jpg`, which is the owner's own picture. PC first
  (keyboard and mouse), mobile later.
- **Tone.** Cosy near the harbour, darker and more dangerous further out. Wrecks are mild: towed home, lose
  half the catch on board, pay repairs; progress is never lost.
- **Keep it original.** Never recreate an existing game's name, characters, art, music or levels.
- **The water look** was redone on 9 December 2026 at the owner's request (`uStyle` 5 in
  `src/render/water.js`, "mellomting": crisp bands on brighter fields, slow glints and whitecaps that never
  flicker; tune 0.5,0.5,0,0). Look 2 (smooth, fast glitter) went live first and was rejected as flickery and too far from the game's style.
  Since 10 December the default is `uStyle` 6 ("painterly HD", the owner's own commit 24c400f), and on
  11 December he asked for a visual lift of it (the "havløft", see the end of this file), and on 12 December
  for a second, bigger pass ("the sea's second pass", there too). Ask before changing
  the look. The drifting weed and sticks were removed on 11 December 2026 (the
  owner found the sea cluttered); the wake, foam and passing waves show speed now.
- **The sea must never race, snow or "load in" (owner's rule, 9 Dec 2026).** He has caught this three times:
  snow on lamp reflections while zooming, waves racing for 15 s after Continue, whitecaps racing when the
  wind turns. Every change to the sea (shader or `Sea` in `src/render/water.js`, wake map, foam) must keep to:
  1. **No random cells on the pixel grid.** `uPix` changes on every frame of a zoom. Hashed cells (glitter,
     reflection bars, sparkles) use fixed sizes in metres; `cellSteps()` blends two steps of two.
  2. **Nothing that moves with the wind is built on world coordinates times the wind direction.** Turning the
     wind would swing it about the world origin, hundreds of metres away, so it races. Use `pw` (the wind
     frame, `uWF`, kept still under the view while the wind turns) or `uDrift` (distance the wind has
     carried things). Never `wind * uTime`.
  3. **Never fade or ramp everything at once**, and never normalise the look by something that fades
     (waves turn one at a time; `uSteep`/`uPinch` are measured on the unfaded sea).
  4. **No jumps:** no per-tick re-rolls of randomness (`floor(uTime * n)`), changes ease in.
  5. **Test** each change against three cases with a Playwright run and before/after clips: zooming in and
     out, a wind turn (`weather.windTarget = weather.windDir + 1.3`), and Continue from a save at sea.
     Known leftover: `uTime` wraps every hour (`% 3600`), which can make time-driven patterns jump once.
- **People stay blocky** (owner's call, 9 Dec 2026, after trying rounded and smooth-mesh versions): the
  boxes in `src/models/character.js`, with knees and elbows, feet planted by the walk. Improve motion and
  clipping, not the shape. `tools/poses.html` shows every pose side by side.
- **Saves may be wiped** whenever a change needs it (only the owner and a friend play).
- **Sound** is recorded audio made with the owner's Higgsfield subscription (`assets/sfx`, `assets/amb`,
  `assets/music`; the synthesised set stays as "Synth" and fallback). **Never generate anything with
  Higgsfield without first giving the price in credits (from `estimate_audio_cost`) and getting a yes.**
  Voice-over for the dialogue is planned near the end, once the text is final.
- **Testing.** Test what a change touches. Use `node tools/walkcheck.js` for town layout and walking, and
  short Playwright checks for one quest or one feature. Do **not** rerun the whole of Act 1 after every
  change: the owner asked for this. Keep full playthroughs for milestone deliveries.
- **Show, don't tell.** You cannot watch motion or hear audio, so the owner's eye and ear are the real test.
  Send stills and short clips (`SendUserFile`) of visual changes. When the owner reports a bug, reproduce it
  first and say honestly if it was your mistake.
- **Git.** No pull requests unless asked. Commit messages end with the attribution lines the session gives
  you.

## 2b. The plan from 11 December 2026

The owner and Claude agreed a big plan for a bigger world (20 times the area, seas by distance and direction,
one mechanic per boat, navigation from lighthouse to sonar, real fish models, an in-world fishing game, waves
with real physics, unloading at the quay). It lives in the Claude Doc "Saltwhistle: plan for større verden"
(https://claude.ai/artifact/E8UyUZcmLSRXZNi7FLpAX4); read it before building. Co-op is shelved for now: the
game is mainly single-player, and new work is not tested in co-op.

Phase A (navigation, 11 Dec 2026): no minimap at sea and no M chart until Amos's harbour chart (quest 12,
`hasChart()` in `state.js`); Mayor Brine's pocket compass (quest 7, `hasCompass()`) draws a compass rose with a
gold HOME needle in the minimap frame; sonar without a chart draws a sonar screen. There is NO screen-edge glow toward
the Saltwhistle Light (removed 12 Dec on Petter's order); you find town by the light itself and the compass. Quest places are never drawn on
the minimap or chart (only rescue calls); the tracker says where they are (`quests._where`, "About 300 m north
of Saltwhistle") and the gold marker shows in the world. Sonar tiers: any sonar shows schools and monsters, 180 m
(Sonar Dome) epic/legendary fish and coloured shadows, 260 m mythic sightings.

Phase B (mythic models) and C (the rod fight in the world: moods, gaff ring, catch held overhead) are live.

Phase D (the new world, 11 Dec 2026, Petter's approved map): the sea is 20 km out (`WORLD_EDGE`). Zones 1-5
are rings (0, 1, 2.5, 4.5, 7 km); past `OUTER_R` (10 km) the world splits by compass quarter: 7 Frostfang
north, 6 Storm Reach east, 9 the Maw south, 8 the Trench west (`zoneInfo` in `zones.js`). **North is straight
up the screen**, world direction (-x, -z); use `bearing`, `atBearing` and `compassName` in `util.js`. Every
fixed place in `landmarks.js` is set by bearing and distance and sits in the same zone as before. Boats are 50 %
faster on open water (`pace` in `ship.js`). The M chart covers 20.8 km in 200 m squares. Every sea keeps at
least one legendary and one mythic fish (Petter, 11 Dec 2026; `mythicStatus` can handle several per zone). Saves are
v3 (older ones are not carried over).

## 3. Deploying

- The live site is built by `.github/workflows/pages.yml`. **Only the repository's default branch can
  deploy**. Since 10 December 2026 that is `main` (the owner switched it); the notes below about
  `claude/sharp-gauss-dx6ws3` are history. Check with
  `gh api repos/davelul/fiskespill --jq .default_branch`.
- So far every change was pushed to `claude/sharp-gauss-dx6ws3` (which deploys) and also to `main`
  (`git push origin HEAD:refs/heads/main`). Runs on `main` always fail with an environment-protection
  error; that is expected. If the new session is told to develop on another branch, the change only goes
  live once it reaches the default branch. Tell the owner rather than guessing. The owner can make `main` the
  default branch in the repository settings.
- The live host cannot be fetched from the cloud container (the proxy answers 403). The evidence that a
  deploy worked is the Actions run: `gh api "repos/davelul/fiskespill/actions/runs?branch=<branch>&per_page=1"`.

## 4. Where things stand

**Milestone 1, "Arrival" (quests 1–7), is done and live**, with these fixes from the owner's play-testing:

- Start menu on the owner's painting (Continue, New Game, Settings, Controls).
- Walking ashore over the whole island, talking with portraits, quest tracker, minimap markers.
- Quests 1–7: Welcome to Saltwhistle, Supper First, The Soup Kitchen, A Leaky Inheritance, First Light on
  the Water, Stock the Stalls, Lamps Before Dark. Town stage 0 → 1 at the end.
- Quest items have big gold markers that show through walls, gold minimap dots, and "Still missing: …"
  hints for the last one or two.
- The way to Meg and the shipyard door is open (the timber stack used to block it).
- The gangway and the floating landing stage at the berth can be walked. You board from the float and step
  off onto it.
- **Docking:** press E within about 32 m of the berth and the boat brings herself in alongside, bow out, round
  the pier if needed (`src/game/autodock.js`, `ship.startAuto` in `src/world/ship.js`).
- **Harbour fish vs sea fish:** inside 100 m of home (`HARBOUR_R` in `src/data/zones.js`) only the small
  `HARBOUR_FISH` bite (`src/data/fish.js`). They bite more slowly and fetch half price. Everything else in
  zone 1 is out past the pier head. Nell (quest 5) and Amos (quest 7) want fish from open water
  (`sea: true` on a deliver step).
- Lamps Before Dark: light the 10 quay lamps round the basin (`quest: true` in `harbor.lamps`; the owner found all 30 too many). The lamp panes glow warm from dusk.
- Every shop has a painted name board on its front (`shopSign` in `src/models/harbor.js`) and a coloured badge with its icon on the minimap (`SHOP_BADGES` in `src/ui/hud.js`), grey while closed.
- The catch is visible on board: buckets (two in the dinghy), baskets, crates, and the open hatch on the
  bigger ships (`src/models/catchpile.js`).

The owner has not yet confirmed the last round of fixes in play (docking, harbour fish, quay lamps, lamp
glow, buckets). Ask how they feel before building on them.

**Known limitations (told to the owner):**

- Quest progress lives in each player's own save; the host-driven story comes with milestone 3.
- Friends on foot are not shown to each other ashore, only the ships.
- The basket carries as much as the hold.
- Town stages change lamps, people and door boards, not the houses yet.
- The catch heap is small at default zoom on big ships, and the ice chest and freezers stay closed.
- The menu painting is a little soft on large screens and cropped top and bottom on ultrawide.
- The gangway is narrow. Walking back up, you have to aim for its foot; holding one diagonal from the
  middle of the float stops at the edge.
- An old save that is in the middle of quest 7 may show the wrong lamps as lit (lamps are now numbered over
  all 30). Starting a new game fixes it.

**Milestone 2, "A Boat Worth the Name" (quests 8–14), is built** (December 2026) and waits for the owner's
play-test:

- **Salvage** was removed on 11 December 2026 (too much in the sea). Quests 8 and 9 load logs on North Bar
  and Gannet Bar (`spot` steps); quest 11 finds Pip's bottles in every fifth fish (`catch` with `every`).
- **Fixed places at sea** (`src/world/landmarks.js`): Bottle Isle (Pip's chest), North Bar and Gannet Bar
  (seals), the Teeth (Amos's four buoys, which stay and light up at night). The world folds them into its
  prop lists (`world.fixed`) and keeps random props away from them.
- **The hull on the slip** is its own mesh (`harbor.setHull(p)`, `G.s.hull`): bare ribs, planked after
  quest 8, gone after the launch in quest 9 (then the next hull's ribs).
- **Animal journal** (`src/game/observe.js`, `src/data/animals.js`): sail close to an animal and it is noted;
  dolphins and the big shadow must be followed for 3 s. Sketching was removed on 11 December 2026 (the owner
  found it dull). Animals and relics are two more tabs in the journal (J).
- **Relics** (`src/data/relics.js`): one slot for now; the Lucky Bobber gives 8% faster bites.
- **Gates while the story runs**: ships above the skiff (shipyard), crew hiring (after quest 10), ship
  lights (after quest 12). Once the written story ends, everything opens as before.
- **Town stage 2**: pennants down the long pier, workers at the slip, more people on the quay.
- New step types in `story.js`: `salvage`, `pay`, `spot`, `buoys`, `observe`, and `deliver` with `kinds`.
- Not done from the plan: the "new jetty" at stage 2 (it would change the pier foam the water threads were
  working on). Houses still do not change with the stage.
- Tests: `tools/m2kit.js` opens a new game with helpers `T.after(qid)` (skip to a quest), `T.meet(id)`,
  `T.sea(x, z)`, `T.haulAll(kind, n)` and `T.home()`.

**Milestone 3, "Across the Reef" (quests 15–22), is built** (December 2026) and waits for the owner's
play-test:

- **Cargo** (`CARGO`, `G.s.cargo`, `addCargo`, `holdUsed` in `state.js`): timber and stone take one hold unit
  each, like fish. Shown in the hold list (TAB). Cargo survives a wreck.
- **Coral Quay** (`src/world/ports.js`, `PLACES.coralQuay` at 520, 390): an island with a quay, three houses,
  Marlow's stall, lemon trees, the old fort and flamingos. Found in quest 15 (`flags.coralQuay`), then slow
  alongside the jetty and E ties you up; the counter is the harbour panel tab `coral` (people on the quay,
  Marlow buys up to 12 fish a day at Nell's prices, sells 24 timber and 24 stone a day, buys back at half).
  Closing the counter casts off (`panels.onHarborClose`). Lemon badge on the minimap.
- **People away from town:** `NPCS` entries with `port` (Marlow, Dory) have no `at`; Dr. Wren has `port` and
  `moves: 'q19'` and stands on the long pier after that. `npcAt(id, s)` says where someone is.
- **Towing** (quest 20): Dory's boat aground on Pike Reef (372, 566); E passes a line, she follows on a rope,
  the ship goes at 60%; reaching Coral Quay ends it. A wreck or going home drops the tow.
- **Gates:** the Saltwind Cutter after quest 17; nets at the Tackle Shop after quest 18 (Otis lends a hand
  trawl for it, the next net is half price: `flags.netHalf`); a second relic slot after quest 21 (Pearl Lure,
  +0.06 luck). A quest-wanted fish (`catch` step with `fish`) bites 6× as often when it can.
- **Town stage 3** (`warehouseRow` in `harbor.js`): a loading quay east of the shipyard with Saltwhistle
  Stores and a crane, dock hands and a walker. It is a child of `town`, hidden below stage 3; the walk grid is
  cut from visible meshes only and again when `harbor.townRev()` changes; `groundY` knows the new quay.
- **One boat, two crews** (`net/coop.js`): lie still next to a friend who is lying still, E climbs aboard.
  Your ship takes their hull's shape (`ship.ride`) and follows their boat; you fish with your own gear into
  your own hold; E takes you back to your own boat alongside. Their ghost hull is hidden and you stand on
  their deck in their view. Auto back to your own boat if they go ashore, sink or leave.
- New step types: `survey`, `cargo` (can be handed over a bit at a time), `netkg`, `tow`, `observe` with
  `animals`, `catch` with `fish`; `spot` may name the `npc` you meet there.
- Not done: random rescue calls after quest 20 (Dory's radio is the hook), and the story run by the host in
  co-op (each player still follows their own save's story).
- Tests: `tools/m2kit.js` still works for these quests; the chapter 3 flow test lives in the thread
  (`/tmp/m3/flow.js`, not kept). Two-player tests use `?net=local` and two pages in one browser context.

**Milestone 4, part 1: chapter 4, "Deep Green" (quests 23–29), is built** (10 December 2026) on top of the
owner's own performance and graphics work from 10 December (made with Gemini, pushed straight to `main`):

- **Ironholm** (`src/world/ironholm.js`, `PLACES.ironholm` at -770, 850, on the edge of the open blue): a black
  rock with Hattie Flint's smelter (smoking chimney, furnace glow), her cottage, a quay and jetty laid out like
  Coral Quay's. Step ashore from the jetty; her counter is harbour panel tab `iron`: she buys 10 fish a day,
  sells iron and lamp oil (20 loads a day each), and after quest 27 (`flags.ironRoute`) buys timber and stone
  dearer than Marlow sells them, with a price board. Ports at sea are found through `game.portBy[place]`
  (`coralQuay`, `ironholm`); each has `people`, `present()`, `open`, `stall` and `openTrade()`. `PORTS` in
  `story.js` says which flag and quest find each port; `npcAt` uses it.
- **Cargo:** `iron`, `oil` (sold on Ironholm) and `saltfish` (Molly's barrels, not for sale). `CARGO[id].port`
  says who sells it.
- **Quests 23–29:** torn nets (survey marks with floating nets; the last one `spawn`s a Salmon Shark),
  Teeth (Otis lends the crossbow harpoon with `start: { harpoon: 2 }`; the hunted fish spawns sooner when a
  quest wants it), The Otter's Larder (otter, whale, three fixed kelp forests; `flags.kelpMap` inks them on the
  chart), Iron Ribs (chart the edge, find Ironholm, 15 iron; then the Marigold Trawler can be bought), Salt Run,
  The One That Sings (new legendary `singing_ling`, zone 4, at dusk; relic Tobias's Whistle, +5% speed), and
  Harbour Lights (stone, iron and oil to Amos, then light the Outer Light on Marrow Rock, -430, 735; it glows
  at night once `flags.outerLight`). The owner's lighthouse beam was not touched.
- **Gates:** harpoons at the Tackle Shop after quest 24; the trawler after quest 26. Relics in the sea chest
  can be swapped in from the journal (click one).
- **World map** (`src/ui/worldmap.js`, key M): the sea turned like the screen, under fog that lifts 160 m
  round wherever you sail (`G.s.chart`, a bit per 100 m square, base64). Zones, ports, fixed places, kelp
  forests and quest marks.
- **Calls for a tow** (`src/world/rescue.js`): after quest 20, at most once a day at sea, Dory radios about a
  boat with a dead engine 170–260 m away. E passes a line; towing her into the nearest known harbour pays
  60 + 5 × the zone's value. An unanswered call ends after a day. Not in co-op.
- **Quests 30–36 (chapter 5, "Blue Water"):** The Long Line (Hattie builds a steam winch for 2,000 with
  `pay` + `give`, carried home as cargo `winch`; sets `flags.winch`, opens the Ironbelly Longliner), The Trophy
  Wall (side: 5 different Rare-or-better fish to Molly, `deliver` with `minRarity` + `trophy`; they go in
  `G.s.trophies` and show in the tavern; one more relic slot), Mayday in the Reach (step type `lifeboats`: two
  orange lifeboats in Storm Reach, `PLACES.lifeA/lifeB`, towed in by `rescue.js` like a radio call; reward crew
  `navigator` Ruth Gale for free), Thunderfish (side: Boltnose Sailfish; relic Stormglass, -10% wave damage),
  The Big Shadow (`observe` with `animal` + `n`: two separate passes of the shadow in zone 5+; it comes every
  ~15 s while the quest wants it), Wreck of the Marigold (step type `wrecks`: stop over three fixed wrecks,
  `PLACES.wreckA/B/C`, and press E; a card each), A Proper Port (30 stone, 20 iron, 30 timber, 5,000 coins;
  town stage 4 and the Tempest Seiner).
- **Town stage 4** is the dry dock: a steel gantry over the top of the slip with a hoist, keel blocks, plate
  and a "SALTWHISTLE DRY DOCK" sign (`dryDock()` in `harbor.js`, shown by `setStage(n >= 4)`). It is land only.
  Stage 4 also builds the long breakwater (`MOLE`, `mole()`): a stone mole from the end of the loading quay out
  to z = 44, with a parapet, armour rock, a walkable inner quay and a green harbour light. Stage 2 adds a third
  jetty (`J3`, z = 53.5). Like the old piers, both are quay boxes for the sea (`harbor.quays`, pushed and taken
  out by `setStage`, together with the stage 3 loading quay), so the water laps and stops at them the same way.
  The sea takes up to 12 quay boxes now (`NQ` in `water.js`, was 8).
- **Quests 37–43 (chapter 6, "Cold Truths", milestone 5 part 1):** North by Rumour (survey `frostA/B/C`, then
  find Frostfang Station), Ice for the Market (30 ice to Nell; `flags.coldstore` = fish sell 5% more), Breaking
  Trail (Hattie forges a frost steel plate, `pay` + `give`; a `cargo` step with `flag: 'iceplate'` fits it; tow
  the Ptarmigan out of the pack ice with the `lifeboats` step; the Frostbreaker can be built), Penguin Post
  (side: Pip's letter; sketch penguin, polar bear and the new harp seal; crew `scientist` Juniper Vale), Tusk
  and Lantern (harpoon Old Rimetusk, a new zone 7 epic `levi` with a tusk; light the ice lantern; `flags.tusk`
  halves hostile spawns in zone 7), The Aurora Catch (side: Aurora Char, now night + clear; relic Aurora Scale,
  10% faster bites at night), What the Ice Remembers (new step type `cores`: hold still over three marks for 8 s;
  the last is in thick old ice and needs the Frostbreaker).
- **Frostfang Station** (`src/world/frostfang.js`) is built on `src/world/outpost.js`, a base class for small
  ports at sea (island prop, jetty colliders, lamps, people with marks, the counter). Ports at sea are now
  listed once in `PORTS` (story.js, with `icon` and `col`); the minimap, world map, rescue havens and
  `game.portBy` read that list. The panel tab is `frost` (fish 10 a day, ice 60 a day).
- **Pack ice** (`src/world/ice.js`): two fields of slabs (`PACK`), thin round the Ptarmigan and thick round
  `coreC`, drawn as instanced meshes that bob near the camera. Slabs near the boat go in `world.pack`, a third
  collision list. `ship.js` asks `world.iceBreak` on a slab hit: the frost steel plate breaks thin ice, an
  icebreaker (tier 7+) breaks both, otherwise the slab stops you with no damage and a hint. Broken slabs grow
  back once you are 320 m away. Fixed props may carry `keep` (a radius the random props keep clear of).
- **Ice cargo melts** outside zone 7 (`MELT` per zone, slower in a colder hold, `HOLD_COLD`). Frost steel is
  for sale at Hattie's once `flags.iceplate` (CARGO `after`).
- **Quests 44–50 (chapter 7, "The Maw", milestone 5 part 2):** Deep Lines (Hattie pours pressure glass,
  `pay` + `give`; glow weed from three beds `weedA/B/C`, which only show while the quest wants them; the Abyss
  Explorer can be built), The Last Lantern (find the lightship, 15 fish and 10 oil; `flags.lanternHaven` = the
  Keeper patches hulls), Lights in the Dark (new step type `lights`: five lamp buoys at `LANE_SPOTS`, more
  spawns while you work; `flags.lane` = fewer spawns in zones 8 and 9), Bones (side: `wrecks` step with its own
  `label`/`got`/`icon` on three bone heaps, then a Thousand-Lantern Angler; relic Abyssal Pearl), Leviathan's
  Bane (timber, stone, iron and frost steel to Meg; `flags.baneShare` = the town pays 40% of the Bane,
  `shipPrice` in state.js), The Howl (new step type `howl` at the Maw: `dialogue.choose` offers fight or the
  Marigold's bell; fighting spawns the Maw Beneath as a boss in `hunt.js` (`c.boss`, haul it in three times,
  it is never added to the hold, the Bane gets +1.5 against it, a ram takes a fifth of the hull); sets
  `flags.slain` or `flags.sleeps`, and Brine's lines follow it with `linesBy`), Full Nets (feast, town stage 5,
  THE END banner; after it the whole first zone bites in the harbour).
- **The Last Lantern** (`src/world/lightship.js`, Outpost, tab `lantern`): a red lightship moored to a rock
  with a gangway; you walk on her deck. **The Maw** is a ring of black spires open toward the lane.
- **Dialogue choices:** `dialogue.choose(who, text, options)` resolves with the index (keys 1–4 or a click).
- **Town stage 5:** bunting, a bronze fisher statue by the plaza (`STATUE`), people cheering.
- **Co-op story belongs to the host** (`net/coop.js`): the host sends `STORY_KEYS` (state.js: done, quest,
  flags, stage, open, buoys, lamps, lane, hull, trophies) whenever they change; a crew member swaps them in and
  keeps their own in `G.own`, which is what `saveGame` writes. While following (`quests.follower`) you see the
  host's quests, town and ports but cannot move them on; each quest the host finishes pays the crew its full
  coin too (into their own save). Ship gates still follow your own story. Leaving the crew puts your own story back.
- Not done: the maelstrom after quest 50.
- Tests: the chapter 7 flow test lived in the thread (`/tmp/t7.js`, not kept). The chapter 6 flow test lived in the thread (`/tmp/t6.js`, not kept). The chapter 4 and 5 flow tests lived in the thread (`/tmp/m4/flow.js`, `/tmp/m5/flow5.js`, not kept);
  they use `tools/m2kit.js` and walk quests 23–36 in order. `tools/walkcheck.js` now checks town stages 0–5.

## 5. What comes next

1. **Ask the owner how milestone 1 plays now**, and fix what they report.
2. **Milestone 2, "A boat worth the name" (quests 8–14):**
   - **Features:** pick up flotsam at sea, the hull on the slip becomes the Puffin Skiff, buoys, wildlife
     observation, the first relic.
   - **Quests:**
     - 8 Ribs on the Slip (6 logs)
     - 9 Puffin's Wings (4 more logs and 300 coins)
     - 10 Hands Wanted (first crew)
     - 11 Pip's Bottles (side quest)
     - 12 Mind the Rocks (4 marker buoys)
     - 13 The Seal Count (side quest)
     - 14 Feast of Small Things (8 species)
   - **Ends with** town stage 2.

   The full table is in `docs/gameplay-plan.md`, section 4, chapter 2.
3. **Later milestones:**
   - **Milestone 3:** built (see section 4); waiting for the owner's play-test.
   - **Milestone 4:** built (chapters 4 and 5, quests 23–36), see section 4.
   - **Milestone 5:** built (chapters 6 and 7, quests 37–50, the ending and town stage 5, see section 4).
   - **After quest 50:** the maelstrom and an underwater map (not started; plan it with the owner first).
   - **Co-op:** the host owns the story (built, see section 4).
4. **Owner decisions already made (plan section 9):**
   - Existing saves are wiped.
   - You walk to the shops, and the catch is carried ashore.
   - The host owns the story in co-op, and both players earn into their own saves.
   - The ending is a choice.
   - Three ports plus a lightship.
   - No regatta: quest 31 is the trophy wall.
   - Ship two is the hull already on the slip.
   - Rowing must look real: back to the bow, hands on the oars.

## 6. Working in the code

- **Code map:** see `README.md`.
- **Quests and people** are data in `src/data/story.js`. The quest engine is `src/game/quests.js`. Step
  types: `talk`, `deliver` (optionally `sea: true`), `catch`, `fetch`, `kinds`, `reach`, `lamps`.
- **Town walking:** `src/world/town.js`. It uses a 0.4 m walk grid cut from the merged town mesh,
  `canStand`, interaction spots in `_spots()`, and the landing stage from `harbor.stage`.
- **Harbour geometry:** `src/models/harbor.js`.
  - `groundY` is the walkable height.
  - `ctx.lamps` lists the street lamps.
  - `places` holds the shop doors.
  - `DOCK` is the berth.
  - When you move a prop, run `node tools/walkcheck.js`. It fails on anything that cannot be walked to, or
    only by a long way round.
- **The camera** sits toward +x/+z looking toward −x/−z. Things with a larger x+z hide what is behind them.
- **Running locally:** serve the repo root (`python3 -m http.server 8765`) and open `index.html`.
- **Headless tests:** Playwright with SwiftShader:
  `chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })`.
  - `tools/testkit.js` installs `window.T` helpers in the page. See its header.
  - After `game.dialogue.skip()` on the intro, `await T.talk()` before setting state. Otherwise the
    mayor's conversation overwrites the quest.
  - `game.camLock = { vh, x, z }` holds the camera for stills.
- **Model viewer:** `tools/viewer.html` with `tools/dev.js`.
Each sea has its own air (zones.js AIR / zoneAir): a light grade, saturation, a haze floor and mist colour, eased in by Weather.apply and snapped on instant weather sets. Sunny Cove is neutral so the harbour is unchanged. Common look-alikes got own traits in fishmodel.js (mullet, sprat, pollack, tangs, trigger, butterfly, angelfish, turbot/brill/sole).
Phase E (boats): every fish in a sea can be landed with the best gear that sea's own boat can get (Petter 11 Dec): ROD_REACH 2.05, lines 36/45/165/230/1400/1600/2200/6000 kg; check with a report script before changing fish or gear. Pots (game/pots.js, key P/4) from the Puffin Skiff up: up to tier+1 pots (max 6), soak 4 game hours, saved in G.s.pots, shown on chart M. Cutter and up: a sail (holds way with nobody at the helm, wind angle matters) and trolling (rod while under way up to 7.5 m/s, lure trails astern, engine cuts on a strike). Longliner: longline L (game/longline.js). Seiner: purse seine G round a hotspot (game/seine.js). Frostbreaker: cast onto ice cuts a hole (fishing.js _cutHole). Explorer: diving bell B (game/bell.js; no underwater map yet). Bane: bow cannon buffs the harpoon. Nets and harpoons come with the boat (state.js fitBoatGear) after quests 18 and 24.

Phase F (visible upgrades): every fitting shows on the boat (models/boatparts.js). Big ships with a hatch get a growing hold (holdBig: ice crates, compressor, frost rim, cryo tanks); a tackle box at the stern grows with the lure and shows the line spool; sonar scales with ctx.kk so it reads on big hulls. Armor is no longer an upgrade: each boat comes with its own plating (state.js builtInArmor, capped at 7), and the shipyard hides the armor row. Check looks with tools/boatsheet.html (?track=hold&ships=...&cols=N).

Phase G (islands): world/isles.js lays out ~300 islands from one fixed seed (specials in data/isles.js, landable islands per sea from models/isle.js buildIsle, bird rocks you cannot land on), built within ~520 m and dropped past ~760 m; they join landmarks.props and world.reserved keeps the chunk scatter off them. Special islands: Ambrose's Knoll (hermit: a free map, then a daily tip about an uncaught legendary/mythic), Pedlar's Rest (Wick) and Squall Key (Orla) sell one treasure map a day and keepsake relics (relics.js `sold`), two ruins with three search spots each, Brackwater Light (relight with a barrel of oil; then a voyage target on the chart). Treasure maps (G.s.tmaps, max 3) come from fish bellies, traders and ruins; red X on chart and ground; dig with the Spade (Tackle Shop, flag spade). Chest gold by sea in data/isles.js TREASURE; chest-only relics. Test: /tmp/pg/isles.js pattern (land via town.landingNear).

Phase J (landing the catch): game/landing.js. At Saltwhistle fish no longer sell from the boat: E by the moored boat unloads the hold onto the quay (blue fish boxes of 8 for small boats; ships with a hatch get 40-fish containers swung ashore and sent up to the market on a cart). Fish carry h.ld (box id, 'c' carried, 'm' on the slab); state.js aboard/atMarket/landed. The market and sushi bar only take landed fish; quest deliveries and office contracts in Saltwhistle only count landed fish; port counters at sea still buy from the hold. Boxes saved in G.s.boxes. Quests 8-9: logs from the wreck of the timber barge Merrow on North Bar (625 m) and Gannet Bar (800 m); the compass shows the distance home.

Phase I (waves and weather, 11 Dec 2026, Petter approved the plan; preview artifact before commit):
- **One sea for water and hulls.** `Sea` in render/water.js has 8 waves: two long swells (112.7 m, 71.3 m) that rise only in a big sea (`Sea.big`, from 0.35 m to 2.2 m of `amp`), then the six wind waves, which saturate at `WATER.windSat` (0.3) so a big sea is long and heavy, not the small one made taller. Swells take only `SWELL_PINCH` (0.3) of the sideways pinch (per-wave `pm`, `uWaveB.y`, mirrored in `_at`/`breaking`). Shading reads the wind waves alone (`uHrms`/`uSteep` and `hS`, `fS`, `fR` subtract the swell, `seaSwH`/`seaSwG`); the swells are shaded apart as broad lit and shaded hills.
- **Hulls.** `HullFloat` in world/ship.js (bow, stern, mid, three stations a side; spring-damper heave/pitch/roll with periods and damping by size, limits tighter on big ships) is used by the player's boat, the co-op ghost boat (net/coop.js) and boats under tow (world/rescue.js).
- **Damage per sea, no constant wear.** `_seas` in ship.js: green water over a rail (geometric, per front) and breaking crests met at bow, sides or stern (`Sea.breaking`, the same crest test the whitecaps are drawn with). Harm only beyond the rating: none below rough 0.8, about 5-15 %/min at 1.0, about 35 at 1.4, deadly from 1.5 (`0.065 * (rough-0.8)^2.2` per breaker, one per 1.2 s). Check with `node tools/seareport.js [ships] [seconds]` before changing ratings, freeboard or the sea. The old 1.1 s slam damage and strain wear are gone; bow slams only spray, thud and shake.
- **Weather.** world/weather.js: per-type looks (swell, crest, foam, gusty, spray, dark, glass), per-key rates (`RATE`, fronts: cloud first, sea last), rain only under cloud, gusts and squalls (`squall`, `rainNow`, `gust01`), lightning with after-flickers (`strike`), drifting rain veils in the post pass (`uVeil`). Continue at sea snaps the weather and the sea (`game.seaSnap`), so nothing grows in.
- **Look.** Weather look in uniforms `uLook`/`uLook2`, cat's-paws from gusts, spume streaks in the wind frame (`pw`, `uWindRun`), heavier rain rings, each sea's own colour in drifting patches (`TIDE` in data/zones.js, `uTide`). FX: spray blown by the wind (`dr`), spindrift torn off breaking crests, three reusable lightning strikes with glow and a flash on the water (no allocation), pooled particles recycled (`Pool.spawn`).
- **Sound** (existing takes only): the boat creaks at the end of each big roll or pitch, the rough sea follows how hard she works (`ship.working`), the strong wind follows the gusts, rain follows squalls. New sounds may come later from Higgsfield (ask the price first).
- **Co-op:** the host sends squalls (`sq` in env) and lightning (`bolt` event); guests do not roll their own.
- **Dev controls:** open the game with `?dev=1`, press the key left of 1 (`tools/dev.js attachGameDev`): weather at once or with the front, sea state x0.25-3, time of day, wind turn, squall, lightning, rogue wave, sail to any sea, boat, no hull damage, live readout. `window.dev` from the console.

Havløft (the sea's visual lift, 11 Dec 2026, Petter approved the plan; preview artifact before commit). All in `uStyle` 6, lifted in place:
- **Coast map.** `Sea.updateCoast` draws everything tagged with `markCoast()` (layer `COAST_LAYER` 4: chunk props that stand solid, isles, ports, wrecks, the harbour ground/town/pontoons, pack ice) from above into a 512² mask over 400 m, jump-floods it and writes `uCoast`: R distance to land (0..48 m), G the land's bulk nearby (a lone rock has little), A how much of that shore is beach. Redrawn when the view moves 28 m, every 5 s, or soon after `sea.coastDirty` (new props, broken ice). Glows, beams and kelp are never coast (`solidMat`, only props with `r`, `box` or `isle`). Floating things (`markCoast(obj, true)`, layer 5: buoys, floes) are measured from their own origin so bobbing never drops them, and get a foam ring but no shelf (B channel). The old 8-circle `uIsles` loop is only used by the legacy looks now.
- **Shelf and colour.** Depth comes from the coast distance: each sea's shelf in `data/zones.js` `SHELF` (rock width, beach width, extra open depth), scaled by bulk. Shallows show a sandy or rocky bed, then a turquoise band (`mix(uLight, uMid)`), then the sea's own deep colour. The harbour basin blends into the sea over ~30 m (`openC`).
- **Caustics** are the zero lines of two warped noise fields (no Voronoi tiles), at least a pixel wide, fading out when zoomed away.
- **Surf.** A wash that runs up with each crest and drains back, a lace behind it, and crests breaking on the shoal (wide off a beach, narrow round a rock). Whitecaps leave a short tail on the crest's back (same drifting field).
- **No glitter path.** A sun/moon glitter path was built and REMOVED on 12 Dec (Petter: it follows you around and reads as neither sun nor moon). Don't bring it back. The Saltwhistle Light's sweep lights a lane on the water (`uBeam`, set in models/harbor.js; `Sea.setEye` only places the eye for its glints).
- **Surface.** `WARP` 6.5 (shared JS/GLSL) bends crest lines more; the fine grain is weaker and fades when zoomed out.
- **Fog** in the post pass is drifting world-anchored banks that thicken up the view, not a ring; the middle (the boat) stays clear.
- Draw time in swiftshader went down ~18 % (the isle loop is gone); a coast redraw costs about a quarter of a frame there.

The sea's second pass (12 Dec 2026 evening; Petter asked for a big, visible change: waves that read as 3D, sunlight on them, foam on the crests, waves breaking on the harbour with spray, waves running up the beaches; "no glitter"). All in `uStyle` 6:
- **The surface the light sees** (render/water.js, "the surface the light sees"). The wave model and the vertex shader are untouched (hulls, `Sea._at`, `Sea.breaking` as before). For shading only: the sea's own slope is drawn steeper than it stands (`kEx`, so a gentle sea still shows hills and hollows); the chop, six short-crested wave trains 8.7 m to 1.1 m in the wind's frame (`chopAt`/`chopTrain`: `pw`, carried by `uWindRun`, bent by slow noise, in packets, fading out by `uPix`); and ripples (`rippleGrad`). Colour by height (dark troughs, pale crests), light through thin crests, the sky's mirror (Fresnel worked out for a lower eye, `Vf`, or nothing shows from this camera) and the sun's flecks are all read off that one surface.
- **The sun on the water** ("the sun (or moon) on the water"): warm filled flecks where a facet leans hard toward the light (`lean` over a high threshold, broken up by `fleckField`), gold by day, silver under the moon, gone under cloud, rain, foam and shadow, more in gust fields than lulls. What was tried and failed: contour bands in slope space (rings and scribbles, reads as glitter), a low threshold (flat cream blobs), thresholded noise alone (paper scraps), adding instead of mixing the colour (tone map turns it white). The lean is symmetric about the wind's axis (the `abs(gA)` term) so nothing flips as the sun goes round. Nothing follows the camera.
- **Whitecaps** follow the crest (`capDens`: solid along the top, cut on the forward face by `wSl`, streaked behind in the wind's frame), drawn with `foamLace` (zero lines of drifting noise, no Voronoi cells). The test for where a crest breaks is unchanged (`crestBreak` = `Sea.breaking`).
- **Beaches.** `swashPh`/`swashUp` (NOISE_GLSL in render/materials.js) are one surf beat shared by the sea (a low wave that comes in to the sand, `beachWave`, always toward the land) and by the sand itself (the world material draws the sheet of water running up, its foam edge, lace and wet sand on SAND/DIRT ground near sea level; `WORLD_U.uSwash` = sea clock, run-up height). No geometry moves.
- **Walls and rocks** (redone the same night: Petter found the first spray, big white lumps, ugly, and asked for water that climbs the walls and then throws a little spray, never on the timber piers). The stone draws it itself: the world material (render/materials.js, "the surge on a wall") paints a sheet of water with a white lip up STONE, MASON and ROCK faces, draining back in threads, and a thin wash over the tops of rocks. Its height is the sea's own at the spot (`wallSea`, the wave model handed over by render/water.js through `SEA_HOOK`, with `uWaveA`/`uWaveB` shared in `WORLD_U`; `uWaveB.z` is the phase a moment ago, for the draining) plus a run-up (`Sea.runUp` = `uSwash.z`, more in a blow) scaled by how big the crest is against `uHrms` (`uSwash.w`), so it keeps time with the waves and runs along a wall with them. Only stone with open water in front (the coast map, shared as `uCoast`/`uCoastC`). world/surf.js watches `Sea.rest` at the walls and calls `fx.wallSpray` (a fringe of fine drops off the lip, a little froth at the foot) when a crest above the ordinary tops out, by the same measure the shader uses: change the two together. Timber on piles and hulls are marked `noSurf` (boxes and colliders) and get no spray; the shader leaves wood alone by its surface id. The sea shader still whitens the water at the foot of a wall (`slam`). Beach islands (`isle >= 0.5`) are left to the swash.
- **The dot grid is gone.** The post pass no longer quantises fog, light shafts and rain veils with a Bayer dither (that was the "noise filter" over the whole sea) and the final ordered dither is off (`uLevels` 0).
- Draw time in swiftshader is 7-12 % up on the first havløft (960x560: calm 543 -> 610 ms, storm 726 -> 774 ms). Not measured on a real GPU.

### Combined sea and harbour, 13 December 2026

The owner asked to keep the climbing sheet, falling spray and draining stone from 9c090dc and bring back
the deeper water, reflections and light through the crests from the earlier local version. This supersedes
the shading and wave counts above. The default remains style 6.

- Keep `NWAVE` in materials.js in sync with `WAVE_DEFS`. The eleven waves drive the boat, the surface
  and the climbing water. `WAVE_COORDS` supplies the same bends and groups to both shaders. Keep the JS
  equivalents in sync with it. The wall lip and `Surf` still use the same relative crest height.
- A negative half-depth in `uQuay.w` marks timber on piles. It casts a shadow and lets ripples through.
  A solid wall also stops ripples and gets a foam band. The beach mesh rises with the sand's swash.
- The short waves use filtered slopes in a wind frame anchored at the view. Keep transmitted light
  local to steep sunlit facets. Broad white highlights moving with the swell read as floating mist to the owner.
  HD water reserves zero alpha until the last display pass. Keep that mask intact when changing post effects.
- Run `node tools/watercheck.js` against a local server on port 3000, or pass its URL. It checks wind,
  highlights, filtering, hull tracking, wall spray and rain. Also check the three in-game clips in section 2.
