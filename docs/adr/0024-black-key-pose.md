# 0024 Fit the camera pose to the black keys

This decision adds a tier to the pose filter in [0018](0018-signal-filtered-tracking.md).

## Context

The tags are on the sloped panel, not on the plane of the keys. A pose from the tags alone has a large pitch error. A tag offset has no pitch, so it cannot correct this error.

## Decision

- `src/camera/key-band.ts` measures the two ends of the black key band at the full image resolution. It finds the point where the contrast between a black key and the adjacent white keys falls to half. It fits one line through each end and rejects keys that a hand hides.
- `src/world/black-keys.ts` uses the tag pose only to select the octave. Groups of six adjacent keys start a homography that grows along the keyboard. The group with the best score identifies all keys. A homography does not use the field of view, so a lens error does not move a match to the adjacent key.
- The front end is the top edge of the black key: `y = 11`, `z = -54.8`. The back end is `y = 5.5`, `z = -136.8`. The contrast ends at the panel, a small distance behind the black key top. This height is a property of the instrument. In two recordings, it put the front edge of the white keys within 2 pixels of the image at 1280 by 720. The fit does not use that edge. Heights of 0 and 11 gave errors of 2.5 to 6.5 pixels.
- A pose from the keys has the tier `keys`, above `aruco2`. It removes a saved tag offset. Taps and stickers do not change it.
- The filter holds a `keys` pose. A change of less than 4 mm and 0.5 degrees has no effect. A larger change needs five observations that agree within 10 mm.
- The fit also runs when hands are visible, and before the first MIDI note.

## Consequences

- The first pose requires at least one tag and six black keys. Without a tag, the sticker and MIDI calibration does not change.
- After a camera move, the pose changes after five scans. If the black keys are then not found, the old pose stays until a reset.
- The camera model keeps a fixed half field of view of 34 degrees. The two recordings fit better with approximately 37 degrees. The remaining error is approximately 2.7 pixels.
