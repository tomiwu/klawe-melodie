import { PerspectiveCamera, Vector3 } from "three";
import { halfAngle, type Camera } from "../world/camera";
import { toStage } from "../world/keys";
import { fitViewpoint, type Viewpoint } from "./camera";
import { centreX } from "./keyboard";

export interface Display {
  camera: PerspectiveCamera;
  transform: string;
  clipPath: string;
}

type View = Viewpoint | "free";

function matchPose(camera: PerspectiveCamera, source: Camera) {
  const { angles, width, height } = source;
  const imageAspect = width / height;
  const span = Math.min(camera.aspect, imageAspect);
  camera.fov = (360 / Math.PI) * Math.atan(Math.tan(halfAngle(source)) / span);
  camera.position.copy(toStage(source.center));
  camera.rotation.set(angles.x, angles.y, angles.z, "YXZ");
  camera.rotateY(Math.PI);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return {
    x: span / camera.aspect,
    y: span / imageAspect,
  };
}

function mirrorProjection(camera: PerspectiveCamera) {
  camera.projectionMatrix.elements[0] *= -1;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

function inset(fraction: number) {
  return `${String(50 * (1 - fraction))}%`;
}

export function createProjection(camera: PerspectiveCamera) {
  const target = new Vector3();
  const unreflected = new PerspectiveCamera();
  const full = { camera, transform: "", clipPath: "" };
  let display = full;
  let bounds = { x: 1, y: 1 };
  let lastView: View | undefined;
  let lastSource: Camera | undefined;

  function match(source: Camera) {
    bounds = matchPose(camera, source);
    const distance = camera.position.distanceTo(target.set(centreX, 0, 0));
    camera
      .getWorldDirection(target)
      .multiplyScalar(distance)
      .add(camera.position);
    if (source.mirrored) {
      unreflected.copy(camera, false);
      mirrorProjection(camera);
    }
    return {
      camera: source.mirrored ? unreflected : camera,
      transform: source.mirrored ? "scaleX(-1)" : "",
      clipPath: `inset(${inset(bounds.y)} ${inset(bounds.x)})`,
    };
  }

  function preset(view: View) {
    bounds = { x: 1, y: 1 };
    if (view !== "free") {
      const pose = fitViewpoint(view, camera.aspect);
      target.copy(pose.target);
      camera.fov = pose.fov;
      camera.position.copy(pose.position);
      camera.lookAt(target);
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    return full;
  }

  function fit(view: View, aspect: number, source?: Camera): Display {
    if (view === lastView && aspect === camera.aspect && source === lastSource)
      return display;
    lastView = view;
    lastSource = source;
    camera.aspect = Math.max(aspect, 1e-6);
    display = source ? match(source) : preset(view);
    return display;
  }

  return {
    fit,
    target: () => ({ x: target.x, y: target.y, z: target.z }),
    contains: (x: number, y: number) =>
      Math.abs(x) <= bounds.x && Math.abs(y) <= bounds.y,
  };
}
