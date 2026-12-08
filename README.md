# Saltwhistle

A deep sea fishing adventure for the browser. Real 3D rendered as crisp,
high-resolution pixel art from a 45° isometric camera. Every model, texture and
sound is generated in code; there are no image or audio files.

You start with a leaky dinghy and a bamboo pole in Saltwhistle Harbour. Catch
fish, sell them, and work your way out through nine seas to the Abyssal Maw.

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
| `W` `A` `S` `D` / arrows | Steer the boat, or walk when you are on deck |
| `Space` / left mouse | Get the rod out, cast (hold and release), hook, reel |
| Mouse | Aim the cast and the harpoon |
| `A` / `D` | Counter the fish when it jerks sideways while reeling |
| `F` | Leave the helm and walk the deck / take the helm again |
| `2` | Harpoon (hold `Space` to charge, release to fire) |
| `N` | Put the net out / haul it in |
| `E` | Dock at the harbour pier |
| `J` | Fishing journal |
| `Tab` | Look in the hold |
| Mouse wheel | Zoom |
| `Esc` | Put gear away / pause, settings and save export |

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
- **Harbour town** with a fish market, shipyard, tackle shop, tavern and
  harbourmaster (standing orders and survey bounties).
- Being wrecked is mild: you are towed home, lose half the catch on board and
  pay for repairs. Progress is never lost.
- The game saves automatically in the browser. Export and import a save code
  from the pause menu.

## Code map

```
index.html, style.css     page and UI styling
src/main.js               game loop, input, modes
src/render/               pixel pipeline, water shader, particles, model builder
src/models/               boats, upgrade parts, fish, characters, harbour, props
src/world/                zones and props, weather, the player's ship and physics
src/game/                 state and economy, rod fishing, harpoon and monsters, nets
src/ui/                   HUD, minigames, harbour menus, journal
src/data/                 fish, ships, upgrades, crew, zones
src/audio/                synthesised sound effects, ambience and music
tools/viewer.html         model viewer used during development
vendor/                   three.js (MIT)
```
