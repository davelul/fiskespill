# Saltwhistle

A deep sea fishing adventure for the browser. Real 3D rendered as crisp,
high-resolution pixel art from a 45° isometric camera. Every model and texture
in the game is generated in code; the start menu is a painting of the harbour
at night (`assets/ui/title.jpg`). The sound effects, the ambience and the music are
recorded-style clips, with a set synthesised in code to fall back on.

The mail boat leaves you on the quay of Saltwhistle, a harbour town with empty
nets and boarded-up shops. You start on foot with a borrowed bamboo pole, earn
a leaky dinghy, and bring the town back to life one job at a time, before
working your way out through nine seas to the Abyssal Maw.

## Play it online

The repository is a ready-made static site. The workflow in
`.github/workflows/pages.yml` publishes it to GitHub Pages on every push to
`main`; in the repository's **Settings → Pages**, the source must be set to
**GitHub Actions**. The game is then at
`https://<user>.github.io/<repository>/`.

## Run it locally

It is a static site with no build step. Serve the folder with any web server:

```
python3 -m http.server 8000
```

and open http://localhost:8000. (Opening `index.html` straight from disk does
not work, because browsers block ES modules on `file://`.) Needs WebGL 2;
built for desktop with keyboard and mouse.

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` / arrows | Walk around town, steer the boat, or walk the deck |
| `Space` / left mouse | Get the rod out, cast (hold and release), hook, reel |
| Mouse | Aim the cast and the harpoon |
| `A` / `D` | Counter the fish when it jerks sideways while reeling |
| `F` | Leave the helm and walk the deck / take the helm again |
| `2` | Harpoon (hold `Space` to charge, release to fire) |
| `N` | Put the net out / haul it in |
| `E` | Talk to people, open shop doors, pick things up, board your boat; near the harbour, bring her in alongside |
| `Space` / `E` / click | Next line in a conversation (`Esc` skips it) |
| `R` | Put the rod away when fishing from the pier |
| `J` | Fishing journal |
| `Tab` | Look in the hold |
| Mouse wheel | Zoom |
| `Enter` | Chat with your crew (when sailing with friends) |
| `Esc` | Put gear away / pause, settings, co-op and save export |

## Sail with friends

Up to four players can share the same sea.

1. One player opens the pause menu (`Esc`), picks a name and presses
   **Host a crew**. A five-letter crew code appears.
2. Friends enter that code under **Join**, or simply open the invite link
   (**Copy invite link**, it looks like `...?join=ABCDE`).

Everyone keeps their own boat, money and save. The host's clock, weather, wind
and waves apply to the whole crew, so you ride the same swell and see the same
storm. You see each other's boats, crew, casts, catches, monsters and wrecks,
find each other with the arrows in the crew list and on the minimap, and can
chat with `Enter`.

The connection is peer to peer (WebRTC) and uses the free public PeerJS broker
only to introduce the players; there is no game server. On a few very strict
networks (some schools and offices) a direct connection cannot be made. If the
host leaves, the crew is dissolved and everybody carries on alone.

## What is in it

- **Sea**: one wave model shared by the shader and the physics, so the boat
  rides, pitches and rolls on exactly the waves you see. Seas beyond your
  hull's rating slam over the bow and damage it; rogue breakers roll through
  in heavy weather.
- **9 seas** from Sunny Cove to the Abyssal Maw, each with its own water,
  weather mix, hazards and 28 species.
- **252 species**, each with its own procedural model: 164 on the rod, 54 in
  the nets, 34 big-game creatures and monsters for the harpoon. Six rarities
  from Common to Mythic, with time-of-day and weather conditions.
- **9 ships** and **11 upgrade tracks** (about 77 tiers). Every upgrade has its
  own model fitted to the boat.
- **8 crew roles** to hire and train: deckhands haul nets, anglers fish off the
  rail, harpooners drive off monsters, and so on.
- **Weather and time**: sun, cloud with light shafts, fog, rain, thunderstorms
  with lightning, snow, wind, and a full day and night cycle.
- **Look**: by default every screen pixel is an art pixel, for a crisp,
  high-definition look; **Pixel size** in the pause menu makes the pixels
  chunkier (and the game lighter to run).
  Surfaces are painted in the shader (roof tiles, cobbles, planks, brick,
  grass ...), lanterns throw dithered pools of light with long reflections on
  wet stone and water, windows glow and bloom at night, and the sea has
  rolling waves lit by the sun, foam and wakes around every hull, and rain rings.
- **A living world** (`src/world/life.js`, `src/models/critters.js`): gulls that trail the boat and perch on the
  stern, geese overhead, dolphins on the bow wave, whales, turtles, seals, otters, flying fish, glowing jellyfish,
  bait balls, flotsam, other boats going about their day, something enormous under the keel far out, seals,
  penguins, bears, cormorants and flamingos on the rocks, bars, floes and islets, and in the harbour ducks, a swan,
  the quay cat, crabs, pigeons, butterflies, fireflies and a child with a kite. All decoration, no rules.
- **A catch you can see**: fish lie in the bucket, the baskets and the crates,
  and on the bottom boards of the small boats. On the bigger ships the cover
  comes off the fish hatch and the hold fills up as you fish, with the species
  you actually caught on top (`src/models/catchpile.js`).
- **Start menu** with Continue, New Game, Settings and Controls; arrow keys and
  `Enter` work as well as the mouse.
- **Interface**: smooth type, its own line-icon set drawn in code, and a
  minimap and fishing meters that stay sharp on any screen.
- **A story told in quests** (`src/data/story.js`, `src/game/quests.js`): the
  fifty quests in seven chapters, from *Empty Nets* to *The Maw*. Talk to the
  townsfolk, fish for supper from the pier, patch up a dinghy, light every lamp in
  town, open ports across the sea, and in the end face what wakes in the Abyssal
  Maw: fight it, or ring the old bell and let it sleep. After that the sea is yours.
  The harbour has only small, half-price fish left since the storm; the real
  fish (and the ones Nell and Amos ask for) are out past the pier head.
  A tracker and a marker on the minimap show where to go next.
- **Harbour town on foot**: walk the quays, piers, streets and the hill, and
  step up to each door: fish market, shipyard, tackle shop, tavern and
  harbour office (standing orders and survey bounties). The shops open as the
  story goes on, and the town gets livelier with it. You carry your catch
  ashore in a basket.
- Being wrecked is mild: you are towed home, lose half the catch on board and
  pay for repairs. Progress is never lost.
- The game saves automatically in the browser. Export and import a save code
  from the pause menu.

## Code map

```
index.html, style.css     page and UI styling
src/main.js               game loop, input, modes
src/render/               pixel pipeline and bloom, surface and lantern shaders,
                          water shader, particles, model builder
