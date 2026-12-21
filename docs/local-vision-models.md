# Local vision models

The app can use two optional helper models on your own computer: Mirage and WiLoR-mini. Both run in a small local server. No camera frame leaves your computer.

## Requirements

- A Mac with Apple Silicon.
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
3. Install the package: `pip install wilor-mini`.

The package downloads its weights on the first run. On Apple Silicon, the server uses the `mps` device when it is available. If not, it uses the CPU.

The server reads the output of the package as follows. The side comes from `is_right`. The joints come from `wilor_preds.pred_keypoints_3d` and are multiplied by 1000 to give millimeters. The package gives no hand confidence, so the server uses a fixed value of 0.6.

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
