# 0018 Signal-filtered tracking

## Status

Accepted

## Context

The camera and the MIDI keyboard give a noisy signal. A single bad frame moved the keyboard pose, a hand that left the camera view for one frame blinked out, and a finger jumped onto the key when a note started.

## Decision

- `src/world/pose-filter.ts` ranks each pose by confidence: `aruco2` (two or more tags), `aruco1` (one tag) and `stickers`. A locked `aruco2` pose is never replaced by a lower tier. A pose in the deadband (under 1 mm and 0.2 degrees) does not change the camera. A shift up to 25 mm and 4 degrees goes through a low-pass blend with alpha 0.25. A bigger jump needs five observations of the same tier that agree within 10 mm. A higher tier replaces a lower tier at once.
- `smoothPose` in `src/world/solver.ts` clamps each step to 3 mm and 1 degree. It never snaps.
- `src/signal/one-euro.ts` and `src/signal/hand-filter.ts` clamp the step of each joint and fingertip, then apply a One-Euro filter. A hand that drops out keeps its last pose at full visibility for 250 ms. It then fades to zero in the next 250 ms. `history()` in `src/tracking/detection.ts` marks a missing hand as `stale` also when the other hand is visible.
- `src/signal/midi-fusion.ts` keeps a press envelope for each finger. The attack time constant is 35 ms and the release time constant is 90 ms. The fingertip target moves from the camera target to the key contact point with the envelope weight. A held note without a matched finger takes the nearest free fingertip within 0.85 key widths.
- `src/signal/pipeline.ts` joins the two in the render loop. `window.__replay3d` (`src/play3d/replay3d.ts`) feeds recorded session entries through the same path and presses the 3D keys.

## Consequences

- A camera that really moves by more than 25 mm needs five agreeing frames before the pose follows.
- A locked `aruco2` pose does not follow stickers. A reset of the offset unlocks it.
- The rig fits the hand on each render frame while a fusion is active, not only on each camera frame.
