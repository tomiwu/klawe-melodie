# Local vision models

The app can use two optional helper models on your own computer: Mirage and WiLoR-mini. Both run in a small local server. No camera frame leaves your computer.

## Requirements

- A CPU with a compatible PyTorch build for WiLoR-mini, or an Apple Silicon Mac for MPS. Mirage has separate hardware requirements.
- Python 3.10 or newer.
- The app must run on `localhost`, `127.0.0.1` or `https://<name>.github.io`.

## Install Mirage

1. Install Cactus-Compute and the `mirage-lens` command. Use the installation guide of Cactus-Compute.
2. Download the Mirage weights with the same guide.
3. Make sure that `mirage-lens` is in your `PATH`.

The server calls `mirage-lens` with the template `mirage-lens --image {image} --prompt {task} --format json`. The server replaces `{image}` with a PNG file of the keyboard crop. It replaces `{task}` with a fixed piano-only question. If your version of `mirage-lens` uses other options, change the template with `--mirage-command`. The command must print one JSON object on standard output.

Mirage answers only about the piano. The server keeps four fields and drops all other text: `hands`, `handCount`, `keyboardOcclusion` and `activeZoneConfidence`.

## Install WiLoR-mini

1. Create a virtual environment: `python3 -m venv .venv-vision`.
2. Activate it: `source .venv-vision/bin/activate`.
3. Install the package from [WiLoR-mini](https://github.com/warmshao/WiLoR-mini): `pip install git+https://github.com/warmshao/WiLoR-mini.git`.

The package downloads its weights on the first run. Both `scripts/local_vision_models.py` and `scripts/local_room3d.py` accept `--device auto|cpu|mps`. The default is `auto`. Only Apple Silicon with an available MPS backend can use `mps`. On Intel Macs the servers select CPU without probing MPS. On macOS use a SHARP CLI that supports `predict --device`.

Each hand has a side from `is_right`, a confidence (0.6 if absent), 21 joints and 778 vertices in millimeters, 1538 triangle index triples and, when available, 10 shape coefficients. The server reverses the winding for the mirrored left surface.

## Compare the three live views

Start `python3 scripts/local_depth.py --model /path/to/model.onnx` on port 8765. For MANO, also start the vision server below. Open the app on loopback, enable the camera and register the keyboard. Use the 3D toolbar to change the hand view without a camera restart. Add `&debug=1&depth=1` to inspect the region and refresh rate.

- `?view=cloud&hands=mano`: Show the RGB points and the last fitted WiLoR surface.
- `?view=cloud&hands=procedural`: Fit the procedural rig to the RGB points.
- `?view=cloud&hands=cloud`: Show only the points.

Before the first fit, the app shows the tracked landmarks as points. The MANO button enables WiLoR. The other modes hide the MANO mesh but keep profile updates active. Turn off the WiLoR signal to stop requests. No mode needs the optional room server on port 8766. See [the live hand decision](adr/0022-live-hand-continuity.md).

## Start the server

```
python3 scripts/local_vision_models.py
```

The server listens on `127.0.0.1:8767`. Use `--port` to change the port. Add `?visionUrl=http://127.0.0.1:<port>` to the address of the app when you change it.

Check the server with:

```
curl http://127.0.0.1:8767/health
```

The answer shows for each model if it is available, the name of its backend and the reason when it is not available. A model that is not installed does not stop the server. Its endpoint answers with `{"available": false, "reason": "..."}`.

## Privacy

- The server listens only on the loopback address.
- The server accepts only the `Host` values `localhost` and `127.0.0.1`.
- The server accepts only the origins `http://localhost`, `http://127.0.0.1` (any port) and `https://<name>.github.io`. Other origins get the status 403.
- The server stores no frame. The Mirage crop is a temporary file that the server deletes after the call.
- The app sends no request to a model while its toggle is off.

## Use the models in the app

1. Open the app with `?debug=1` or press the `Sygnały` button.
2. Press `Mirage (lokalny)` or `WiLoR-mini (3D dłonie)`.
3. Read the badge beside the toggle:
   - `wył.`: the model is off.
   - `łączę…`: the app checks the server.
   - `aktywny`: the server and the model are ready.
   - `brak serwera`: the server is not running, or the model is not installed.

Both models only refine a hand that the camera tracker already sees. They never make a hand, a contact or a score for a finger.

## Tests

Run the server tests with `python3 -m unittest scripts/local_vision_models_test.py`. The tests use mock models, so they need neither Mirage nor WiLoR-mini.
