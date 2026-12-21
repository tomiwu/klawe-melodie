export const maxFrame = { width: 640, height: 360 };

type Source = VideoFrame | ImageBitmap;
type Surface = OffscreenCanvas;

export function fitSize(width: number, height: number) {
  const scale = Math.min(1, maxFrame.width / width, maxFrame.height / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function sizeOf(image: Source) {
  if ("displayWidth" in image)
    return { width: image.displayWidth, height: image.displayHeight };
  return { width: image.width, height: image.height };
}

function context(surface: Surface | undefined) {
  return surface?.getContext("2d") ?? undefined;
}

export function frameFitter() {
  let surface: Surface | undefined;
  let draw: OffscreenCanvasRenderingContext2D | undefined;
  function target(width: number, height: number) {
    if (typeof OffscreenCanvas === "undefined") return undefined;
    surface ??= new OffscreenCanvas(width, height);
    draw ??= context(surface);
    if (surface.width !== width) surface.width = width;
    if (surface.height !== height) surface.height = height;
    return draw && surface;
  }
  return function fit(image: Source): Source | Surface {
    const { width, height } = sizeOf(image);
    if (!(width > 0 && height > 0)) return image;
    const size = fitSize(width, height);
    if (size.width === width && size.height === height) return image;
    const canvas = target(size.width, size.height);
    if (!canvas || !draw) return image;
    draw.drawImage(image, 0, 0, size.width, size.height);
    return canvas;
  };
}
