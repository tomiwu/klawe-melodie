import { CanvasTexture, SRGBColorSpace, type Texture } from "three";
import type { CanvasLike } from "../render/blocks";

export const BADGE_SIZE_PX = 128;
export const FINGERS = [1, 2, 3, 4, 5] as const;

const FILL = "#ffffff";
const INK = "#212121";
const RADIUS_SHARE = 0.46;
const FONT_SHARE = 0.7;
const FULL_CIRCLE = Math.PI * 2;

export interface BadgeSet {
  texture: (finger: number) => Texture | null;
}

function paint(canvas: HTMLCanvasElement, finger: number): boolean {
  canvas.width = BADGE_SIZE_PX;
  canvas.height = BADGE_SIZE_PX;
  const context = canvas.getContext("2d") as unknown as CanvasLike | null;
  if (context === null) return false;
  const middle = BADGE_SIZE_PX / 2;
  context.fillStyle = FILL;
  context.beginPath();
  context.arc(middle, middle, BADGE_SIZE_PX * RADIUS_SHARE, 0, FULL_CIRCLE);
  context.fill();
  context.fillStyle = INK;
  context.font = `bold ${String(BADGE_SIZE_PX * FONT_SHARE)}px sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(String(finger), middle, middle);
  return true;
}

export function createBadges(makeCanvas: () => HTMLCanvasElement): BadgeSet {
  const textures = new Map<number, Texture>();
  for (const finger of FINGERS) {
    const canvas = makeCanvas();
    if (!paint(canvas, finger)) continue;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    textures.set(finger, texture);
  }
  return { texture: (finger) => textures.get(finger) ?? null };
}

export const NO_BADGES: BadgeSet = { texture: () => null };
