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
  thumbDx: number;
  thumbDy: number;
  thumbDz: number;
  thumbTuck: number;
  thumbCurl: number;
  indexDx: number;
  indexDz: number;
  middleDz: number;
  ringDz: number;
  pinkyDx: number;
};

export const LEARNED_RIG_PARAMS = {
  handHeight: 1.9,
  handDepth: 3.8,
  scaleMul: 1.1,
  forearmScaleZ: 0.35,
  forearmOffsetZ: 0.4,
  shiftSpan: 0.75,
  temporalAlpha: 0.55,
  thumbHoverY: 0.22,
  thumbConeDeg: 22,
  thumbMcpMinDeg: 2,
  thumbIpMinDeg: 8,
  thumbIpMaxDeg: 64,
  thumbDownBias: 0.35,
};

const GAINS = {
  dx: 0.75,
  dy: 0.35,
  dz: 0.75,
  scale: 0.9,
  pitch: 0.55,
  roll: 0.45,
  yaw: 0.85,
  thumbDx: 0,
  thumbDy: 0.2,
  thumbDz: 0.16,
  thumbTuck: 0.2,
  thumbCurl: 0.45,
  finger: 0,
};

const NEUTRAL: HandResidual = {
  dx: 0,
  dy: 0,
  dz: 0,
  scaleMul: 1,
  pitch: 0,
  roll: 0,
  yaw: 0,
  thumbDx: 0,
  thumbDy: 0,
  thumbDz: 0,
  thumbTuck: 0,
  thumbCurl: 0,
  indexDx: 0,
  indexDz: 0,
  middleDz: 0,
  ringDz: 0,
  pinkyDx: 0,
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

function angleBetween(ax: number, az: number, bx: number, bz: number) {
  const la = Math.hypot(ax, az) + 1e-6;
  const lb = Math.hypot(bx, bz) + 1e-6;
  return Math.acos(clamp((ax * bx + az * bz) / (la * lb), -1, 1));
}

function thumbFeatures(joints: Joint[], tips: Joint[], sign: number) {
  const [mcp, tip, index, wrist] = [2, 4, 5, 0].map((i) => joints[i] as Joint);
  const [thumb, indexTip] = tips as [Joint, Joint];
  return [
    ((indexTip.x - thumb.x) * sign) / 3,
    (thumb.z - indexTip.z) / 3,
    (((tip as Joint).x - (mcp as Joint).x) * sign) / 2,
    ((tip as Joint).z - (mcp as Joint).z) / 2,
    angleBetween(
      (tip as Joint).x - (mcp as Joint).x,
      (tip as Joint).z - (mcp as Joint).z,
      (index as Joint).x - (wrist as Joint).x,
      (index as Joint).z - (wrist as Joint).z,
    ) / Math.PI,
    thumb.z < 0.8 ? 1 : 0,
  ];
}

function fingerFeatures(tips: Joint[], meanZ: number, sign: number) {
  const [, index, , ring, pinky] = tips as [Joint, Joint, Joint, Joint, Joint];
  return [
    ((pinky.x - ring.x) * sign) / 3,
    (pinky.z - meanZ) / 2,
    (index.z - meanZ) / 2,
  ];
}

export function handFeatures(
  hand: Hand,
  pressedPitches: readonly number[],
): number[] {
  const { joints } = hand;
  const sign = hand.side === "R" ? 1 : -1;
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
    sign,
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
    ...thumbFeatures(joints, tips, sign),
    ...fingerFeatures(tips, tipZ, sign),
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
  const o = forward(handFeatures(hand, pressedPitches));
  const at = (i: number) => o[i] as number;
  const f = GAINS.finger;
  return {
    dx: at(0) * GAINS.dx,
    dy: at(1) * GAINS.dy,
    dz: at(2) * GAINS.dz,
    scaleMul: clamp(1 + at(3) * GAINS.scale, SCALE_RANGE.min, SCALE_RANGE.max),
    pitch: at(4) * GAINS.pitch,
    roll: at(5) * GAINS.roll,
    yaw: at(6) * GAINS.yaw,
    thumbDx: at(7) * GAINS.thumbDx,
    thumbDy: at(8) * GAINS.thumbDy,
    thumbDz: at(9) * GAINS.thumbDz,
    thumbTuck: at(10) * GAINS.thumbTuck,
    thumbCurl: at(11) * GAINS.thumbCurl,
    indexDx: at(12) * f,
    indexDz: at(13) * f,
    middleDz: at(14) * f,
    ringDz: at(15) * f,
    pinkyDx: at(16) * f,
  };
}

export function smoothResidual(
  prev: HandResidual | undefined,
  next: HandResidual,
  alpha: number,
): HandResidual {
  if (!prev) return next;
  const mixed = { ...next };
  for (const key of Object.keys(next) as (keyof HandResidual)[])
    mixed[key] = alpha * next[key] + (1 - alpha) * prev[key];
  return mixed;
}
