# GESTURE RUNNER

A minimalist webcam-controlled endless runner. **Your hands are the controller.**

Black-and-white stickman, three-lane road, geometric obstacles, pseudo-3D canvas
renderer — and real hand tracking running **entirely in your browser**.

```
WEBCAM → HAND TRACKING → GESTURE RECOGNITION → GAME INPUT → ENDLESS RUNNER
```

---

## How gesture control works

A webcam stream is analyzed locally by **MediaPipe Hand Landmarker**
(Tasks Vision, WebAssembly — vendored in `assets/`, no server, no upload).
Every video frame yields up to two hands; palm centers are converted to
mirrored-preview coordinates and fed into a small state machine
(`js/gestures.js`):

| You do                      | Detected as | Game action |
|-----------------------------|-------------|-------------|
| Raise **left** hand         | `LEFT`      | move one lane left |
| Raise **right** hand        | `RIGHT`     | move one lane right |
| Raise **both** hands        | `JUMP`      | jump |
| Bring **both hands together** | `SLIDE`   | slide under overhead barriers |
| Show **no hands**           | `NONE`      | neutral — nothing happens |

Robustness rules (all unit-tested):

- **Action events, not continuous commands.** A gesture fires exactly once.
  Holding a pose never repeats; you must return to neutral (no hands) before
  the next action — even a different one.
- **Temporal confirmation.** A candidate gesture must persist ~4 consecutive
  frames (~130 ms) before it fires; single-frame detection spikes are ignored.
- **Priority.** With both hands visible, "close together" (SLIDE) is checked
  before "both raised" (JUMP), so the two can never fire at once.
- **Noise handling.** One raised + one low hand still counts as a side move;
  two hands low and apart count as nothing; a debounce cooldown covers fast
  cameras.

Keyboard fallback: `←`/`→` (or `A`/`D`) lanes, `↑`/`W`/`Space` jump, `↓`/`S`
slide, `P`/`Esc` pause, `M` mute, `` ` `` debug panel. Useful for testing
without a camera; gestures are the intended primary control.

## Gameplay

- Three lanes, forward speed ramps from 9 to 22 u/s over ~110 s of survival.
- Three obstacle types: **hurdles** (jump), **lane blocks** (dodge), and
  **overhead gates** (slide).
- **Score** = 10 × meters + 10 × obstacles passed. **Best score** persists in
  `localStorage` only.
- One PAUSE button (or `P`); pause hides nothing, resume clears stale inputs.
- The camera preview panel and gesture status chip (`GESTURE: …`) stay small
  and can be minimized; a debug panel (`` ` ``) shows hands, landmarks,
  gesture state, player state, speed, and collision info.

## How the procedural generator guarantees a valid route

This is the core technical claim, and it is **verified in code, not asserted**
(`js/solver.js`, `js/generator.js`, `tests/generator.test.js`):

1. **Templates, not chaos.** A section is drawn from a pool of parameterized
   templates (single/double blocks, weaves, wide hurdles, block+hurdle,
   hurdle→gate, triple combos), unlocked gradually by difficulty. Spacing is
   computed in *time* at a **validation speed 20 % above the spawn speed**, so
   reaction windows hold even after the game accelerates.
2. **Solver with identical physics.** The solver drives the exact same
   `Player` class the game uses, at the same fixed 1/60 s step, with obstacle
   boxes **padded outward** — it is strictly stricter than the game.
3. **Sound verification.** A candidate is accepted only if the solver produces
   a concrete surviving action route: a conservative "act at the last
   responsible moment" trajectory first, otherwise an exhaustive BFS over
   quantized player states (lane, position, height, velocity, slide timer).
4. **Section composition.** Each new section is validated **together with the
   tail of the previous section, from every possible arrival lane**, so two
   individually-solvable sections can never combine into an impossible one.
5. **Reject, don't ship.** Unsolvable candidates are discarded and regenerated
   (fallback: a simple verified single block).

Test `tests/generator.test.js` runs **10,000 randomized generations** across
the difficulty range and independently re-verifies every accepted pattern;
further tests replay solver routes through the live game loop (proof by
execution) and confirm that known-impossible patterns (three-lane walls,
impossible jump→slide chains) are rejected.

## Project structure

