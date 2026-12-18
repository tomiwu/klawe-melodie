import type { CanvasLike } from "../render/blocks";

export interface PaintTarget {
  width: number;
  height: number;
  getContext: (id: "2d") => CanvasLike | null;
}

export interface CanvasSource {
  target: PaintTarget;
  image: TexImageSource;
}

export function sourceOf(canvas: HTMLCanvasElement): CanvasSource {
  return { target: canvas, image: canvas };
}
