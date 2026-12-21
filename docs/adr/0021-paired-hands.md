# 0021 Paired depth and measured hands

## Decision

For live camera input, replace the learner rig in 0019 with measured RGB points and an optional WiLoR MANO surface. Keep teacher cues, fixtures and recorded rig playback separate. Neither depth nor WiLoR delays a MIDI event or supplies evidence for a finger assignment.

Give each depth request an ID. Copy the raster, landmarks, capture time, registration and detector output together before inference. Fit the joints in this frame. Publish the cloud and its joint corrections together. Apply only the corrections to the compatible live hand, with a bounded change between estimates. A slow response can be useful: mark a capture delayed at 500 ms and expire both dynamic layers at 1500 ms from capture. The stable room can outlive them. A failed request starts a three-second backoff. Only a crop response of 400 or 404 selects full frames for the rest of that scan.

Keep one frame in a worker and at most three waiting frames. Drop the oldest waiting frame first. Average consistent static samples, fill occlusions from stable samples and add midpoints only across small depth and color differences. Filter hand samples in joint-local cells. Move the samples with live landmarks and fade a departing hand at its last admitted pose for 220 ms.

Selecting MANO opts in to WiLoR. Send the unmirrored source raster of an anchored pair. Allow 20 seconds for cold inference and 10 seconds for warm inference. A late result can update the profile of the paired player and hand, never the live pose. Fit a similarity to all 21 joints in millimeters. Keep the measured surface closest to the running mean of the shape coefficients, and smooth scale, skin color and surface offset. Bind vertices to nearby hand segments for pose changes between results. Do not generate vertices from a procedural hand or infer a missing hand from MIDI.

Keep frames and profiles in memory. A camera reset invalidates pending work. The optional SHARP and DA3 room builds remain explicit operations; they must not compete continuously with depth and hand inference on CPU.
