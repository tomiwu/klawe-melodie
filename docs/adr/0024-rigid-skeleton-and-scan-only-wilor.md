# 0024 Rigid skeleton, scan-only WiLoR, and bounded depth

This decision replaces the bone perspective rule in [0020](0020-input-analysis-signals.md). The depth correction in [0023](0023-rigid-depth-bias.md) still applies.

## Rigid hand

MediaPipe world landmarks keep a stable palm length, but the per-joint back-projection onto a horizontal plane did not. At a shallow camera angle the wrist-to-middle-knuckle length changed between 43 mm and 348 mm. `lift` now places one root and builds the hand with forward kinematics.

- Take the unit direction of each bone from the world landmarks. Rotate it with the full camera angles. Multiply it by a fixed bone length.
- Use the locked scan for the lengths. Split each finger length with fixed fractions (0.45, 0.29, 0.26). Give each wrist bone a fixed fraction of the palm length. Without a scan, use the lengths of the current world landmarks.
- Find the root distance from the image spans of the palm and the rigid skeleton, then refine it with the pinhole projection. Keep the root on its camera ray.
- A smoother can move the root along its ray by the offset that puts the lowest fingertip on the keys. The rate is 0.02 per frame and the limit is 40 mm. Without a smoother, there is no offset.
- A fingertip height cue moves the whole hand along its ray. It no longer changes single fingertips, because that would change bone lengths.
- Without world landmarks or a usable palm, put each joint on the key plane.

The MANO mesh uses the same rule. `deform` builds its bones from the wrist with the rest bone lengths, multiplied by the fitted scale. The target joints give only the directions.

## Scan

A scan does not lock without a profile. It keeps collecting samples until at least 3 valid samples exist for a hand. The lower bounds for the palm width, the palm length and the finger length are lower. The locked profile and the skin tone are saved in `localStorage`, and a re-scan removes them. The scan works without `localStorage`.

## WiLoR

WiLoR (`:8767`) takes about 3.9 s per frame on a CPU and slowed the depth server (`:8765`). With local depth, WiLoR is only used for the delayed MANO measurement. The refinement queue now sends a frame only while the hand scan is active or until every MANO profile has 4 measurements. A re-scan clears the profiles and starts the measurements again.

## Depth

- The environment cloud makes the hand mask 6 pixels larger before it updates the static background. A stable background pixel is removed when a live channel differs by more than 24.
- A depth cloud is valid for 550 ms.
- The plane calibration weights each sample by the vertical part of its ray. It accepts a fit when the median error is below 15 mm. It then tries the samples within 15 mm, and last accepts a fit below 2.5 key widths.
- A crop calibrates its own gain and bias. It uses the previous values only when the crop holds fewer than 5 anchors.
- The default half field of view is 35.2 degrees.
- `scripts/local_depth.py` limits the longest model side to `--max-side` (default 252, a multiple of 14) and does not enlarge small inputs. `GET /health` returns the limit.
