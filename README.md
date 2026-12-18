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
- **3D play view.** A full-window 3D keyboard shows the lanes, the bars, a hand with finger numbers, and pad feedback.
- **Fingering methods.** Choose one hand with look-ahead, two hands in turn, or no fingering.
- **Camera finger check.** The laptop camera checks the fingers at each note. The check is light enough for low-power devices.
- **Christmas tree lights.** An optional link sends each piano note to an LED Christmas tree on the home network ([xmas-tree-leds](https://github.com/tomiwu/xmas-tree-leds)).
- **Play without a MIDI keyboard.** Use the on-screen keyboard or a two-octave computer keyboard layout (C4 to C6).
- **Songs as JSON files.** Add a song without a code change.
- **Hidden MIDI monitor.** Record the MIDI input and export it as JSON.

## 3D hands and ArUco keyboard tracking (active PR #61)

Current work on branch `astra/3d-hands` (pull request #61, open for review and not on `main` yet) adds two camera-driven features:

- **Rigged 3D anatomical hands.** Skinned GLB hand meshes with anatomical joint limits replace the simple placeholder hand and move over the 3D keys during play (shown in the hero image above).
- **Continuous ArUco `4x4_50` keyboard tracking.** Two printed ArUco markers on the keyboard let the camera estimate the full 3D keyboard pose in real time, with a 3D World View that displays the camera frustum, visible keys, and reprojection error.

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

The project went from an empty repository to the 3D view in four days (14 to 17 December 2026), with rigged 3D hands and ArUco tracking added on 18 December in PR #61. Each change was one GitHub issue, built by an automated agent loop, and merged only when all CI gates were green.

1. **Plan first (14 Dec).** The PRD fixed the hardware, the seven note colours, the three modes, and the song list. The ADRs fixed the stack: Vite, TypeScript, Canvas 2D, and Web MIDI.
2. **Core loop (14 Dec).** MIDI connection, the falling-blocks renderer, a recorded-MIDI replay harness for smoke tests, the home screen, and the three modes.
3. **Content as data (14 to 16 Dec).** Six carols as song data. Later, songs became JSON files that load without a code change.
4. **Timing and feel (15 Dec).** A visible hit line: a block reaches its pad at the moment its note sounds.
5. **3D view (16 to 17 Dec).** An optional 3D hand view grew into a full-window 3D keyboard with bars, finger numbers, and pad feedback. A performance check keeps it fast on the target laptop.
6. **Fingers and the real world (17 to 18 Dec).** Fingering methods, the camera finger check, and the link to the LED Christmas tree landed on `main`. Rigged 3D hands and ArUco `4x4_50` continuous pose tracking are in review on PR #61.

```mermaid
flowchart LR
  K["MIDI keyboard"] -- "Web MIDI in" --> M["MIDI layer"]
  C["Computer keyboard / on-screen keys"] --> M
  S["songs/*.json"] --> G["Game engine: modes, timing, fingering"]
  M --> G
  G --> R2["Canvas 2D blocks"]
  G --> R3["3D play view (three.js + 3D hands)"]
  G -- "MIDI out / Web Audio" --> K
  CAM["Laptop camera"] --> FC["Finger check + ArUco pose"] --> G
  G -- "note command over HTTP" --> T["LED Christmas tree"]
```

## Documentation

| Document | Content |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | Product requirements, colours, modes, songs |
| [docs/adr/](docs/adr/) | Architecture decisions (stack, MIDI, timing, 3D view, camera, tree) |
| [docs/song-sources.md](docs/song-sources.md) | Sources of the carol melodies |

## Licence

MIT. See [LICENSE](LICENSE).
