# Play-test log — Marigold Motorway

Headless Chromium (playwright-core), 1280x720, serving `entry/` locally
with `node serve.ts`. Re-authored build, tested 23 Dec 2026.

- Title state reached; Enter starts the countdown grid (player 8th).
- Countdown completes into racing; full 3-lap race driven with keyboard
  throttle plus steering assist toward the racing line.
- Lap counter advanced 1/3 -> 3/3; gift-crate items picked up and used
  repeatedly during the race.
- Finished 1st (finalPosition 1) in about 57 seconds of race time;
  Enter on the results podium restarts into a fresh countdown.
- No page errors and no console errors.
- Four dossier screenshots captured from the game's shot poses
  (`?shot=race|grid|finish|title&seed=7`): lap 2/3 racing with crates
  ahead, countdown grid with all 8 karts, finish podium, title screen.

Continuation, 23 Dec 2026 (after first submission check): baseline
play-test of the submitted build finished 2nd in 61s race time, 17 items
used, no page/console errors, Enter restart ok. Added a wrong-way HUD
warning (playerWrongWay: heading opposed to the track tangent at speed
>= 120, pulsing "WRONG WAY" banner under the message area; HUD only, no
physics/AI change). Verified headless: false driving forward at speed
581, true after flipping the kart against the tangent, banner visible in
screenshot. Full re-test after the change: title -> countdown -> racing,
3 laps, 17 items used, finished 1st in 56s race time, restart ok, no
page/console errors.
