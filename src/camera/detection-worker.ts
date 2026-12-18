import { scanKeyboard } from "./scan";

self.onmessage = ({ data }: MessageEvent<ImageData>) => {
  const start = performance.now();
  const result = scanKeyboard(data);
  self.postMessage({ result, ms: performance.now() - start });
};
