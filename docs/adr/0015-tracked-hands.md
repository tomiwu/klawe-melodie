# 0015. Drive two local hand skins from the camera check

Use a separate opt-in for tracking in the perspective view. The camera check and student hands share one paced source and two calibration presses. Keep the existing fingertip data for judgement. Mirror the image and swap labels once. Never persist the stream.

Use the distance between calibration anchors to set the direction and scale. Blend in the measured black-key spacing only if the span differs by at most 1.25 key widths. Keep the residual in the mapping. The depth estimate is deliberately small. The wrist extends toward the player so that the fingers stay below the hit line.

Use the WebXR fallback pair because the original CC0 download did not contain the advertised skeleton. The joints are siblings, not chains. Rotate each bind segment toward its measured direction and move the next joint to its end. Limit each render step and fade toward bind pose after loss. Retain the last horizontal position. Load skins only on demand; a failed load must not stop play.
