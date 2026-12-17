import { detectKeyboard } from "./detect";

self.onmessage = ({ data }: MessageEvent<ImageData>) => {
  const start = performance.now();
  const result = detectKeyboard(data);
  self.postMessage({ result, ms: performance.now() - start });
};
