import { WHITE_PITCHES } from "../hand/layout";

export const FOV = 16;
export const ELEVATION_DEG = 40;
export const KEYBOARD_FRONT_Z = 3.4;
export const KEYBOARD_BACK_Z = -3.4;
export const VISIBLE_LANE_LENGTH = 12;

const HALF_WIDTH = WHITE_PITCHES.length / 2 + 1;
const CENTRE_X = WHITE_PITCHES.length / 2;
const BOTTOM_MARGIN = 0.9;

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
