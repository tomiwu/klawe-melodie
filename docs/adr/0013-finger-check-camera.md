# ADR 0013: Finger check with the laptop camera

Date: 17 December 2026. Status: accepted. It uses the plan of ADR 0012.

## Context

Issue 36 checks which finger presses a key. MIDI gives the key and the time. The camera only answers one question at each note on: which fingertip is on this key. The check must run on weak devices.

## Decision

- Option `cameraCheck` in `Options`, off by default, saved with the other options. The switch "Sprawdzaj palce kamerą" shows only when `enumerateDevices` lists a video input. It is inert in the mode "Posłuchaj".
- The camera starts when the play screen starts with the option on, and stops on back or finish. A new game calibrates again.
- MediaPipe Hand Landmarker (`@mediapipe/tasks-vision` 1.4.0) loads with `import()` inside `openSource` in `src/main.ts`, so nothing loads until a game starts with the option on. The model (7.8 MB, `public/camera/hand_landmarker.task`, float16 from the MediaPipe model store) and the WASM files are served by the app. `scripts/camera-assets.ts` copies the WASM files to `public/camera/wasm/` before `dev` and `build`. No request goes to another host. Video stays in a `<video>` element. No frame is saved or sent.
- The video is 320x240, at most 2 hands, GPU delegate first and CPU if it fails. The model sees the camera image as it is. `toHandFrame` mirrors x (so the image fits the mirrored preview) and swaps the labels: MediaPipe assumes a mirrored image, so its "Left" is the right hand of the player. This needs a check with the real camera.
- `createPacer` aims at 10 frames per second (interval 100 ms). It keeps the average frame time and uses an interval of twice that time, up to 500 ms, so the model uses at most half of the time.
- `createFrameBuffer` keeps the frames of the last 300 ms. At a note on, the frame closest in time (at most 250 ms away) is used. No hand or a score below 0.5 means no judgement.
- Calibration (`calibration.ts`): the player presses the lowest and then the highest key of the song with the index finger. The index fingertip of the leftmost hand (lowest key) and of the rightmost hand (highest key) gives two points. `keyPoint` puts every key on the line between them, by the position on the keyboard in white key widths (a black key sits on the edge of two white keys).
- Judgement (`judge.ts`): the nearest fingertip to the key point gives the hand and the finger. More than 0.12 of the image away is a miss. Four misses in a row start calibration again (`MAX_MISSES`), so a moved camera is found. A note with no expected finger (a black key, or the method "Bez palców") is not judged. For one hand the hand is not compared.
- The expected finger comes from the plan of ADR 0012. `createApp` reads it before the game takes the note, because the game then moves to the next note. While the check is on, the plan is on even with "Pokaż ułożenie rąk" off, so the blocks show finger numbers.
- Feedback is in a small panel in the corner (`#camera`): the preview with fingertip dots, the calibration prompt, a green "✓ Dobrze!" or the hint "Spróbuj palcem N". It is not drawn on the block, because the 2D canvas and the 3D scene would both need it. The game never stops for a wrong finger. The player can hide the preview.
- Without a camera, with a denied permission, or when the model does not load, the panel says so in Polish (`pl.camera.errors`) and the game goes on as before.
- `createFingerCheck` is pure logic with injected `open`, `clock`, `schedule` and `render`. Tests replay the recorded MIDI file `cicha-noc-correct` and the landmark fixture `test/fixtures/camera/cicha-noc-hand.json` (synthetic) through `createApp` and the real check.

## Measurement

On the build box, headless Chromium with a fake camera and software rendering: about 144 ms per frame (median of 20 samples), so the pacer uses an interval of about 290 ms there. The lazy bundle is 154 KB. The model is 7.8 MB. The WASM file is 14.8 MB.
