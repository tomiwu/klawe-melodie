# Realistic hands: plan and acceptance tests

Keep the camera, depth model, and hand model local. Use the camera pose for live motion. Do not wait for a depth request to show a hand or for a hand to show a MIDI key press. Hide hands outside the playing zone. Do not assign a score or force contact when the finger is not known.

## Work sequence

1. [#76](https://github.com/tomiwu/klawe-melodie/issues/76) and [#77](https://github.com/tomiwu/klawe-melodie/issues/77): Record each completed request, each refinement publication, and the reason for visibility at each render. Run the same offline test twice. The results must be identical. Allow less than 30 s per session.
2. [#78](https://github.com/tomiwu/klawe-melodie/issues/78): Use 8 to 12 good scan frames per player. Lock the shape, dimensions, and one skin color for both hands. Change the profile only after a new scan. Support more than two hands. Permit no size or color drift during play. Keep the color difference between hands at or below 2 ΔE.
3. [#79](https://github.com/tomiwu/klawe-melodie/issues/79): Fit the MANO mesh to the visible back of the hand across multiple frames. Exclude the keys, depth edges, and hidden surfaces. Finish the scan fit in 4 s or less. The first cloud-to-mesh limits are 6 mm at p50 and 12 mm at p90.
4. [#80](https://github.com/tomiwu/klawe-melodie/issues/80): Use the same 18-parameter controller for the teacher and the player. Use three controls for each of four fingers, four for the thumb, and two for the wrist and palm. Limit joint angles. Keep independent finger spread. Test the thumb when another finger hides it.
5. [#81](https://github.com/tomiwu/klawe-melodie/issues/81): Set skin thickness and lighting. Test soft contact on a known key. Reject penetration of more than 2 mm. Check the visible result on large and small hands.
6. [#82](https://github.com/tomiwu/klawe-melodie/issues/82): Test two players for 5 min on the target CPU. Limit model threads. Stop scan-only models during play. Check that each hand keeps the correct profile and that all final limits pass.

## Final limits

| Measurement | Limit |
| --- | --- |
| Camera / render rate | At least 24 / 30 frames per second |
| Detection of at least one / at least two hands | At least 99% / 92% when the specified hands are in the zone |
| Visible renders with a tracked hand in the zone | At least 99.5% |
| Detection time, p50 / p90 / p99 | At most 20 / 30 / 38 ms |
| Camera arrival time, p50 / p90 | At most 40 / 50 ms |
| Live camera-to-display time | Target 30 to 50 ms; p90 at most 50 ms |
| Depth HTTP time, p50 / p90 | At most 350 / 550 ms |
| WiLoR HTTP time during a scan, p50 | At most 500 ms |
| Wrist step at low motion, RMS / p95 | At most 1.2 / 2.5 mm |
| All 21 landmarks at low motion, RMS / p95 | At most 1.5 / 3 mm |
| Thumb step at low motion, RMS | At most 1.8 mm |
| Tip steps greater than 25 mm, each finger | At most 0.3% of frame pairs |
| MIDI note-on X error, p50 / p90 | At most 4 / 9 mm |
| MIDI note-on 3D error, p50 / p90 | At most 12 / 22 mm |
| First ranked distance for a held note, p50 / p90 | At most 2 / 6 mm |
| Depth calibration error, median | At most 3.5 mm |
| Visible surface distance in each direction, p50 / p90 | At most 5 / 10 mm |
| Total CPU use during play | At most 55%; no connection resets or model timeouts |

## Two-minute calibration test

Fix the camera above the keyboard. Keep all reference tags in view. Connect MIDI. Use the same camera position, lighting, and settings for all four clips.

- **Clip A — 15 s.** Hold both hands still, palms down, 3 to 5 cm above C3 to C5. Spread the fingers slightly. After 10 s, tilt both wrists left and right for 5 s. Check jitter, depth, and color.
- **Clip B — 25 s.** Play C–D–E–F–G–F–E–D–C with the right hand at C4, then the left hand at C3, then both hands. Hold each note for about half a second. Check each finger against MIDI.
- **Clip C — 30 s.** Play a one-octave C major scale up and down twice with each hand. Pass the thumb under the fingers. Then play C, F, and G major triads with both hands. Change chords every 2 s. Check thumb visibility and simultaneous notes.
- **Clip D — 50 s.** Play a melody at normal speed for 15 s. Increase the speed for 5 s. Let a second player with smaller hands play for 20 s. Add one hand from the first player for the last 10 s. Check latency, jumps, and profile separation.

## Run the benchmark

Use `npm run bench:hands -- A.json B.json C.json D.json`. For machine-readable output, use `npm run --silent bench:hands -- --json A.json B.json`. The command reads files in argument order. It does not start a model or change a session.

- The session format stays at version 2. The client records HTTP time through response validation. Each crop retry is a separate request. `pointCount` is the number of valid depth values. The server logs its own processing time. Refinement time includes the queue and ends at publication.
- `inferenceMs` is a start timestamp. `detectMs` is a duration. Do not substitute one for the other. An absent measurement is `N/A` in a table and `null` in JSON. For older sessions, use pose visibility or, if poses are absent, the presence of pads. Do not infer a cause for a hidden hand.
- Compare consecutive tracked camera outputs for the same hand. Skip gaps above 100 ms. For low motion, at least three of the wrist and four knuckles must move no more than 5 mm. Use 22.8 mm per white key. The motion values describe the input to the display filter.
- Apply the session time offset to the camera timestamp. Use the nearest sample within 100 ms of each MIDI note-on. Use the label first, then the selected finger, then the closest 3D tip. A null label excludes the note. Use the same tip for X and 3D error. The reference is the center of the key at rest. MIDI alone does not identify a finger.
- Compare unrounded values to the limits. Use linear interpolation for percentiles. A failed target describes the data, not a command error. Check CPU use, display delay, surface fit, and calibration separately. A session without geometry cannot establish surface accuracy.
