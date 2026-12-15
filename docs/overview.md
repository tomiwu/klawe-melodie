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
| `src/songs/` | `Song` type and one module per song. |
| `src/midi/` | Web MIDI interfaces, parse, port choice, output, channel probe state machine, recording format. |
| `src/game/` | Timeline, speed, mode rules (Posłuchaj, Znajdź kolor, Poczekaj na mnie). Pure code. |
| `src/render/` | Canvas 2D drawing of lanes, blocks, target row (pads) and hit line. |
| `src/ui/` | Screens (home, probe, play, done), on-screen keyboard, computer keys, MIDI monitor. |
| `src/audio/` | Web Audio fallback synth. |
| `src/i18n/pl.ts` | All Polish UI strings. |
| `test/fixtures/midi/` | Recorded MIDI sequences (JSON). |
| `e2e/` | Playwright tests with the fake Web MIDI replay harness. |

## Loop

The Sandcastle loop runs on the box (`scripts/start-loop.sh`). State: `/workspace/klawe-melodie-state/`.
