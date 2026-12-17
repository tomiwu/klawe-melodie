import type { HandFrame, Point, Side, TrackedHand } from "./types";

export const TIP_LANDMARKS = [4, 8, 12, 16, 20] as const;

interface RawPoint {
  readonly z?: number;
  readonly x: number;
  readonly y: number;
}

interface RawCategory {
  readonly categoryName: string;
  readonly score: number;
}

export interface RawResult {
  readonly worldLandmarks?: readonly (readonly RawPoint[])[];
  readonly landmarks: readonly (readonly RawPoint[])[];
  readonly handedness: readonly (readonly RawCategory[])[];
}

const SIDE_OF_LABEL: Readonly<Record<string, Side>> = {
  Left: "R",
  Right: "L",
};

function mirrored(point: RawPoint | undefined): Point | null {
  return point === undefined ? null : { x: 1 - point.x, y: point.y };
}

function tipsOf(points: readonly RawPoint[]): Point[] | null {
  const tips = TIP_LANDMARKS.map((index) => mirrored(points[index]));
  return tips.every((tip) => tip !== null) ? tips : null;
}

function trackedHand(
  points: readonly RawPoint[],
  label: RawCategory | undefined,
  world: readonly RawPoint[] = [],
): TrackedHand[] {
  const side = SIDE_OF_LABEL[label?.categoryName ?? ""];
  const tips = tipsOf(points);
  if (label === undefined || side === undefined || tips === null) return [];
  return [
    {
      side,
      score: label.score,
      tips,
      image: points.map(({ x, y, z = 0 }) => ({ x: 1 - x, y, z })),
      world: world.map(({ x, y, z = 0 }) => ({ x: -x, y, z })),
    },
  ];
}

export function toHandFrame(raw: RawResult, atMs: number): HandFrame {
  return {
    atMs,
    hands: raw.landmarks.flatMap((points, index) =>
      trackedHand(
        points,
        raw.handedness[index]?.[0],
        raw.worldLandmarks?.[index],
      ),
    ),
  };
}
