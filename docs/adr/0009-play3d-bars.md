# ADR 0009: Bars, hit line and target zone in the 3D play view

Date: 16 December 2026. Status: accepted.

## Context

Issue 42 adds the falling blocks to the 3D play view of ADR 0008. The timing must be the same as in the 2D view.

## Decision

- The bars move along z, from the back of the lanes towards the player. The hit line is at z = -2, on the back part of the keys. The far end of the visible lanes is the camera lane length behind the keyboard.
- `src/play3d/timing.ts` has the timing maths with plain numbers. A note that starts `VISIBLE_SECONDS` from now has its front end at the far end. The front end reaches the hit line at the start time, and a bar is clipped there. A unit test compares the result with `blockRect` of the 2D view.
- The scene reads the same `GameScene` as the 2D view, through `sceneAt` in `createPlayView`. The 3D loop calls `app.frame`, so the song clock is the same. In a waiting mode the song time stops and the front end stays on the hit line.
- `src/play3d/bars.ts` has a fixed pool of 64 bar groups. A frame changes positions, scales and shared materials only. It makes no meshes, geometries or materials. Notes over the pool size are not shown.
- A bar body is a unit rounded box, scaled to width, height and length. The bevel grows with the length. We accept this.
- Bar materials are unlit and shared by colour. Black-key bars are `colourOf` of a black key, and lie a little higher so that they do not cut the bars of the next white lanes.
- The solfege label and the dot of middle C are flat meshes on the top of the bar. Label textures are canvas textures, made once for the normal and the large style. `createPlayScene` takes an optional canvas factory, so tests and Node code make no textures.
- Each key has one pad behind the hit line. A white pad has the sticker colour, a black pad is dark and shorter (`BLACK_PAD_HEIGHT_RATIO` of `layout.ts`). The pad is a child of the key, so it moves with the key.
- The hit line is a white box across all lanes. Its back edge is at the hit line, where the bars end.
- The bars cast shadows on the lanes with the sun light of ADR 0008.
- `window.__playBars()` gives the pitch and the end positions of the visible bars, for the e2e tests.

## Consequence

- The pads show no glow, flash or pulse in 3D yet. The finger badge and the wrong-note shake are also not in 3D.
