import { centreX as CENTRE_X, width } from "./keyboard";

export const FOV = 16;
export const ELEVATION_DEG = 78;
export const KEYBOARD_FRONT_Z = 6.2;
export const KEYBOARD_BACK_Z = -3.4;
export const VISIBLE_LANE_LENGTH = 12;
export const FRONT_HIT_Y = 10;
export const FRONT_TIME_SCALE = 0.6;

const HALF_WIDTH = width / 2 + 1;
const BOTTOM_MARGIN = 0.96;

export interface CameraFit {
  distance: number;
  target: { x: number; y: number; z: number };
  position: { x: number; y: number; z: number };
}

function radians(degrees: number): number {
  return degrees * (Math.PI / 180);
}

export function fitCamera(aspect: number): CameraFit {
  const phi = radians(ELEVATION_DEG);
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  const ty = Math.tan(radians(FOV / 2));
  const tx = ty * Math.max(aspect, 0.1);
  const slope = (BOTTOM_MARGIN * ty) / (sin + BOTTOM_MARGIN * ty * cos);
  const nearShare = 1 - slope * cos;
  const far = KEYBOARD_FRONT_Z - KEYBOARD_BACK_Z + VISIBLE_LANE_LENGTH;
  const byWidth = HALF_WIDTH / (tx * nearShare);
  const byLanes = (far * (sin - ty * cos)) / (ty * nearShare + slope * sin);
  const distance = Math.max(byWidth, byLanes);
  const targetZ = KEYBOARD_FRONT_Z - slope * distance;
  return {
    distance,
    target: { x: CENTRE_X, y: 0, z: targetZ },
    position: {
      x: CENTRE_X,
      y: distance * sin,
      z: targetZ + distance * cos,
    },
  };
}

export const VIEWPOINTS = [
  "top",
  "player",
  "side",
  "front",
  "cloud",
  "realistic",
  "matched",
] as const;
export type Viewpoint = (typeof VIEWPOINTS)[number];

export function isCloudView(name: Viewpoint | "free") {
  return name === "cloud" || name === "realistic";
}

export interface CameraPose extends CameraFit {
  fov: number;
}

type Range = readonly [number, number];
type Vec = { x: number; y: number; z: number };

interface Preset {
  fov: number;
  elevation: number;
  azimuth: number;
  x: Range;
  y: Range;
  z: Range;
}

const FIT_MARGIN = 1.05;
const MIN_DISTANCE = 8;
const KEYBOARD_X: Range = [CENTRE_X - HALF_WIDTH, CENTRE_X + HALF_WIDTH];
const HAND_Y: Range = [-1, 4.5];

const keyboardSpace: Preset = {
  fov: 32,
  elevation: 49,
  azimuth: -14,
  x: KEYBOARD_X,
  y: [-1.8, 4.5],
  z: [KEYBOARD_BACK_Z - 1, KEYBOARD_FRONT_Z + 3],
};

const PRESETS: Record<Exclude<Viewpoint, "top">, Preset> = {
  cloud: keyboardSpace,
  realistic: keyboardSpace,
  matched: keyboardSpace,
  player: {
    fov: 38,
    elevation: 30,
    azimuth: 0,
    x: KEYBOARD_X,
    y: HAND_Y,
    z: [KEYBOARD_BACK_Z - VISIBLE_LANE_LENGTH, KEYBOARD_FRONT_Z + 1],
  },
  side: {
    fov: 35,
    elevation: 18,
    azimuth: 70,
    x: KEYBOARD_X,
    y: HAND_Y,
    z: [KEYBOARD_BACK_Z - 7, KEYBOARD_FRONT_Z + 1],
  },
  front: {
    fov: 36,
    elevation: 26,
    azimuth: 180,
    x: KEYBOARD_X,
    y: [-3, FRONT_HIT_Y + (VISIBLE_LANE_LENGTH + 2) * FRONT_TIME_SCALE],
    z: [KEYBOARD_BACK_Z - 2, KEYBOARD_FRONT_Z + 1],
  },
};

function centreOf(range: Range): number {
  return (range[0] + range[1]) / 2;
}

function corners(preset: Preset): Vec[] {
  const out: Vec[] = [];
  for (const x of preset.x)
    for (const y of preset.y) for (const z of preset.z) out.push({ x, y, z });
  return out;
}

function dot(a: Vec, b: Vec): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function basis(preset: Preset): { back: Vec; right: Vec; up: Vec } {
  const el = radians(preset.elevation);
  const az = radians(preset.azimuth);
  return {
    back: {
      x: Math.sin(az) * Math.cos(el),
      y: Math.sin(el),
      z: Math.cos(az) * Math.cos(el),
    },
    right: { x: Math.cos(az), y: 0, z: -Math.sin(az) },
    up: {
      x: -Math.sin(el) * Math.sin(az),
      y: Math.cos(el),
      z: -Math.sin(el) * Math.cos(az),
    },
  };
}

function fitDistance(preset: Preset, aspect: number, target: Vec): number {
  const { back, right, up } = basis(preset);
  const ty = Math.tan(radians(preset.fov / 2));
  const tx = ty * Math.max(aspect, 0.1);
  let distance = MIN_DISTANCE;
  for (const corner of corners(preset)) {
    const p = {
      x: corner.x - target.x,
      y: corner.y - target.y,
      z: corner.z - target.z,
    };
    const depth = dot(back, p);
    distance = Math.max(
      distance,
      (Math.abs(dot(right, p)) / tx + depth) * FIT_MARGIN,
      (Math.abs(dot(up, p)) / ty + depth) * FIT_MARGIN,
    );
  }
  return distance;
}

function fitPreset(preset: Preset, aspect: number): CameraPose {
  const target = {
    x: centreOf(preset.x),
    y: centreOf(preset.y),
    z: centreOf(preset.z),
  };
  const distance = fitDistance(preset, aspect, target);
  const { back } = basis(preset);
  return {
    fov: preset.fov,
    distance,
    target,
    position: {
      x: target.x + back.x * distance,
      y: target.y + back.y * distance,
      z: target.z + back.z * distance,
    },
  };
}

export function fitViewpoint(viewpoint: Viewpoint, aspect: number): CameraPose {
  if (viewpoint === "top") return { ...fitCamera(aspect), fov: FOV };
  return fitPreset(PRESETS[viewpoint], aspect);
}
