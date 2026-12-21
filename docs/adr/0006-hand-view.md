# ADR 0006: 3D hand view and finger guide

Date: 16 December 2026. Status: accepted.

## Context

The 3D view of the right hand (issues 34, 39, 40) shows which finger plays. These rules were code comments.

## Decision

- MIDI sends only the key. The app shows a finger but never checks it.
- Position rule: keep the current position when it holds the note. Else take the nearest position that holds it (the lower one on a tie). The first note takes the lowest position. A note that no position holds changes nothing.
- The scene only builds and moves Three.js objects, so tests run it in Node with no WebGL. The renderer is behind a small interface.
- Three.js loads at the first use, so the start bundle stays small. Without WebGL the view stays hidden and the app works.
- The on-screen keyboard is hidden while the 3D view is visible. The saved choice of the user does not change.
- Key and note colours use an unlit material, so light does not change them. The colours equal the on-screen keyboard (`src/notes/colours.ts`).
- The camera fits the keyboard and the colour strips at the front of the keys, also in a wide, low window.

## Consequence

- The 3D view can fail without harm. Tests check scene data, not pixels, except in e2e.
