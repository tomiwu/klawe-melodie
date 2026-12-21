import { scanKeyboard } from "./scan";

function pixels(image: ImageBitmap) {
  const { width, height } = image;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  try {
    if (!context) throw new Error("No scan canvas");
    context.drawImage(image, 0, 0);
  } finally {
    image.close();
  }
  return context.getImageData(0, 0, width, height);
}

self.onmessage = ({ data }: MessageEvent<ImageData | ImageBitmap>) => {
  const start = performance.now();
  const result = scanKeyboard(data instanceof ImageData ? data : pixels(data));
  self.postMessage({ result, ms: performance.now() - start });
};
