# Local 3D room models

This guide shows how to run `scripts/local_room3d.py` on a Mac with Apple Silicon. No CUDA is necessary. The server listens on `127.0.0.1:8766` only. It does not make outbound network calls while it processes an image. Model downloads occur only during installation.

## Check the hardware

1. Make sure that the computer has Apple Silicon:

   ```sh
   uname -m
   ```

   The result must be `arm64`.

2. Make sure that Python 3.13 is available:

   ```sh
   python3 --version
   ```

3. Keep at least 10 GB of free disk space. The SHARP checkpoint is about 2.8 GB.

## Install the models

Use a virtual environment. Keep it outside the repository.

```sh
python3 -m venv ~/room3d-venv
source ~/room3d-venv/bin/activate
pip install --upgrade pip numpy
```

### Apple ml-sharp (one image to a 3D Gaussian splat)

```sh
git clone https://github.com/apple/ml-sharp ~/ml-sharp
pip install -r ~/ml-sharp/requirements.txt
pip install -e ~/ml-sharp
sharp --help
```

The first `sharp predict` command downloads the checkpoint. Run it once on a test image while you are online:

```sh
sharp predict -i /path/to/photo.png -o /tmp/sharp-out
```

### Depth Anything 3 (two or three images to a point cloud)

```sh
git clone https://github.com/ByteDance-Seed/Depth-Anything-3 ~/depth-anything-3
pip install -e ~/depth-anything-3
python -c "import depth_anything_3"
```

The server loads `depth-anything/DA3-BASE` on first use. This step downloads the weights once.

## Start the server

```sh
source ~/room3d-venv/bin/activate
python3 scripts/local_room3d.py
```

To use another port, add `--port 8767`. The default is `8766`. Keep the depth server from `scripts/local_depth.py` on `8765`. The two servers can run together.

## Verify the server

```sh
curl -s http://127.0.0.1:8766/health
```

A correct answer looks like this:

```json
{ "engines": ["sharp", "da3"], "outpaint": false, "device": "mps" }
```

- `engines` lists the models that the server found. A missing name means that the model is not installed in this environment.
- `outpaint` is `false` unless an outpaint runner is configured.
- `device` is `mps` when PyTorch can use the Apple GPU. Otherwise it is `cpu`.

## Endpoints

| Method and path       | Request                                                          | Answer                                                         |
| --------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------- |
| `GET /health`         | None                                                             | JSON as shown above                                            |
| `POST /room/sharp`    | PNG or JPEG bytes, or `multipart/form-data`. Query: `outpaint`, `pad` | Binary Gaussian splat `.ply`. Header `X-Room-Format: splat-ply` |
| `POST /room/multiview` | JSON `{"frames": ["<base64>", ...]}` with 2 to 3 frames          | Binary RGB `.ply` in frame 0 camera space. Header `X-Room-Format: points-ply` |

Frame 0 must be the calibrated keyboard view. Camera space uses the OpenCV axes: +X right, +Y down, +Z forward.

Status codes:

- `400`: the payload is empty, too large or invalid, or the frame count is not 2 to 3.
- `403`: the `Host` or `Origin` header is not a loopback name.
- `415`: the content type is not accepted.
- `503`: the required model is not installed.

## Test the server

```sh
python3 -m unittest scripts/local_room3d_test.py
```

The tests use mocked model runners. They do not need the models.
