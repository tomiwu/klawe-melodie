import { stageX } from "../play3d/keyboard";
import type { Hand } from "../tracking/session";
import type { Joint } from "../camera/types";
import model from "./learned-model.json";

export type HandResidual = {
  dx: number;
  dy: number;
  dz: number;
  scaleMul: number;
  pitch: number;
  roll: number;
  yaw: number;
};

export const LEARNED_RIG_PARAMS = {
  handHeight: 1.85,
  handDepth: 3.65,
  forearmScaleZ: 0.45,
  forearmOffsetZ: 0.55,
  shiftSpan: 0.75,
};

const NEUTRAL: HandResidual = {
  dx: 0,
  dy: 0,
  dz: 0,
  scaleMul: 1,
  pitch: 0,
  roll: 0,
  yaw: 0,
};
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);
const TIPS = [4, 8, 12, 16, 20];
const SCALE_RANGE = { min: 0.72, max: 1.35 };
const PRESS_RANGE = { min: 36, max: 96 };
const NEAR_DISTANCE = 5.5;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function average(values: number[]) {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function deviation(values: number[]) {
  const mid = average(values);
  return Math.sqrt(average(values.map((v) => (v - mid) ** 2)));
}

function isBlack(pitch: number) {
  return BLACK_PITCH_CLASSES.has(pitch % 12);
}

function chordSpan(near: number[]) {
  if (near.length < 2) return 0;
  const xs = near.map(stageX);
  return (Math.max(...xs) - Math.min(...xs)) / 8;
}

function palmAngles(joints: Joint[], side: Hand["side"]) {
  const [wrist, index, middle, pinky] = [0, 5, 9, 17].map(
    (i) => joints[i] as Joint,
  );
  const fx = (middle as Joint).x - (wrist as Joint).x;
  const fy = (middle as Joint).y - (wrist as Joint).y;
  const fz = (middle as Joint).z - (wrist as Joint).z;
  const across = (pinky as Joint).x - (index as Joint).x;
  const rise = (pinky as Joint).y - (index as Joint).y;
  return {
    pitch: Math.atan2(fy, Math.hypot(fx, fz) + 1e-6),
    yaw: Math.atan2(fx, -fz),
    roll: Math.atan2(rise, Math.abs(across) + 1e-6) * (side === "R" ? 1 : -1),
  };
}

function pressing(pressedPitches: readonly number[], centre: number) {
  const near = pressedPitches.filter(
    (p) =>
      p >= PRESS_RANGE.min &&
      p <= PRESS_RANGE.max &&
      Math.abs(stageX(p) - centre) <= NEAR_DISTANCE,
  );
  return {
    count: Math.min(5, near.length) / 5,
    black: near.some(isBlack) ? 1 : 0,
    white: near.some((p) => !isBlack(p)) ? 1 : 0,
    span: chordSpan(near),
  };
}

export function handFeatures(
  hand: Hand,
  pressedPitches: readonly number[],
): number[] {
  const { joints } = hand;
  const tips = TIPS.map((i) => joints[i] as Joint);
  const wrist = joints[0] as Joint;
  const spread = Math.hypot(
    (joints[5] as Joint).x - (joints[17] as Joint).x,
    (joints[5] as Joint).z - (joints[17] as Joint).z,
  );
  const tipX = average(tips.map((t) => t.x));
  const tipZ = average(tips.map((t) => t.z));
  const angles = palmAngles(joints, hand.side);
  const press = pressing(pressedPitches, tipX);
  const thumb = tips[0] as Joint;
  const pinky = tips[4] as Joint;
  return [
    hand.side === "R" ? 1 : -1,
    spread / 3,
    Math.hypot(thumb.x - pinky.x, thumb.z - pinky.z) / 6,
    tipZ / 3,
    thumb.z / 3,
    pinky.z / 3,
    (wrist.z - tipZ) / 6,
    (wrist.x - tipX) / 3,
    press.count,
    press.black,
    press.white,
    press.span,
    angles.pitch,
    angles.roll,
    angles.yaw,
    deviation(tips.map((t) => t.z)) / 2,
    clamp(spread * 1.35, 3.8, 4.8) / 4,
    1,
  ];
}

function forward(features: number[]) {
  const input = features.map((f, i) => {
    const sd = model.std[i] as number;
    return (f - (model.mean[i] as number)) / sd;
  });
  const hidden = model.b1.map((bias, j) =>
    Math.tanh(
      input.reduce(
        (sum, x, i) => sum + x * ((model.W1[i] as number[])[j] as number),
        bias,
      ),
    ),
  );
  return model.b2.map((bias, k) =>
    hidden.reduce(
      (sum, h, j) => sum + h * ((model.W2[j] as number[])[k] as number),
      bias,
    ),
  );
}

export function predictHandResidual(
  hand: Hand,
  pressedPitches: readonly number[],
): HandResidual {
  if (hand.joints.length < 21) return { ...NEUTRAL };
  const [dx, dy, dz, scale, pitch, roll, yaw] = forward(
    handFeatures(hand, pressedPitches),
  ) as [number, number, number, number, number, number, number];
  const gains = model.rigParams;
  return {
    dx: dx * gains.mlpDxGain,
    dy: dy * gains.mlpDyGain,
    dz: dz * gains.mlpDzGain,
    scaleMul: clamp(
      1 + scale * gains.mlpScaleGain,
      SCALE_RANGE.min,
      SCALE_RANGE.max,
    ),
    pitch: pitch * gains.mlpPitchGain,
    roll: roll * gains.mlpRollGain,
    yaw: yaw * gains.mlpYawGain,
  };
}
