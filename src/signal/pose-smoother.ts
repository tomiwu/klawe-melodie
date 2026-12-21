import { Vector3 } from "three";
import type { AnatomicalPose } from "../hands3d/anatomy";
import { oneEuro, oneEuro3, type EuroParams } from "./one-euro";

export const ANGLE_COUNT = 18;

export const WRIST_EURO: Partial<EuroParams> = {
  minCutoff: 1.5,
  beta: 0.6,
  dCutoff: 1,
};

export const ANGLE_EURO: Partial<EuroParams> = {
  minCutoff: 1.5,
  beta: 1,
  dCutoff: 1,
};

export function poseSmoother() {
  const wrist = oneEuro3(WRIST_EURO);
  const angles = Array.from({ length: ANGLE_COUNT }, () => oneEuro(ANGLE_EURO));
  return {
    next(pose: AnatomicalPose, seconds: number): AnatomicalPose {
      const { x, y, z } = wrist.next(pose.wrist, seconds);
      return {
        ...pose,
        wrist: new Vector3(x, y, z),
        angles: pose.angles.map((angle, i) => {
          const filter = angles[i];
          return filter ? filter.next(angle, seconds) : angle;
        }),
      };
    },
    reset() {
      wrist.reset();
      for (const filter of angles) filter.reset();
    },
  };
}

export type PoseSmoother = ReturnType<typeof poseSmoother>;
