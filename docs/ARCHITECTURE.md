# AIRSTRINGS — Architecture

## Data flow (camera mode)

```
getUserMedia ─► <video> ─► HandTracker (MediaPipe, ≤30 Hz) ─► HandAssociator (ids + One Euro smoothing + dropout hold)
      ─► videoToStage (cover-fit + mirror) ─► GestureEngine (create / stretch / pluck / bend / release)
      ─► events ─► AudioEngine.pluck()  +  StageRenderer.pluck()
                                   └──────► requestAnimationFrame render loop (Canvas 2D)
```
Demo mode swaps the camera for `DemoDirector`, which emits **simulated** hands (flagged `simulated: true`, drawn dashed magenta with a "DEMO MODE" banner). Those hands go through the *same* GestureEngine, so demo plucks are produced by the real crossing logic, not hard-coded sounds. Mouse/touch pointers are treated as one more "fingertip" in the same engine; keyboard keys call `pluckString()` directly.

## Directories

| Path | Responsibility |
|---|---|
| `src/tracking/` | `camera.ts` (MediaStream lifecycle, error classification), `handTracker.ts` (MediaPipe wrapper, lazy-loaded), `handAssociator.ts` (stable hand ids by palm continuity — never by screen side or Left/Right label), `oneEuro.ts`, `transforms.ts` (video↔stage, cover-fit, mirror), `handModel.ts` |
| `src/gestures/` | `stringGeometry.ts` (layout between two palms), `gestureEngine.ts` (all thresholds, cooldowns, hysteresis; pure — time is passed in) |
| `src/audio/` | `karplus.ts` (pure KS renderer), `audioEngine.ts` (Web Audio graph, voices, reverb/echo, limiter), `notes.ts` (scales → MIDI → Hz), `params.ts` (validation/clamping) |
| `src/visuals/` | `renderer.ts` — Canvas 2D drawing and visual-only state (vibration, particles) |
| `src/engine/` | `instrumentController.ts` — owns the rAF loop and wires everything; React only receives ~4 Hz snapshots |
| `src/demo/` | `demoDirector.ts` — 60 s scripted demo, hand synthesis |
| `src/settings/` | validated localStorage persistence |
| `src/components`, `src/pages`, `src/hooks` | React UI |
| `tests/` | Vitest suites |

## Key design decisions

* **Rendering is outside React.** The animation loop reads refs and plain objects; React re-renders only when the throttled snapshot changes.
* **Relative crossings.** Pluck detection measures the fingertip against the *previous* string layout and the current one, so strings that move with the hands cannot "pluck" by themselves.
* **Noise rejection.** Candidate crossing → minimum travel (3 px) → perpendicular speed threshold (stage-heights/s, scaled by the sensitivity slider or calibration) → in-span check (4–96 % along the string) → per-string cooldown (80 ms) → re-arm hysteresis (must move ≥10 px away before the same finger can trigger the same string again). Stale (dropped-out) hands never trigger. Pinching hands never pluck.
* **Instrument lifecycle.** Created when both hands are ≥22 % of stage width apart for ≥200 ms; released below 12 % or when a hand is lost (hysteresis between the two). Sounds already ringing decay naturally; nothing new is triggered.
* **Karplus-Strong.** Each pluck renders (and caches) a buffer with an integer delay-line length, then `playbackRate` corrects to the exact pitch — which also gives sample-accurate live pitch bending. Synth presets (Ambient, Digital) use oscillators. All voices feed a shared bus → body EQ → optional drive → dry / convolution reverb / echo → compressor → master → analyser. Max 24 voices; same-string retriggers damp the older voice.
* **Static hosting.** `base: './'` (relative) so the build works at `https://USER.github.io/ANY-REPO/`. Runtime asset URLs use `document.baseURI`. MediaPipe WASM is copied to `public/wasm` by `scripts/copy-wasm.mjs`; the model is fetched into `public/models` at build time by `scripts/fetch-model.mjs` (runtime fallback to the public Google-hosted model file if absent).
