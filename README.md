# AIRSTRINGS — *Play the Invisible.*

A browser-based virtual string instrument you play with your hands. Spread both palms to stretch glowing strings between them, flick a fingertip across a string, and hear real synthesized notes. Everything — hand tracking and audio — runs locally in the browser. Static site, no backend, no API keys.

> Screenshots: add your own to `docs/screenshots/` (placeholders: `landing.png`, `workspace.png`, `performance.png`).

## Features
* Two-hand tracking (MediaPipe Hand Landmarker, 21 landmarks/hand), One Euro smoothing, dropout handling
* Dynamic strings (4 / 6 / 8 / 12) that follow, stretch and rotate with your palms
* Gesture engine: create, stretch, pluck (velocity + cooldown + hysteresis), pitch bend (pinch), release
* Karplus-Strong plucked-string synthesis + synth voices; 6 presets (Acoustic, Electric, Soft Harp, Classical, Ambient Synth, Digital Pluck); polyphonic, limited, with reverb/echo/tuning/octave/scales (Chromatic, Major, Minor, Pentatonic, Blues)
* **Demo Mode** (60 s guided, clearly labelled simulated hands) · mouse / touch / keyboard fallback
* Landing page, workspace, sound/tracking/visual settings, 7-step tutorial, fullscreen Performance mode
* Privacy-first: no uploads, no recording; stream released on stop

## Tech stack
React 18 · TypeScript · Vite · MediaPipe Tasks Vision · Web Audio API · Canvas 2D · Vitest · React Testing Library · ESLint · GitHub Actions / Pages.

## Prerequisites
Node.js 20+ (developed on 22) and npm. A modern Chromium-based browser, Firefox or Safari. Internet access once, to install packages and download the hand model.

## Installation & local development
```bash
npm ci                 # or: npm install
npm run fetch-model    # downloads public/models/hand_landmarker.task (needs internet once)
npm run dev            # http://localhost:5173  (copies MediaPipe WASM automatically)
```
If you skip `fetch-model`, the app falls back to downloading the same public model file at runtime (download only; frames are never uploaded). Fully offline use requires the file in `public/models/`.

## Scripts
| Command | Purpose |
|---|---|
| `npm run dev` | dev server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript |
| `npm run test` | Vitest |
| `npm run build` | typecheck + production build to `dist/` |
| `npm run preview` | serve `dist/` (http://localhost:4173) |
| `npm run check` | lint + typecheck + test + build |

## Project layout
`src/tracking` camera & MediaPipe · `src/gestures` geometry & gesture engine · `src/audio` synthesis · `src/visuals` canvas renderer · `src/engine` controller (loop/wiring) · `src/demo` demo director · `src/settings` persistence · `src/components`, `src/pages`, `src/hooks` UI · `tests/` · `docs/`. Details in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## How to play
See [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md). In short: Start camera → show both hands → spread → flick fingertips across strings. Keyboard: `A S D F G H J K`.

## Webcam permissions
The browser asks when you press **Start camera**. A secure context (HTTPS or localhost) is required — GitHub Pages is HTTPS. If denied, allow the camera in the site settings and press **Try again**, or use Demo/mouse/keyboard.

## Gesture controls
Spread = create · apart/together = stretch · move = reposition · fast fingertip crossing = pluck · pinch + pull = bend · hands together or out of view = release. Tune with **Gesture sensitivity** or **Calibrate plucking**.

## Troubleshooting
* *No sound:* click/press a key first (autoplay policy), check Mute/volume.
* *Notes missed or accidental:* adjust gesture sensitivity / calibrate; improve lighting.
* *Model could not be loaded:* run `npm run fetch-model`; check network/firewall.
* *Blank page when opening `dist/index.html` directly:* serve it (`npm run preview`).
* More in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## GitHub Pages deployment
Short version: push to `main`, set **Settings → Pages → Source → GitHub Actions**, wait for the workflow, open `https://USERNAME.github.io/REPOSITORY/`. The relative base path (`./`) works under any repository name. Full steps: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Privacy
Hand tracking runs on-device. No video is recorded, no frames or landmarks are transmitted, and no analytics are included. Only preferences (volume, instrument, …) are stored in `localStorage`. The camera is released when stopped or when the page closes.

## Performance
Tracking is capped (30 / 24 / 15 Hz by quality level); rendering uses one canvas and `requestAnimationFrame`; React receives ~4 Hz snapshots. An FPS / tracking-time / voice counter is shown on the stage. ~30 fps is the aim on ordinary laptops but is not guaranteed on every device; use **Balanced/Low** quality on slower machines.

## Verification status (honest report)
Run in the build environment: `npm run lint`, `npm run typecheck`, `npm run test` (Vitest — see `docs/QA-CHECKLIST.md`), `npm run build`, plus a headless-Chromium smoke test of Demo Mode, keyboard, mouse, camera-permission flow (Chromium's fake camera), mobile layout and sub-path hosting.
**Not verified:** real MediaPipe tracking with real hands (the model file couldn't be downloaded in the sandbox), real audio listening quality, Safari/Firefox, real phones, and the actual GitHub Pages deployment. Please run the manual checklist before presenting.

## Known limitations
Tracking quality depends on light/camera; no latency compensation; presets are synthesized approximations; one-handed play is limited to keyboard/pointer; mobile camera support varies.

## Roadmap
MIDI output · chord & arpeggio modes · song-learning mode · custom gesture mapping · recording/exporting audio (user-initiated) · accessibility studies with real users.

## License
MIT (see `LICENSE`). Third-party: MediaPipe (Apache-2.0), Sora font (OFL).
