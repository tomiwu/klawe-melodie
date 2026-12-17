import { CanvasTexture, SRGBColorSpace, type Texture } from "three";
import { badgeLook } from "../hand/badge-look";
import type { CanvasLike } from "../render/blocks";
import type { Hand } from "../songs/types";

export const BADGE_SIZE_PX = 128;
export const FINGERS = [1, 2, 3, 4, 5] as const;

const INK = "#212121";
const RADIUS_SHARE = 0.46;
const FULL_CIRCLE = Math.PI * 2;

export interface BadgeSet {
  texture: (finger: number, hand?: Hand | null) => Texture | null;
}

function paint(
  canvas: HTMLCanvasElement,
  finger: number,
  hand: Hand | null,
): boolean {
  canvas.width = BADGE_SIZE_PX;
  canvas.height = BADGE_SIZE_PX;
  const context = canvas.getContext("2d") as unknown as CanvasLike | null;
  if (context === null) return false;
  const middle = BADGE_SIZE_PX / 2;
  const look = badgeLook(finger, hand);
  context.fillStyle = look.fill;
  context.beginPath();
  context.arc(middle, middle, BADGE_SIZE_PX * RADIUS_SHARE, 0, FULL_CIRCLE);
  context.fill();
  context.fillStyle = INK;
  context.font = `bold ${String(BADGE_SIZE_PX * RADIUS_SHARE * look.fontShare)}px sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(look.text, middle, middle);
  return true;
}

export const HANDS: readonly (Hand | null)[] = [null, "L", "R"];

function keyOf(finger: number, hand: Hand | null): string {
  return `${hand ?? "-"}${String(finger)}`;
}

export function badgeKey(
  finger: number,
  hand: Hand | null | undefined,
): string {
  return keyOf(finger, hand ?? null);
}

export function createBadges(makeCanvas: () => HTMLCanvasElement): BadgeSet {
  const textures = new Map<string, Texture>();
  for (const hand of HANDS) {
    for (const finger of FINGERS) {
      const canvas = makeCanvas();
      if (!paint(canvas, finger, hand)) continue;
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      textures.set(keyOf(finger, hand), texture);
    }
  }
  return {
    texture: (finger, hand) => textures.get(badgeKey(finger, hand)) ?? null,
  };
}

export const NO_BADGES: BadgeSet = { texture: () => null };
