# ADR 0007: Thin browser glue and test hooks

Date: 16 December 2026. Status: accepted.

## Context

Logic must be testable in Node. DOM, canvas, Web MIDI and Web Audio code must stay small.

## Decision

- Pure modules know no DOM. They use small interfaces (`CanvasLike`, `MidiAccessLike`, audio and renderer interfaces). `src/main.ts` casts the real browser objects to these interfaces.
- The frame loop sets the canvas backing size only when it changes, because setting it clears the canvas.
- The value text of a slider follows the thumb while it moves. The app learns the value when the user lets go, so a redraw never cuts the drag.
- The canvas draws the target row first. A block stops at the hit line, so it never covers the line or the pads. Only the part above the hit line is drawn.
- When Web MIDI access fails, the app ignores the error. The home screen keeps showing "no keyboard".
- Tests read app state through hidden DOM attributes (test hooks): note index, note count, hand view state, bus notes.
- Test values that look like secrets are built from parts, so no secret scanner sees a token shape.
- The hit-line e2e test allows one frame of movement (about 2.7 px: 680 px in 4 s at 16 ms per frame).

## Consequence

- Coverage and the CRAP gate apply to the pure code. `src/main.ts` is excluded and kept thin.
