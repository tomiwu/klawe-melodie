# 0019 Hand control and local depth

## Status

Accepted. This decision replaces the rule for unmatched notes in 0018.

## Decision

Use `pitchMm` in `src/world/keys.ts` for all world coordinates. Keep the 22.8 mm model pitch. This is not a new measurement of the instrument. To import dimensions that use the old 23.5 mm pitch, multiply those dimensions by `pitchMm / 23.5` once. Do not scale camera poses that already use the app coordinates.

Keep the registered camera pose fixed after calibration when play starts. Reset the detector for a new game. The view camera can move independently. In the front view, put the bars and the hit line on an upright plane behind the back edge of the keyboard. Keep them above the keys in the image. Hide the horizontal lanes and keep the key indicators. Restore the horizontal track for the other views.

Show both hands open for 2.2 seconds after camera setup. Use the median of at least six valid MediaPipe world samples per hand. Measure the span from the index knuckle to the little finger knuckle, the distance from the wrist to the middle knuckle, and the lengths of the five finger chains. Keep the ratios of the model segments. Lock the dimensions at the end of the scan or when play starts. Use the fixed default model if the scan has too few samples. A chord must not change bone lengths.

Use the same skin and controller for teacher cues and learner observations. The controller has six wrist channels, four pairs of bend and spread channels, three thumb channels and one palm arch channel. Use coupled finger joints and refine the pose with pad inverse kinematics. Close the short wrist with tapered rings and a rounded tip. Use video palm colors for the learner and a translucent skin with number labels for the teacher.

Use a 40 ms time constant for slow hand motion. This does not include capture, inference or display time. Apply MIDI to the key immediately. Require a finger assignment for contact and finger feedback. A teacher cue is not evidence of a learner contact.

## Local depth

For a repeatable view, open `?hands=fixture&still&cloud=fixture` with the 3D hand view on. This mode projects the key surfaces and posed skin into a synthetic color and inverse depth frame. It does not use a recording or run the model.

## Debug depth map

Use `?debug=1&hands=fixture&still&cloud=fixture&depth=1` to show both layers. Omit `cloud=fixture` to start with only the map. Omit `depth=1` to start with the map off. Only `debug=1` enables the map button. The two buttons change visibility independently.

The inset shows relative inverse depth, not camera distance in millimeters or a rendering of the points. The scale runs from violet (far) to yellow (near) across the finite range of each frame. The example uses a fixed crop of the player view with both hands. It shows the output of Depth Anything V2 Small on that rendered image, not a live estimate of the orbit view. The file contains one byte per sample after linear normalization. To rebuild it, run the viewpoint test, then run `python3 -B scripts/depth_fixture.py --model /path/to/model.onnx test-results/play3d-viewpoints-*/viewpoint-player.png`.

## Live inference

For live depth, install `numpy`, `opencv-python` and `onnxruntime` in a local Python environment. Run `python3 scripts/local_depth.py --model /path/to/model.onnx` with the Depth Anything V2 Small model. Open the app on `localhost` or `127.0.0.1` with `?cloud=local`. Enable the camera and 3D hand view. Register the keyboard. The point button controls visibility only. Stop the local server after use.

Use `?debug=1&cloud=local&depth=1` to inspect the model output before keyboard registration or when the point fit fails. The map and cloud share one inference request. Hide the live map samples after 1.5 seconds without a new frame. Debug mode alone does not send video to the local service.

Only this opt-in mode sends mirrored 259 × 147 RGBA frames or crops of these frames to the loopback service. It keeps one request in flight. It does not save frames. The service returns little-endian float32 relative inverse depth. Use the median slope and offset from projected key surfaces to estimate optical depth. Reject an invalid fit. Project each sample along its camera ray into keyboard coordinates in millimeters. X increases with pitch, Y points up and Z points toward the player. The white key front edge is at Z = 0.

Use a bounded surface height correction along each landmark ray. After 150 ms, accept a correction only if the landmark still projects near its position in the source frame. Discard the cloud after 500 ms or on a camera change. Continue without depth if the model is unavailable. Monocular depth does not give a measured vertical distance. Occlusion and a view with little change in optical depth can make the scale unreliable. The point map does not assign fingers or change MIDI.

## Adaptive refresh

Use `depthRefresh=auto` by default. Start with full frames at a minimum interval of 180 ms. Wait until at least one quarter of the visible samples have stable positions and colors for three frames. Start again if the camera moves. Use `depthRefresh=full` to keep the full frame interval.

After the scan, include the hands, wrists and changes in brightness in one crop. Static keys do not trigger a scan. MIDI controls the key animation. Request a crop at intervals of at least 60 ms. Use a full frame if the crop exceeds 75% of the image, after five seconds of activity or after 1.5 seconds at rest. The camera and the model can limit the actual rate.

Send the crop dimensions in `/depth?width=W&height=H`. If the service rejects the crop, retry with a full frame and keep the full frame interval. Match the scale and offset of the crop to the previous depth map at the border. Exclude hand samples from this fit. Use the last full frame calibration to project only the crop. Replace the live points and keep the learned background. The debug map shows the crop boundary. The example map uses a fixed boundary for the two rendered hands.
