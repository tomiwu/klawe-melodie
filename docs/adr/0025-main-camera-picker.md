# 0025 Select the main camera

## Context

The application asked the browser for a front camera. A laptop then opened its built-in camera and not the USB camera above the keyboard.

## Decision

- `src/camera/main-camera.ts` selects and opens the camera. `src/camera/main-camera-panel.ts` shows the control. There is one control. It is on the home screen, and it moves to the camera panel when the camera is in use.
- The order of selection is: the saved camera, the first external camera, the browser default. A label identifies a built-in, phone, or virtual camera. Such a camera is not external.
- A selected camera opens with its exact `deviceId` and an ideal size of 1280 by 720. If this fails, the application asks for the same `deviceId` without a size. `facingMode` applies only to the browser default.
- The browser hides labels before permission. The application opens the default camera first. Then it reads the labels and changes to the preferred camera.
- If the saved camera is absent, its identifier stays in storage. The application uses it again at a subsequent start when the camera is connected.
- A new camera restarts the camera source. This removes the registration, the pose filter, the depth calibration, and the saved tag offset. The hand scan stays, because it describes the player.
- `klawe-melodie.poseCamera` holds the camera of the saved tag offset. If a different camera opens at start, the offset is removed.
- The control is locked during a recording. One session file has one camera, one image size, and one tag offset.

## Consequences

- The preview and the tracking continue to mirror the image of each camera. The mirror does not depend on `facingMode`.
- The list of second cameras does not include the main camera.
- Before the first permission, the list has no cameras to select.
- Set `E2E_PORT` to run the browser tests on a different port.
