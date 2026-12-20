import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { Side } from "../camera/types";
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

function plane(wrist: Joint, index: Joint, pinky: Joint, side: Side) {
  const across = new Vector3().subVectors(pinky, index).normalize();
  if (side === "L") across.negate();
  const normal = new Vector3()
    .subVectors(wrist, index)
    .cross(across)
    .normalize();
  if (!normal.lengthSq()) return new Quaternion();
  const back = new Vector3().crossVectors(across, normal);
  return new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(across, normal, back),
  );
}

export function palm(joints: readonly Joint[], measuredSide?: Side) {
  const found = landmarks(joints);
  if (!found) return new Quaternion();
  const [wrist, index, middle, pinky] = found;
  if (measuredSide) return plane(wrist, index, pinky, measuredSide);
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
