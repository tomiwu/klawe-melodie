import { copyFileSync, mkdirSync } from "node:fs";

const FROM = new URL(
  "../node_modules/@mediapipe/tasks-vision/wasm/",
  import.meta.url,
);
const TO = new URL("../public/camera/wasm/", import.meta.url);

mkdirSync(TO, { recursive: true });
for (const name of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) {
  copyFileSync(new URL(name, FROM), new URL(name, TO));
}
