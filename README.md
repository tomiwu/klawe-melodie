# Klawe Melodie

[![Live demo](https://img.shields.io/badge/demo-GitHub%20Pages-2ea44f)](https://tomiwu.github.io/klawe-melodie/)
![TypeScript](https://img.shields.io/badge/TypeScript-Vite-3178c6)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

Klawe Melodie is a browser app that teaches piano songs to beginners who cannot read music. It shows each note as a falling block in the colour of a sticker on the piano key. It connects to a MIDI keyboard with Web MIDI and runs from GitHub Pages with no install and no account.

The first song set is six traditional Christmas carols.

![3D play view with rigged anatomical hands, coloured key stickers, falling blocks, and finger guide](docs/media/hands-after-play.png)

**[Open the live demo](https://tomiwu.github.io/klawe-melodie/)**

## Key features

- **Web MIDI input and output.** The app finds the keyboard and has a MIDI channel probe screen.
- **Three play modes:**
  - **Listen:** the keyboard plays the melody through MIDI out. The blocks fall in sync. If MIDI out is not available, Web Audio plays the melody.
  - **Find the colour:** any key of the correct colour, in any octave, is correct.
  - **Wait for me:** only the exact key is correct. The music waits. This is the default mode.
- **Falling blocks with fixed note colours.** A hit line shows when each note sounds.
- **3D play view (default).** A full-window 3D keyboard shows the lanes, the bars, teacher ghost hands, pad feedback, and selectable camera viewpoints (overhead default view, front view, point cloud view, or free camera orbit). A 2D Canvas view stays available as a fallback when turned off or when WebGL is not available.
- **Tracked 3D hands and camera setup.** When a camera is available, the app shows an optional camera-setup step at the start of play and tracks both hands in 3D over the keys. If you skip setup or deny camera access, play continues with MIDI, computer keys, or on-screen keys.
- **Fingering methods.** Choose one hand with look-ahead, two hands in turn, or no fingering.
- **Camera finger check.** The laptop camera checks the fingers at each note. The check is light enough for low-power devices.
- **Christmas tree lights.** An optional link sends each piano note to an LED Christmas tree on the home network ([xmas-tree-leds](https://github.com/tomiwu/xmas-tree-leds)).
- **Play without a MIDI keyboard.** Use the on-screen keyboard or a two-octave computer keyboard layout (C4 to C6).
- **Songs as JSON files.** Add a song without a code change.
- **Hidden MIDI monitor.** Record the MIDI input and export it as JSON.

## 3D hands, depth point cloud, and ArUco keyboard tracking

The default 3D view combines camera tracking, local depth estimation, and MIDI input:

- **Realistic 3D hands and hand scan lock.** One 18-channel controller drives both teacher and learner hands over the 3D keys, with realistic skin shading, palm colour sampling from video, and closed tapered wrists. An initial hand scan locks hand proportions and harmonized skin tone per player, with a manual re-scan button and status pill in the 3D view. Playing-zone visibility gating keeps off-keyboard hands hidden without flicker.
- **Local depth point cloud and 3D room completion.** A local Depth Anything V2 Small model builds a 3D RGB point cloud around the keyboard, retains static room points for fast 3D room completion, and fits hand scale and finger pose to the calibrated cloud. A depth and ROI preview toggle sits in the 3D view, and a separate debug depth map is available with `?debug=1`.
- **Continuous ArUco `4x4_50` keyboard tracking and input analysis signals.** Two printed ArUco markers on the keyboard let the camera estimate the full 3D keyboard pose from any camera viewpoint. Confidence-tiered pose filtering, MIDI fusion, and toggleable input analysis signals (`midiPhysics`, `anatomicalSpan`, `bonePerspective`, `scorePrior`, `depthModel`, `handSilhouette`, `fingertipShadow`, `keyShading`, and `opticalFlow`) reduce pose jitter and hand flicker. A 3D World View shows the camera frustum, visible keys, and reprojection error.
- **Viewpoints and sync tools.** Switch between 3D viewpoints (overhead default, front view with upright falling blocks behind the keyboard, point cloud view, or free camera orbit), view MIDI-camera sync status, and optionally record a second camera angle or run deterministic 3D replay verification.

![3D World View showing the camera frustum, ArUco 4x4_50 markers, and tracked keyboard pose](docs/media/aruco-world-view.png)

## Quick start

You need Node.js 26 or later and Chrome or Edge (Safari has no Web MIDI).

```sh
npm ci
npm run dev
```

Checks:

```sh
npm test
npm run test:e2e
```

Add a song: put one JSON file in `public/songs/` and add one line to `public/songs/index.json`. See [ADR 0004](docs/adr/0004-song-json-files.md).

## How it was built

The project went from an empty repository to the 3D view in four days (14 to 17 December 2026), added default 3D tracked hands and signal-filtered ArUco tracking between 18 and 20 December (PR #61 and PR #66), and added realistic depth-calibrated 3D hands, local depth point clouds, and toggleable input signals on 21 December (PR #67, PR #72, and PR #74). Each change was one GitHub issue, built by an automated agent loop, and merged only when all CI gates were green.

1. **Plan first (14 Dec).** The PRD fixed the hardware, the seven note colours, the three modes, and the song list. The ADRs fixed the stack: Vite, TypeScript, Canvas 2D, and Web MIDI.
2. **Core loop (14 Dec).** MIDI connection, the falling-blocks renderer, a recorded-MIDI replay harness for smoke tests, the home screen, and the three modes.
3. **Content as data (14 to 16 Dec).** Six carols as song data. Later, songs became JSON files that load without a code change.
4. **Timing and feel (15 Dec).** A visible hit line: a block reaches its pad at the moment its note sounds.
5. **3D view (16 to 17 Dec).** An optional 3D hand view grew into a full-window 3D keyboard with bars, finger numbers, and pad feedback. A performance check keeps it fast on the target laptop.
6. **Fingers and the real world (17 Dec).** Fingering methods, the camera finger check, and the link to the LED Christmas tree landed on `main`.
7. **Default 3D tracked hands and signal-filtered tracking (18 to 20 Dec).** PR #61 made the 3D view with tracked hands and optional camera setup the default view. PR #66 merged signal-filtered ArUco `4x4_50` pose tracking with MIDI fusion, a learned 3D hand pose residual model, improved skin and thumb kinematics, selectable 3D viewpoints, and MIDI-camera sync status.
8. **Depth-calibrated 3D hands and input signals (21 Dec).** PR #67 unified teacher and learner hand control with realistic skin, initial hand scan sizing, upright front-view bars, and a local Depth Anything V2 Small point cloud. PR #72 added toggleable input analysis signals, static environment retention with fast 3D room completion, and depth-cloud hand fitting. PR #74 added playing-zone hand visibility gating, locked per-player scan profiles with a re-scan button, and an in-view depth and ROI preview toggle.

```mermaid
flowchart LR
  K["MIDI keyboard"] -- "Web MIDI in" --> M["MIDI layer"]
  C["Computer keyboard / on-screen keys"] --> M
  S["songs/*.json"] --> G["Game engine: modes, timing, fingering"]
  M --> G
  G --> R2["Canvas 2D blocks (fallback)"]
  G --> R3["3D play view (default: three.js + tracked 3D hands + depth point cloud)"]
  G -- "MIDI out / Web Audio" --> K
  CAM["Laptop camera"] --> FC["ArUco pose + depth cloud + input signals + MIDI fusion"] --> G
  G -- "note command over HTTP" --> T["LED Christmas tree"]
```

## Documentation

| Document | Content |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | Product requirements, colours, modes, songs |
| [docs/adr/](docs/adr/) | Architecture decisions (stack, MIDI, timing, 3D view, camera, tracked hands, depth cloud, input signals, tree) |
| [docs/song-sources.md](docs/song-sources.md) | Sources of the carol melodies |

## Licence

MIT. See [LICENSE](LICENSE).
