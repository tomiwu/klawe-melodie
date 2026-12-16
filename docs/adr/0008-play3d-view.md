# ADR 0008: Full-window 3D play view

Date: 16 December 2026. Status: accepted.

## Context

Issue 41 replaces the 3D band of the hand view (ADR 0006) with one full-window 3D scene. The scene shows a realistic keyboard and the lanes behind it. The blocks and the hands come in later issues.

## Decision

- The scene is on only on the play screen, when "Pokaż ułożenie rąk" is on and WebGL works. Else the 2D stage and the saved keyboard choice stay as before.
- Axes: x along the keyboard (C4 left), y up, z towards the player. One unit is one white key width (`src/hand/layout.ts`).
- The scene code in `src/play3d/` builds Three.js objects only. Tests run it in Node. Glue code in `src/main.ts` makes the renderer, the shadow map and the room environment.
- The camera looks forward and down at a fixed angle. `fitCamera` solves the distance and the target in closed form: all 25 keys fit the width, the front of the keys sits at the bottom, and a fixed length of lane stays in view. It works for landscape and portrait.
- Key and lane geometries and materials are shared. The pixel ratio is at most 2.
- Strips on the white keys use unlit materials and the colours of the on-screen keyboard.
- A pointer or touch on the canvas casts a ray at the keys. The pitch goes through `createKeyboardInput`, so it is the same note on and note off as the on-screen keyboard. A key moves down when the bus has a note on for it, from any input.
- When WebGL is missing, the scene fails, or the context is lost, the stage shows the 2D play view.
- The container `#hand` keeps its data attributes for the finger cue. The cue has no visual until the hands issue.
- `src/hand/scene.ts` and `src/hand/view.ts` are no longer loaded. The next issues reuse the hand model from them.
- The target key has no mark in 3D until the blocks issue.

## Consequence

- Three.js loads only when the option is on, so the start bundle stays small.
- The 3D play screen has no blocks and no hand yet.

## E2E timeout

The 3D scene loads in 3 to 7 seconds on software WebGL. The Playwright `expect` timeout is 20 seconds, so a slow CI runner does not fail the ready checks.

The test timeout is 90 seconds. On software WebGL the 3D tests take 10 to 30 seconds each, and the click test with two screenshots hit the 30 second default on a slow runner.
