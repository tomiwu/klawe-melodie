# 0020 Input analysis signals

## Status

Accepted. This decision adds to 0018 and 0019. The rule in 0019 that a teacher cue is not evidence of a learner contact stays in force.

## Decision

Keep one registry of toggleable input signals in `src/signal/input-signals.ts`. Each entry has a key, a step number and a default. Add the next signal as a new entry and a new text in `src/i18n/pl.ts`. The type of the state and the panel follow the registry, so no other code must change.

Step 1 has five signals:

- `midiPhysics`, on by default. The attack time constant of a MIDI contact is `clamp(0.012, 0.060, 0.035 * (1.45 - 0.90 * ((velocity - 1) / 126)))`. When the signal is off, the attack is 0.035 s. A contact also pulls the height of the fingertip to the key surface with a separate weight that reaches 1 when the contact weight reaches 0.25. It releases with the contact weight. A finger that moves down shortly before a note adds a bonus of at most 0.12 to its candidate score. The bonus applies only when the camera frame is within 80 ms of the note onset.
- `anatomicalSpan`, on by default. The largest span of two fingers on one hand comes from the locked hand scan, or from a default adult hand. Non-thumb fingers must keep their order across the keys. Notes that start within 60 ms of each other form a group of up to four notes. The detector solves the group together over the three best candidates of each note. It maximizes the number of matched notes and then the sum of the scores. A note without a feasible finger gets the reason `anatomy`. When the signal is off, each note is assigned alone.
- `bonePerspective`, on by default. For each finger chain, the projected length on the keyboard plane and the locked chain length give an elevation of `sqrt(max(0, L^2 - l^2))`. The lift moves the chain heights toward this elevation. A joint moves by at most 40 mm and stays between 0 and 130 mm. When the signal is off, `lift` is unchanged.
- `scorePrior`, off by default. An upcoming note of the song can add at most 0.05 to the score of the expected finger. The bonus applies only when that finger is already within reach. The margin test uses the scores without the bonus. The bonus can change the order of candidates. It cannot change the result from `ambiguous`, `range`, `busy`, `missing` or `stale` to `matched`. It cannot make a contact point.
- `depthModel`, on by default when `cloud=local`, `cloud=fixture` or `depth=1`. When it is off, the app sends no depth request, drops the current depth data and hides the depth map and the point cloud. When it is on again, the app continues.

Step 2 has four signals. All are on by default. Each one needs a camera frame with a real hand observation. A cue only refines the height, the speed, the presence or the timing of that observation. A cue never makes a hand, a contact or a score for a learner finger.

- `handSilhouette`. The app keeps a reference frame of the empty keyboard. It updates the reference only from camera frames with no hand, and it needs 3 such frames before it is ready. The silhouette is the set of pixels where the luminance and chroma differ from the reference by more than 48. A 3x3 open and a 3x3 close remove noise. A hand with less than 20 percent of its landmarks inside the silhouette is dropped. The step is skipped when the silhouette covers 60 percent of the frame or more.
- `fingertipShadow`. For a fingertip over a white key, the app looks at 6 rings of radius 1 to 6 pixels around the fingertip. The ring with the strongest darkening against the reference gives the gap in mm. There must be a darkening of 0.10 or more, and it must be at least 0.04 stronger than the outer ring. If not, there is no estimate. The estimate is at most 45 mm. `lift` moves the fingertip height toward the estimate with a weight of 0.3.
- `keyShading`. For each key, the app measures the luminance drop against the reference on the far edge and the two side edges of the key. Pixels in the silhouette are skipped. The drop is scaled to a value from 0 to 1. A MIDI contact that already exists gets an attack time that is 0.7 times shorter when the value is 0.5 or more. It gets a release time that is 0.7 times shorter when the value is 0.1 or less. Without a MIDI contact, the value has no effect.
- `opticalFlow`. A Lucas-Kanade tracker with 2 pyramid levels follows the 21 landmarks between two camera frames. The result is a velocity for each landmark. When a hand that was seen in the previous frame is missing, the tracker moves its last landmarks by the flow for at most 2 frames. It needs flow for 70 percent of the landmarks. A hand that was never seen is never made.

