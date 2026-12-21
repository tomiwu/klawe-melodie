# 0023 Rigid depth correction

This decision replaces the joint correction and surface attachment rules in [0022](0022-live-hand-continuity.md). The capture, age, and visibility rules still apply.

Keep the pose with the depth request. Use the median palm height change to estimate the wrist on its original camera ray. Subtract the wrist position at capture. Do this before the shape fit can move the wrist. A late measurement must not reverse motion that occurred after capture.

Use one translation per hand. Limit the target change from the current offset to 12 mm and the total target to 36 mm. Use the exact response of a critically damped system with a natural angular frequency of 12 radians per second. Keep velocity between updates. Add the same offset to all current joints. This preserves the current bone lengths. It does not repair errors in the camera pose.

Use the full shape fit for scan geometry. Move surface samples with the hand. Do not pull joints to skin samples or to MIDI contacts in the live trace. Keep the key display and note assignment independent of the trace. Use the same motion for the procedural rig and the MANO mesh.
