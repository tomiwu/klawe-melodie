# 0025 Live options and browser depth

## Decision

Show a closed strip of six live options in the 3D play view when the hand is tracked in the browser. Save each option in the URL and in local storage. A URL parameter has priority over a saved value. A saved value has priority over a default.

| Option | URL parameter | Values | Fast default |
| --- | --- | --- | --- |
| Depth source | `depth` | `off`, `local`, `browser`, `wasm` | `off` |
| RGB cloud | `cloud` | `0`, `1` | `1` |
| RGB mesh | `mesh` | `0`, `1` | `0` |
| Cloud filter | `filter` | `0`, `1` | `1` |
| One-Euro filter | `oneEuro` | `0`, `1` | `1` |
| 60 Hz prediction | `predict` | `0`, `1` | `1` |

Outside fast mode, the One-Euro default is `0`. The old `depth=1` and `cloud=local` values are not live options. The parser ignores them.

## Depth

Depth runs after the hand pose. It never blocks the 60 Hz hand loop. The local source uses the existing request to port 8765. The `browser` and `wasm` sources run `onnx-community/depth-anything-v2-small` in a dedicated worker. The `browser` source uses `q4f16` on WebGPU. It uses `q8` on WASM when WebGPU is not available or fails to load. The `wasm` source always uses `q8` on pure CPU WASM. It never reads `navigator.gpu` and never requests the `webgpu` device, because WebGPU can crash the GPU driver on some machines. A change between the two sources closes the worker and starts a new one. The worker loads `@huggingface/transformers` with a dynamic import. The main bundle does not contain the library. The client starts the worker at the first request. The client sends at most one frame in each 85 ms and keeps one frame in flight. The model files come from the model host. This is the only network access of the browser source.

## Cloud filter

The filter keeps a point only if all of these are true:

- The point is more than 5 mm above the keyboard plane from the ArUco registration.
- The depth gradient of the pixel is not more than 6 percent of the depth range. The gradient is a Sobel gradient.
- The pixel is within 6 pixels of the hand mask from the MediaPipe landmarks.

The filter runs after the depth calibration. The calibration needs the keyboard pixels. When no hand is visible, the filtered cloud is empty.

## RGB mesh

The RGB mesh is a triangle surface drawn on the GPU from the depth grid. It loads in the 3D chunk with a dynamic import. The main bundle does not contain it. It works with the local and the browser depth source. It can show alone or together with the cloud and the hands.

- The mesh has one vertex for each 2 pixels of the depth grid. The index buffer joins the vertices in triangles.
- A float texture holds the depth of each pixel along the camera axis and a keep flag. The vertex shader rebuilds the point with the same camera center, rotation, focal length and mirror sign as the cloud. The mesh and the cloud use the same transform, so they align.
- The vertex shader smooths the depth with the 3 by 3 neighbors that are close in depth.
- A vertex is dropped when its depth jumps by more than 4 percent to a neighbor. The fragment shader discards the stretched triangles that touch a dropped vertex.
- When the cloud filter is on, the vertex shader also drops the points that are not more than 5 mm above the keyboard plane. The keep flag carries the hand mask.
- The fragment shader reads the color from the live video texture. It shades the color with the surface normal from the screen-space derivatives.
- The layer frees the geometry and the depth texture when it is hidden or disposed.

## One-Euro and prediction

The One-Euro filter smooths the wrist position and the 18 joint angles. It runs before the motion model. Prediction uses the smoothed pose. The filter restarts when a track restarts or when the option is off. The cutoff grows with the speed, so a fast strike has no added lag.

## Measurement

The worker reports the size of the image that it gave to the detector as `inferenceSize`. The session `imageSize` is the size of the camera video. These two sizes are different. The worker fit uses the display size, then the coded size, then the width and height of the image. It uses the first value that is more than zero.