Step 3 has two signals. Both are off by default, so the browser sends no network request until a user turns one on. Each one talks to a local helper server (`scripts/local_vision_models.py`, see `docs/local-vision-models.md`) and needs a camera frame with a real hand observation. A result only refines that observation. It never makes a hand, a contact or a score for a learner finger.

- `mirageModel`. The app sends the frame and the keyboard region to `POST /mirage`. The server asks Mirage a fixed piano-only question and keeps only four fields: `hands` (normalized `[x, y, w, h]` boxes with a confidence from 0 to 1), `handCount`, `keyboardOcclusion` and `activeZoneConfidence`. The app uses a result only when it is at most 1.5 s old and `activeZoneConfidence` is 0.5 or more. A box counts only when its confidence is 0.5 or more. A tracked hand with at least half of its landmarks inside a box (with a margin of 0.06) gains `0.1 * confidence` of presence score, up to 1. A tracked hand outside all trusted boxes is dropped. When there is no trusted box, the hands do not change. An empty frame is never changed.
- `wilorModel`. The app sends the frame to `POST /wilor`. The server returns at most 2 hands. Each hand has `handedness`, a confidence and 21 joints in millimeters. The joints use the axes of the sent image: x to the right, y down, z away from the camera. A result is used only when it is at most 1.5 s old and the confidence is 0.5 or more. The hand must match the side of a tracked hand that already has 21 world joints. The pose goes to the hand as a cue with the weight `0.4 * confidence`. `lift` centers both poses on the wrist and moves the world joints toward the pose by this weight. The weight is at most 0.4. When the mean joint distance between the two poses is more than 40 mm, `lift` ignores the pose. A hand without world joints gets no cue.

Each model has a state: `off`, `connecting`, `active` or `offline`. A switch to on sets `connecting` and starts a `GET /health` request. A healthy answer that reports the model as available sets `active`. A failed request, a timeout or an unavailable model sets `offline`. In `offline`, the app tries `/health` again after 3 s, but only when a frame has a hand. The panel shows the state in Polish beside the toggle with `data-signal-status="<key>"`. A switch to off sets `off`, drops the cached result and sends no more requests to this model. The client has one request in flight for each model and a gap of 120 ms between posts. A busy model drops the new frame, so the video loop never waits.

The default address is `http://127.0.0.1:8767`. `?visionUrl=` can change it. The client accepts only `http` or `https` with the host `localhost` or `127.0.0.1`. Any other value gives the default address. The server accepts only loopback hosts. It accepts the origins `localhost`, `127.0.0.1` (any port) and `https://*.github.io`.

The app resets the reference and the tracker when the camera closes or the calibration resets. When a signal is off, the app skips its work and the cue has no effect.

The detector does not read any signal unless the caller gives it a function for the signals. Without that function, all Step 1 algorithms are off.

## Query parameters

Use `?midiPhysics=0|1`, `?anatomicalSpan=0|1`, `?bonePerspective=0|1`, `?scorePrior=0|1`, `?depthModel=0|1`, `?handSilhouette=0|1`, `?fingertipShadow=0|1`, `?keyShading=0|1`, `?opticalFlow=0|1`, `?mirageModel=0|1` and `?wilorModel=0|1` for single signals. Use `?signals=` with a list that is separated by commas. An entry `name` or `+name` turns a signal on, `-name` turns it off, and `panel` opens the panel. A single parameter has priority over the list. `?debug=1` opens the panel.

## Panel

The 3D toolbar has a button for the panel. Each signal has a button with `aria-pressed` and `data-signal="<key>"`. The two Step 3 signals also have a status badge. A change applies to the next frame and the next note.

## Consequences

A teacher cue is a prior for tie-breaks only. The score of a learner finger always needs a camera observation that is in reach of the key.
