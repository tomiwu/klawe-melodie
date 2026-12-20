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

The detector does not read any signal unless the caller gives it a function for the signals. Without that function, all Step 1 algorithms are off.

## Query parameters

Use `?midiPhysics=0|1`, `?anatomicalSpan=0|1`, `?bonePerspective=0|1`, `?scorePrior=0|1` and `?depthModel=0|1` for single signals. Use `?signals=` with a list that is separated by commas. An entry `name` or `+name` turns a signal on, `-name` turns it off, and `panel` opens the panel. A single parameter has priority over the list. `?debug=1` opens the panel.

## Panel

The 3D toolbar has a button for the panel. Each signal has a button with `aria-pressed` and `data-signal="<key>"`. A change applies to the next frame and the next note.

## Consequences

A teacher cue is a prior for tie-breaks only. The score of a learner finger always needs a camera observation that is in reach of the key.
