# Marigold Motorway — Petal Kart Cup

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/zefrinr/marigold-motorway-entry/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/zefrinr/marigold-motorway-entry/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

An original kart racer built for the
[make.fun kart racer bounty](https://make.fun/bounty/best-kart-racer-game-20261222-1600).

The flower festival is in full bloom and the Petal Circuit is packed:
eight karts, striped tents, paper lanterns and blossom trees — and you are
starting **dead last on the grid**. Drift the bends, snatch gift crates,
and cross the checkered line first after three laps to lift the Petal Cup.

![Racing lap 2 with a chili boost, gift crates ahead](screenshots/1-race.jpg)

![Countdown on the starting grid, all eight karts](screenshots/2-grid.jpg)

![Crossing the line first, results podium](screenshots/3-finish.jpg)

![Title screen](screenshots/4-title.jpg)

## What's in the race

- **Countdown grid start** with start lights and a gantry; seven named
  rivals (Basil, Indigo, Saffron, Violet, Lagoon, Cocoa, Petal) line up
  ahead of you.
- **Arcade kart handling**: throttle, brake/reverse, grip, sliding
  **drift** with smoke and skid marks, meadow slowdown off the asphalt,
  hay-bale soft walls and kart-to-kart bumps.
- **Gift-crate item pickups** laid across the track in rows:
  - 🌶 **Chili Boost** — flame-tailed burst of speed
  - 🫧 **Bubble Shield** — shrugs off one spin-out
  - 🧼 **Soap Slick** — drop it behind you; rivals pirouette
  - 🔔 **Golden Bell** — boost and shield together (rare, likelier when
    you are trailing)
- **Rival AI** that follows the racing line, brakes for corners, drifts,
  grabs and uses items, spins on your soap, and rubber-bands gently so
  the pack stays in the fight.
- **Race furniture**: lap counter (1/3–3/3), live position, standings
  strip, circuit minimap with every kart, speedometer, drift/boost meter,
  item slot, race clock and best lap.
- **Three difficulties** (Picnic / Festival / Grand Prix), pause, mute,
  results podium with lap splits, and instant restart.
- A festival circuit dressed with striped tents, swaying paper lanterns,
  blossom trees, flower beds, red-and-white kerbs and grid slots.

Every pixel is procedural canvas painting and every sound is generated
WebAudio (puttering engine, marimba loop, countdown beeps, fanfare).
There are no image or audio assets and the game makes no network requests.

## Controls

| Input | Action |
| --- | --- |
| WASD / arrow keys | accelerate, brake/reverse, steer |
| Shift / Space | drift (hold while steering at speed) |
| E / F | use held item |
| Mouse | click difficulty + start; hold left/right half to steer |
| Enter | start / race again |
| P / M / R | pause / mute / restart |
| 1 / 2 / 3 | difficulty on the title screen |

## Run it

Open `game/index.html` in a desktop browser, or serve the folder:

```sh
node serve.ts   # http://localhost:8080
```

Node 22.18+ also runs the hand-in program, which copies `game/` and
`screenshots/` to an output folder and writes the dossier:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — page shell and canvas
- `game/src/main.js` — circuit spline, kart physics, rival AI, items, HUD, rendering
- `game/src/audio.js` — generated WebAudio engine, music and effects
- `main.ts` — hand-in program (copies the game, builds the dossier)
- `serve.ts` — tiny static server for local play
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged
- `screenshots/` — real renders of the game (race, grid, finish, title)

MIT licensed; see `LICENSE`.
