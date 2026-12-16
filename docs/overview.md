# Overview

## Data flow

```
Roland keys -> USB MIDI -> Web MIDI input -> midi/parse -> game/mode rules -> game state
game state + clock -> render/blocks (Canvas 2D) and ui/keyboard (on-screen keyboard)
game/mode "Posłuchaj" -> midi/output -> Web MIDI output -> Roland sound
                       (no output: audio/synth with Web Audio)
```

## Planned source layout

| Path | Content |
| --- | --- |
| `src/main.ts` | Thin entry. Wires the browser objects to the modules. Excluded from the CRAP gate. |
| `src/notes/` | Note names, solfege, sticker colours, black-key test. |
| `src/songs/` | `Song` type, JSON parser, loader and validation. |
| `public/songs/` | One JSON file per song and `index.json` (menu order). See ADR 0004. |
| `src/midi/` | Web MIDI interfaces, parse, port choice, output, channel probe state machine, recording format. |
| `src/game/` | Timeline, speed, mode rules (Posłuchaj, Znajdź kolor, Poczekaj na mnie). Pure code. |
| `src/render/` | Canvas 2D drawing of lanes, blocks, target row (pads) and hit line. |
| `src/ui/` | Screens (home, probe, play, done), on-screen keyboard, computer keys, MIDI monitor. |
| `src/hand/` | Optional 3D view of the right hand (issue 34). Pure parts: positions P1 to P4, the finger of each note, the key layout, the motion. `scene.ts` builds the Three.js objects and runs in Node. `view.ts` is the frame loop with a renderer behind a small interface. Three.js loads lazily, only when the option "Pokaż ułożenie rąk" is on. |
| `src/audio/` | Web Audio fallback synth. |
| `src/i18n/pl.ts` | All Polish UI strings. |
| `test/fixtures/midi/` | Recorded MIDI sequences (JSON). |
| `e2e/` | Playwright tests with the fake Web MIDI replay harness. |

## Add a carol

No code change is necessary (ADR 0004).

1. Make `public/songs/<id>.json`. The id uses small ASCII letters, digits and hyphens, for example `cicha-noc`.
2. Write the fields `id`, `title`, `bpm`, `beatsPerBar` and `steps`. A step is `[pitch, length]`: the MIDI note (60 = middle C, range 60 to 84) and the length in beats. The pitch `-1` is a rest.
3. Add the id to `public/songs/index.json`. The order of this list is the order of the menu.

```json
{
  "id": "cicha-noc",
  "title": "Cicha noc",
  "bpm": 80,
  "beatsPerBar": 3,
  "steps": [[67, 1.5], [69, 0.5], [67, 1], [64, 3]]
}
```

The app skips a song with an error (bad JSON, missing field, notes out of range, duplicate id). The error is in the browser console. The other songs stay in the menu.

## Loop

The Sandcastle loop runs on the box (`scripts/start-loop.sh`). State: `/workspace/klawe-melodie-state/`.
