# Play-test log — Marigold Motorway

Headless Chromium (playwright-core), 1280x720, serving `entry/` locally.

- Title state reached; Enter starts the countdown grid (player 8th).
- Countdown completes into the race state; start lights + GO.
- Full race driven with keyboard throttle and steering assist toward the
  racing line: lap counter advanced 1/3 -> 2/3 -> 3/3, gift-crate items
  were picked up and used with E, position climbed to 1st.
- Finish reached: state `finished`, final position 1, race time ~50 s
  under assist (a human line is slower), results podium shown.
- Enter on the results screen restarts into a fresh countdown.
- Four dossier screenshots captured from the game's own shot poses
  (`?shot=race|grid|finish|title&seed=7`): mid-race drift/boost with gift
  crates ahead, countdown grid with all eight karts, finish line crossed
  first with results, and the title screen.
- No page errors, no console errors.