src/models/               boats, upgrade parts, fish, characters, harbour, props
src/world/                zones and props, weather, the player's ship and physics,
                          walking around town, salvage adrift, the story's fixed places at sea,
                          Coral Quay and the tow, Ironholm, calls for a tow on the radio
src/game/                 state and economy, quests, rod fishing, harpoon and monsters, nets,
                          sketching animals
src/ui/                   HUD, dialogue, minigames, shop panels, journal, world map (M), icon set
src/data/                 fish, ships, upgrades, crew, zones, story (people and quests),
                          animals, relics
src/audio/                sound engine: sample playback, synthesised effects, ambience, music
src/net/                  co-op: transports (WebRTC, local test), crew sync, sharing a boat
tools/viewer.html         model viewer used during development
tools/walkcheck.js        checks that every person, door, item and lamp in town can be walked to
tools/testkit.js          Playwright helpers for testing in the page (window.T)
HANDOFF.md                where the project stands and what comes next
vendor/                   three.js (MIT), PeerJS (MIT)
assets/fonts/             Nunito and Bree Serif (SIL Open Font License)
assets/ui/                the start menu painting
assets/sfx/               the 54 sound effects (see the README there)
assets/amb/               looping sea, rain, wind, engines, night and deep
assets/music/             one track per region
```
