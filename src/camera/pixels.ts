export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly rgba: ArrayLike<number>;
}

export interface Mask {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export const channel = (pixels: Pixels, index: number, offset: number) =>
  pixels.rgba[index * 4 + offset] ?? 0;

export function luma(pixels: Pixels, index: number) {
  return (
    0.299 * channel(pixels, index, 0) +
    0.587 * channel(pixels, index, 1) +
    0.114 * channel(pixels, index, 2)
  );
}

export const sameSize = (a: Pixels, b: Pixels) =>
  a.width === b.width && a.height === b.height;

export const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

export const within = (
  size: { readonly width: number; readonly height: number },
  x: number,
  y: number,
) => x >= 0 && y >= 0 && x < size.width && y < size.height;
