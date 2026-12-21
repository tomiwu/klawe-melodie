# 0022 Live hand continuity

This decision changes the live display and timing rules in [0021](0021-paired-hands.md).

Use the tracked pose for motion. Do not wait for a depth or vision request. Show landmark points until RGB points are available. Move the last valid RGB patch with its hand. Keep the fitted MANO surface on the same hand when a refresh fails. Clear cached geometry on reset. A palm can enter up to 180 mm in front of the keys. Allow 40 mm more for exit. Hold the last admitted pose for 350 ms and fade it over the next 350 ms.

Use the difference between the paired fit and the pose at capture as the target for each joint. At render time, add a PID correction to the current pose. Integrate in millimeters and seconds. Limit speed and accumulated error. Use the velocity of the correction for damping, so a new target does not cause a derivative spike. Reject captures older than 2200 ms. Measure a stall from the last successful response or the start of the first request. Report HTTP failures separately.

In procedural mode, move each rig joint toward the nearest RGB sample assigned to it. Use the sample offset in the local frame of the joint. Do not move the points with this extra correction. Do not use the display correction to assign MIDI notes.
