import { Quaternion, Vector3 } from "three";
import type { Hand, Tip } from "../tracking/session";
import { projectPose } from "./anatomy";

export function teacherHand(hand: Hand, down: number[]) {
  const center = (hand.tips[2] as Tip).measured;
  const press = (i: number) => down[i] ?? 0;
  const angles = Float64Array.of(
    0.05 + 0.16 * press(1),
    0.89,
    0,
    0.02 + 0.14 * press(2),
    0.88,
    0,
    0.04 + 0.16 * press(3),
    0.84,
    0,
    0.07 + 0.19 * press(4),
    0.87,
    0.02,
    0.42,
    0.17 + 0.12 * press(0),
    0.43,
    0.22,
    0.06,
    0.04,
  );
  const pose = {
    wrist: new Vector3(center.x, 2.2, center.z + 6.8),
    orientation: new Quaternion(),
    angles,
  };
  return { ...projectPose(hand, pose), tips: hand.tips, teacher: true };
}