```
gesture-runner/
├── index.html
├── css/
│   ├── style.css            # base, menu, camera-test screens
│   └── game.css             # HUD, overlays, camera panel, responsive
├── js/
│   ├── app.js               # bootstrap: camera→gestures→game wiring, loop, input
│   ├── camera.js            # getUserMedia + MediaPipe loading + preview drawing
│   ├── gestures.js          # pure gesture state machine (no MediaPipe)
│   ├── game.js              # phases, fixed-timestep loop, spawning, scoring
│   ├── player.js            # player state machine + physics (shared with solver)
│   ├── generator.js         # template generator + difficulty curve
│   ├── solver.js            # solvability verifier (greedy + BFS)
│   ├── collision.js         # AABB collision (x, y, z)
│   ├── renderer.js          # pseudo-3D canvas renderer
│   ├── ui.js                # DOM screens/HUD/overlays/debug
│   ├── audio.js             # tiny synthesized SFX
│   ├── constants.js         # shared tuning constants
│   └── server.js            # local static dev server (node server.js)
├── assets/
│   ├── vendor/tasks-vision/  # MediaPipe Tasks Vision JS + WASM (Apache-2.0)
│   └── models/              # hand_landmarker.task (Apache-2.0)
├── tests/
│   ├── generator.test.js    # generation, solvability (10k), composition
│   ├── collision.test.js    # AABB rules per obstacle type
│   ├── gestures.test.js     # mapping, debounce, neutral reset, priority
│   ├── game.test.js         # states, scoring, difficulty, survival run
│   └── e2e/
│       └── e2e.browser.mjs  # optional Playwright end-to-end (see Testing)
├── docs/                    # screenshots captured by the E2E run
├── package.json
├── README.md
├── LICENSE
└── .gitignore
```

## Running locally

```bash
cd gesture-runner
npm test          # run the automated test suite (Node >= 18, no dependencies)
node server.js    # -> http://localhost:8000
```

Any static file server works (`python3 -m http.server`, `npx serve`, …).
A server is required: ES modules and camera access need http(s) origins —
`localhost` is a secure context, so everything works out of the box.

## Browser support

- Chrome / Edge 113+, Firefox 115+ (WASM SIMD, `getUserMedia`, ES modules).
- Safari 16.4+ generally works; mobile support is best-effort (see below).
- HTTPS is required for camera access on any non-localhost host.

## Privacy

- The webcam is used **only** for hand-gesture detection.
- All processing happens **locally in your browser** (WebAssembly). Frames are
  never uploaded, recorded, or stored — there is no backend at all.
- The camera is requested only when you press START GAME or CAMERA TEST, and
  is released when you exit to the menu.
- You can revoke access any time via the browser's permission controls.
- Best score and small UI settings live in `localStorage` on your device.

## Testing

```bash
npm test
```

49 tests across four suites: gesture mapping/debounce/neutral-reset, collision
rules per obstacle type, player states (lane clamp, jump physics, slide
timing, no JUMP+SLIDE), scoring, difficulty bounds, spawn/prune, pause/exit,
and — most importantly — the generator: 10,000 accepted sections re-verified
solvable, impossible patterns rejected, fairness spacing invariants, and a
route-driven 100-second live survival run. The full suite runs in ~3 s with
zero npm dependencies (Node's built-in `node:test`).

### Browser end-to-end test (optional)

`tests/e2e/e2e.browser.mjs` drives the real page in headless Chromium with a
virtual webcam: it verifies the camera pipeline (locally vendored MediaPipe
model reports NEUTRAL on a handless fake stream), drives the game through the
real keyboard-input path with a solver bot (proving the spawned stream is
winnable in a real browser), then confirms collision → GAME OVER → restart →
pause/resume → exit-releases-camera. Screenshots it produced live in `docs/`.

```bash
npm i playwright && npx playwright install chromium   # dev-only, not shipped
node tests/e2e/e2e.browser.mjs
```

## Deployment

Static hosting only — no backend, no API keys:

- **Vercel / Netlify:** import the repo, framework preset "Other"/static,
  publish directory = repo root (or run `node server.js` locally; either way
  only static files are served).
- **GitHub Pages:** push the folder and enable Pages (works as-is).

HTTPS is automatic on all of the above, which the camera requires.

## Limitations

- Gesture detection needs reasonable lighting and a framing where raised
  hands are clearly in the upper half of the frame (the camera test screen
  helps you verify).
- "Left/right hand" is decided by which side of the **mirrored preview** the
  hand appears on — natural for a selfie camera.
- Extreme roll/tilt of the camera, multiple people in frame, or very dark
  scenes degrade detection quality (it degrades to "no gesture", never to
  phantom actions).
- Mobile browsers: hand tracking runs, but frame rates and thermals vary;
  the layout stays playable and the pause button stays reachable.
- The keyboard fallback exists for accessibility and testing; leaderboards
  mixing input methods are out of scope.

## License

MIT — see `LICENSE`. MediaPipe Tasks Vision and the hand landmarker model are
Google projects under the Apache 2.0 license, vendored unmodified.
