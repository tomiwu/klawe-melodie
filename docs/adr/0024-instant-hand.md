# 0024 Browser-only live hands

## Decision

Use `?hands=procedural&view=matched&latency=fast&room=off` to evaluate the live hand. Fast mode takes precedence over local model and cloud settings. Load the model and the two skins once. Do not use a server to estimate a live pose. Keep the rigid depth correction from ADR 0023 for depth experiments only.

Request 60 frames per second. Record the actual track rate. Transfer a video frame to a dedicated worker. Use a bitmap if the browser cannot transfer a video frame. Keep one active frame and at most one pending frame. Close each replaced frame. Try the GPU delegate first and then the CPU delegate in the worker. If the worker cannot start, report the camera error and keep the keyboard active.

Use each capture identifier once. Estimate the distance to the palm from its measured width and length, calibrated rays and relative landmark depths. Use the existing lift if the measurements do not constrain the distance. Monocular depth is an estimate.

Use six rigid wrist coordinates and 18 articulation coordinates. Each of four fingers has two flexion angles and one spread angle. Couple the distal angle to the middle angle. Give the thumb two base angles and two independent hinge angles. Use the last two coordinates for palm arch and cup. Use the same fixed-length projection and skin for teacher and learner. Only the teacher can use a planned key target.

Present the latest state at display refresh. Limit prediction to 16 ms for translation, 10 ms for rotation, 8 ms for fingers and 4 ms for the thumb. Suppress prediction on reversal or loss. Hide a measured exit at the next refresh. Hold missing evidence for 70 ms and fade for 110 ms. Keep the prepared skins.

Update key state and game state before assignment. Use the original MIDI timestamp for the frame lookup. An unknown finger does not change the key response.

## Measurement

Keep session versions 1 and 2 readable. New fields are optional. Preserve the media timestamp separately. Map worker timestamps to the main clock, then subtract the session origin. Distinguish capture time from video presentation and callback estimates. Count unique observations separately from render submissions. Associate the first submission with its source pose. Read GPU timing only after a query becomes available.

Run `npm run bench:hands -- --json session.json` on a local test session. The two-hand unit benchmark measures the CPU solve, projection and GLB update. It does not measure the camera, GPU or display. Verify physical latency with a separate high-speed camera.
