# 0017 Hand shape and posture

## Status

Accepted

## Context

After ADR 0016 the tracked hands still looked like clay. The fingers were short, thick and round at the tips. The back of the hand was flat. The fingers went almost straight down from the knuckles, so from the camera they looked like short stubs.

## Decision

We reshape the stock WebXR hand at load time in `src/hands3d/shape.ts`. The GLB files do not change.

- `taper` moves finger vertices toward the bone axis in bind space. The amount grows toward the tip, so the fingers get slimmer and the tips are not bulbous. Only the component across the bone axis changes, so the finger length stays the same. The weights blend the result, so the joints stay smooth.
- `lengthen` makes the proximal phalanges 14 %, the intermediate phalanges 10 % and the distal phalanges 4 % longer for fingers 2 to 5. The palm does not change. It runs after `orient`, so the hand scale and the 5-key span do not change.
- `volume` pushes out the thenar and hypothenar pads, a soft dome on the back of the hand and four low tendon ridges.
- The posture is lower and flatter: the wrist is at 1.08 instead of 1.34, the wrist is 0.1 further back, and the start arch of fingers 2 to 5 is 0.75 instead of 1.25. The arch is only the IK start. The contact correction still moves each pad onto its target.
- The skin gets a generated 128×128 grain texture as a bump map and a roughness map, and darker vertex colors where two finger bones share the weight (the joint creases).

## Consequences

- The contact solver reads the reshaped skin, because the pad vertices are selected after the reshape. The existing tests check that each pad is a rendered skin vertex within 0.02 of its contact.
- A wrist that is further back than 0.1 makes some fingers unreachable in the tests. That is the limit of this posture change.
- The cost is one vertex pass at load and one small texture. There is no post-processing.
