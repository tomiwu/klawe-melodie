import { Euler, Quaternion } from "three";
import type { Joint } from "../camera/types";
import { clamp, type Limit } from "./kinematics";

const TURN: Limit = [-0.22, 0.22];
const PITCH: Limit = [-0.14, 0.14];
const ROLL: Limit = [-0.14, 0.14];
const SHARE = 0.5;

function landmarks(joints: readonly Joint[]) {
  const found = [0, 5, 9, 17].map((i) => joints[i]);
  return joints.length === 21 && found.every(Boolean)
    ? (found as [Joint, Joint, Joint, Joint])
    : undefined;
}

export function palm(joints: readonly Joint[]) {
  const found = landmarks(joints);
  if (!found) return new Quaternion();
  const [wrist, index, middle, pinky] = found;
  const across = pinky.x - index.x;
  const sign = across < 0 ? -1 : 1;
  const span = Math.hypot(middle.x - wrist.x, middle.z - wrist.z);
  const pitch = Math.atan2(middle.y - wrist.y, span);
  const yaw = -Math.atan2(middle.x - wrist.x, wrist.z - middle.z);
  const roll = Math.atan2((pinky.y - index.y) * sign, across * sign);
  return new Quaternion().setFromEuler(
    new Euler(
      clamp(pitch * SHARE, PITCH),
      clamp(yaw * SHARE, TURN),
      clamp(roll * SHARE, ROLL),
    ),
  );
}
