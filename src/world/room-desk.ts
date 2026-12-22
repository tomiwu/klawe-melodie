import { Group } from "three";
import type { PointSamples } from "./point-completion";
import { indicesIn, median, medianColor } from "./cloud-sample";
import {
  boxMesh,
  panelMesh,
  shade,
  type BoxSpec,
  type PanelSpec,
} from "./room-mesh";

export const DESK_FALLBACK_Y = -82;
export const DESK_FALLBACK_COLOR = 0x8a6a4a;
export const WALL_FALLBACK_COLOR = 0x4a4e58;
export const FLOOR_DROP = 720;
export const DESK_THICKNESS = 30;
const lowest = -160;
const highest = -60;
const tolerance = 6;
const minimumInliers = 30;
const wallDistance = 900;
const sideDistance = 1400;
const wallHeight = 2000;

export interface DeskFit {
  y: number;
  inliers: number[];
}

export interface RoomPalette {
  y: number;
  desk: number;
  wall: number;
}

export interface DeskSpec {
  palette: RoomPalette;
  boxes: BoxSpec[];
  panels: PanelSpec[];
}

function outsideKeyboard(x: number, z: number) {
  return Math.abs(x) > 438.5 || z < -271 || z > 5;
}

function heightsOf(cloud: PointSamples, indices: readonly number[]) {
  return indices.map((i) => cloud.positionsMm[3 * i + 1] as number);
}

export function fitDesk(background?: PointSamples): DeskFit | undefined {
  if (!background) return;
  const candidates = indicesIn(
    background,
    (x, y, z) => y >= lowest && y <= highest && outsideKeyboard(x, z),
  );
  const rough = median(heightsOf(background, candidates));
  const near = candidates.filter(
    (i) =>
      Math.abs((background.positionsMm[3 * i + 1] as number) - rough) <=
      tolerance,
  );
  if (near.length < minimumInliers || near.length * 2 < candidates.length)
    return;
  return { y: median(heightsOf(background, near)), inliers: near };
}

export function wallColor(background?: PointSamples) {
  if (!background) return WALL_FALLBACK_COLOR;
  const far = indicesIn(background, (_, y, z) => z < -350 && y > 100);
  return medianColor(background, far) ?? WALL_FALLBACK_COLOR;
}

export function roomPalette(background?: PointSamples): RoomPalette {
  const fit = fitDesk(background);
  const desk = background && fit && medianColor(background, fit.inliers);
  return {
    y: fit?.y ?? DESK_FALLBACK_Y,
    desk: desk ?? DESK_FALLBACK_COLOR,
    wall: wallColor(background),
  };
}

function box(
  name: string,
  min: [number, number, number],
  max: [number, number, number],
  color: number,
): BoxSpec {
  return {
    name,
    min: { x: min[0], y: min[1], z: min[2] },
    max: { x: max[0], y: max[1], z: max[2] },
    color,
  };
}

function legs({ y, desk }: RoomPalette) {
  const color = shade(desk, 0.6);
  const floor = y - FLOOR_DROP;
  const top = y - DESK_THICKNESS;
  return [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz) => {
      const x = sx * 640;
      const z = sz > 0 ? 240 : -380;
      return box(
        `leg-${sx > 0 ? "right" : "left"}-${sz > 0 ? "front" : "back"}`,
        [x - 25, floor, z - 25],
        [x + 25, top, z + 25],
        color,
      );
    }),
  );
}

function panel(
  name: string,
  center: [number, number, number],
  size: [number, number],
  rotation: [number, number, number],
  color: number,
): PanelSpec {
  return {
    name,
    center: { x: center[0], y: center[1], z: center[2] },
    width: size[0],
    height: size[1],
    rotation: { x: rotation[0], y: rotation[1], z: rotation[2] },
    color,
  };
}

function enclosure({ y, wall }: RoomPalette) {
  const floor = y - FLOOR_DROP;
  const middle = floor + wallHeight / 2;
  const depth = 2 * wallDistance;
  const width = 2 * sideDistance;
  return [
    panel(
      "wall-back",
      [0, middle, -wallDistance],
      [width, wallHeight],
      [0, 0, 0],
      wall,
    ),
    panel(
      "wall-left",
      [-sideDistance, middle, 0],
      [depth, wallHeight],
      [0, Math.PI / 2, 0],
      shade(wall, 0.9),
    ),
    panel(
      "wall-right",
      [sideDistance, middle, 0],
      [depth, wallHeight],
      [0, -Math.PI / 2, 0],
      shade(wall, 0.9),
    ),
    panel(
      "floor",
      [0, floor, 0],
      [width, depth],
      [-Math.PI / 2, 0, 0],
      shade(wall, 0.55),
    ),
  ];
}

export function deskSpec(background?: PointSamples): DeskSpec {
  const palette = roomPalette(background);
  const slab = box(
    "slab",
    [-700, palette.y - DESK_THICKNESS, -420],
    [700, palette.y, 280],
    palette.desk,
  );
  return {
    palette,
    boxes: [slab, ...legs(palette)],
    panels: enclosure(palette),
  };
}

export function buildDesk(background?: PointSamples) {
  const spec = deskSpec(background);
  const group = new Group();
  group.name = "desk";
  group.add(...spec.boxes.map(boxMesh), ...spec.panels.map(panelMesh));
  return group;
}
