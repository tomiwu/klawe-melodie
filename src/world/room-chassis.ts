import { Group } from "three";
import type { PointSamples } from "./point-completion";
import { indicesIn, medianColor } from "./cloud-sample";
import { boxMesh, shade, type BoxSpec } from "./room-mesh";

export const CHASSIS_FALLBACK = 0x2a2d34;
export const CHASSIS_HALF_WIDTH = 438.5;
export const CHASSIS_BOTTOM = -82;
export const CHASSIS_DECK_TOP = 14;
export const CHASSIS_BACK = -271;
export const CHASSIS_FRONT = 5;
const keybedHalf = 410.4;
const keybedBack = -136.8;

export interface ChassisSpec {
  color: number;
  boxes: BoxSpec[];
}

export function chassisColor(background?: PointSamples) {
  if (!background) return CHASSIS_FALLBACK;
  const found = indicesIn(
    background,
    (x, y, z) =>
      Math.abs(x) <= CHASSIS_HALF_WIDTH &&
      y >= -10 &&
      y <= 40 &&
      z >= -270 &&
      z <= -140,
  );
  return medianColor(background, found) ?? CHASSIS_FALLBACK;
}

function part(
  name: string,
  x: [number, number],
  y: [number, number],
  z: [number, number],
  color: number,
): BoxSpec {
  return {
    name,
    min: { x: x[0], y: y[0], z: z[0] },
    max: { x: x[1], y: y[1], z: z[1] },
    color,
  };
}

export function chassisSpec(background?: PointSamples): ChassisSpec {
  const color = chassisColor(background);
  const side = (name: string, x: [number, number]) =>
    part(name, x, [CHASSIS_BOTTOM, 0], [CHASSIS_BACK, CHASSIS_FRONT], color);
  return {
    color,
    boxes: [
      side("cheek-left", [-CHASSIS_HALF_WIDTH, -keybedHalf]),
      side("cheek-right", [keybedHalf, CHASSIS_HALF_WIDTH]),
      part(
        "deck",
        [-CHASSIS_HALF_WIDTH, CHASSIS_HALF_WIDTH],
        [CHASSIS_BOTTOM, CHASSIS_DECK_TOP],
        [CHASSIS_BACK, keybedBack],
        shade(color, 1.12),
      ),
      part(
        "body",
        [-keybedHalf, keybedHalf],
        [CHASSIS_BOTTOM, -14],
        [keybedBack, 0],
        shade(color, 0.85),
      ),
      part(
        "lip",
        [-keybedHalf, keybedHalf],
        [CHASSIS_BOTTOM, -2],
        [0, CHASSIS_FRONT],
        shade(color, 0.7),
      ),
    ],
  };
}

export function buildChassis(background?: PointSamples) {
  const group = new Group();
  group.name = "chassis";
  group.add(...chassisSpec(background).boxes.map(boxMesh));
  return group;
}
