export const maxFrame = { width: 640, height: 360 };

type Source = VideoFrame | ImageBitmap;
type Surface = OffscreenCanvas;

export interface FrameSize {
  width: number;
  height: number;
}

export interface Fitted {
  image: Source | Surface;
  size: FrameSize;
}

interface Measured {
  displayWidth?: number;
  displayHeight?: number;
  codedWidth?: number;
  codedHeight?: number;
  width?: number;
  height?: number;
}

export function fitSize(width: number, height: number): FrameSize {
  const scale = Math.min(1, maxFrame.width / width, maxFrame.height / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function positive(...values: (number | undefined)[]) {
  return values.find((value) => value !== undefined && value > 0) ?? 0;
}

export function sizeOf(image: Measured): FrameSize {
  return {
    width: positive(image.displayWidth, image.codedWidth, image.width),
    height: positive(image.displayHeight, image.codedHeight, image.height),
  };
}

function context(surface: Surface | undefined) {
  return surface?.getContext("2d") ?? undefined;
}

export function frameFitter() {
  let surface: Surface | undefined;
  let draw: OffscreenCanvasRenderingContext2D | undefined;
  function target({ width, height }: FrameSize) {
    if (typeof OffscreenCanvas === "undefined") return undefined;
    surface ??= new OffscreenCanvas(width, height);
    draw ??= context(surface);
    if (surface.width !== width) surface.width = width;
    if (surface.height !== height) surface.height = height;
    return draw && surface;
  }
  return function fit(image: Source): Fitted {
    const source = sizeOf(image);
    if (!(source.width > 0 && source.height > 0))
      return { image, size: source };
    const size = fitSize(source.width, source.height);
    if (size.width === source.width && size.height === source.height)
      return { image, size };
    const canvas = target(size);
    if (!canvas || !draw) return { image, size: source };
    draw.drawImage(image, 0, 0, size.width, size.height);
    return { image: canvas, size };
  };
}
