# Marigold Motorway — Petal Kart Cup

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/zefrinr/marigold-motorway-entry/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/zefrinr/marigold-motorway-entry/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

Built for the [make.fun kart racer bounty](https://make.fun/bounty/best-kart-racer-game-20261222-1600).

Eight karts, one flower-festival circuit, and you start **dead last on the
grid**. Drift the bends of the Petal Circuit, grab gift crates, and cross
the checkered line first after three laps to lift the Petal Cup.

![Lap 2, chili boost burning, gift crates ahead](screenshots/1-race.jpg)

![Countdown on the starting grid](screenshots/2-grid.jpg)

![Crossing the line first, results podium](screenshots/3-finish.jpg)

![Title screen](screenshots/4-title.jpg)

## The race

- **Countdown grid start** with start lights — seven named rivals (Basil,
  Indigo, Saffron, Violet, Lagoon, Cocoa, Petal) ahead of you.
- **Arcade kart physics**: acceleration, braking/reverse, grip and sliding
  **drift** with smoke and skid marks, off-road slowdown in the meadow,
  hay-bale soft walls, and kart-to-kart bumps.
- **Item pickups** from gift crates laid across the track:
  - 🌶 **Chili Boost** — a burst of flame-tailed speed
  - 🫧 **Bubble Shield** — shrugs off one spin-out
  - 🧼 **Soap Slick** — drop it behind you and watch a rival pirouette
  - 🔔 **Golden Bell** — boost and shield together (rare)
- **Rival AI** that follows a racing line, brakes for corners, overtakes,
  grabs boosts, spins on your soap, and rubber-bands gently so the pack
  stays in the fight.
- **Live race furniture**: lap counter (1/3–3/3), position (8th → 1st),
  standings strip, circuit minimap with every kart, speedometer,
  drift/boost meter, item slot, race clock and best lap.
- **Three difficulties** (Picnic / Festival / Grand Prix), pause, mute,
  results podium with lap splits, and instant restart.
- A festival circuit dressed with striped tents, paper lanterns, blossom
  trees, flower beds, red-and-white kerbs, grid slots, and a start gantry.

All art is procedural canvas painting and all sound is generated WebAudio
(puttering engine, marimba race loop, countdown beeps, fanfare). There are
no image or audio files and the game makes no network requests.

## How to play

- **WASD / arrow keys** — accelerate, brake/reverse, steer
- **Shift / Space** — drift (hold while steering at speed)
- **E / F** — use the held item
- **Mouse** — click difficulty and start; hold left/right half to steer
- **Enter** — start / race again · **P** pause · **M** mute · **R** restart
- **1 / 2 / 3** on the title screen — difficulty

## Run it

Open `game/index.html` in a desktop browser, or serve it:

```sh
node serve.ts   # http://localhost:8080
```

Node 22.18+ also runs the hand-in program, which copies `game/` and
`screenshots/` to an output folder and writes the dossier:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — the page and canvas
- `game/src/main.js` — circuit spline, kart physics, rival AI, items, HUD, rendering
- `game/src/audio.js` — generated WebAudio engine, music and effects
- `main.ts` — hand-in program (copies the game, builds the dossier)
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged
- `screenshots/` — real renders of the game (race, grid, finish, title)

MIT licensed; see `LICENSE`.
