# ADR 0011: Right hand, finger numbers and pad feedback in the 3D play view

Date: 17 December 2026. Status: accepted. It changes the pad place of ADR 0009.

## Context

Issue 43 puts the right hand, the finger numbers and the pad feedback into the full 3D scene of ADR 0008 and ADR 0009.

## Decision

- The hand model is in `src/play3d/hand.ts`. It uses `planHand` positions P1 to P4 (`src/hand/positions.ts`), the pose of `src/hand/motion.ts` and the cue of `src/hand/guide.ts`. `src/hand/scene.ts` and `src/hand/view.ts` are removed, because nothing loads them.
- `createPlayView` steps the pose each frame (at most 100 ms per step) and gives pose and cue to the scene. The cue comes from the app through `main.ts`. The 2D view is not changed.
- The hand has a badge for each finger. The badge of the current finger is large and bright. The bar of the current note shows the same number on its front end, as in 2D. The label moves back to make room.
- MIDI checks the key, not the finger. A wrong key does not change the cue, so the expected key and the expected finger number stay visible. The app never says that it verified the finger.
- The hand does not cast a shadow. A unit test keeps every finger tip and badge behind the hit line in the view of the camera (`sightlineZ`, `hitLineGuard`).
- Pad feedback uses `padEffects` of the 2D view. `paintPad` mixes the 2D colours: pulse, flash on a correct key and red on a wrong key. A frame under the pad is white or red, as the border in 2D. Each pad has its own material. A frame changes colours only.
- The pads are now on the player side of the hit line. Before, they were behind it, and the bar of a sounding note covered them, so no feedback was visible.
- A wrong key moves the bar of the current note along x with `shakeOffset` of the 2D view. One pixel is `SHAKE_UNITS_PER_PX` units.
- Feedback changes colours and positions only. It does not change the timing of notes or the MIDI messages.
- `window.__playHand` and `window.__playPads` give the state to the e2e tests. `window.__playBars` also gives x and the finger number.

## Performance

`e2e/play3d-hand.spec.ts` measures 300 frames with the 3D view on and prints the median and the 95th percentile. The box has software WebGL only, so the numbers are far above a real GPU. The pixel ratio is at most 2. The 60 frames per second target on a MacBook Air M1 is for the owner to check.

## Consequence

- The hand uses a few meshes and no new geometry per frame. A frame changes rotations, positions and colours.
- The look on the Roland setup is for the owner to check (`needs-validation`).
