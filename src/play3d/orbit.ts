import type { PerspectiveCamera } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Viewpoint } from "./camera";
import type { PlayScene } from "./scene";

export const DRAG_THRESHOLD_PX = 4;
export const MIN_ORBIT_DISTANCE = 8;
export const MAX_ORBIT_DISTANCE = 120;
export const MAX_POLAR_ANGLE = Math.PI / 2 - 0.05;
const DAMPING = 0.12;

type OrbitScene = Pick<
  PlayScene,
  "setViewpoint" | "setFreeCamera" | "target" | "viewpoint" | "fit"
>;

export interface OrbitOptions {
  camera: PerspectiveCamera;
  element: HTMLElement;
  scene: OrbitScene;
  onFree: () => void;
  onDrag: () => void;
}

export interface Orbit {
  applyPreset: (viewpoint: Viewpoint, aspect: number) => void;
  update: () => void;
  dispose: () => void;
}

export function movedBeyond(
  from: { x: number; y: number },
  to: { x: number; y: number },
  limit: number,
): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > limit;
}

export function createOrbit(options: OrbitOptions): Orbit {
  const { camera, element, scene } = options;
  const controls = new OrbitControls(camera.clone(), element);
  controls.object = camera;
  controls.enableDamping = true;
  controls.dampingFactor = DAMPING;
  controls.enableZoom = true;
  controls.enableRotate = true;
  controls.enablePan = true;
  controls.minDistance = MIN_ORBIT_DISTANCE;
  controls.maxDistance = MAX_ORBIT_DISTANCE;
  controls.maxPolarAngle = MAX_POLAR_ANGLE;

  const starts = new Map<number, { x: number; y: number }>();

  const syncTarget = (): void => {
    controls.enabled = scene.viewpoint() !== "matched";
    const target = scene.target();
    controls.target.set(target.x, target.y, target.z);
  };

  const enterFree = (): void => {
    if (!controls.enabled || scene.viewpoint() === "free") return;
    scene.setFreeCamera();
    options.onFree();
  };

  const onDown = (event: PointerEvent): void => {
    starts.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };

  const onMove = (event: PointerEvent): void => {
    const start = starts.get(event.pointerId);
    if (!start) return;
    const here = { x: event.clientX, y: event.clientY };
    if (!movedBeyond(start, here, DRAG_THRESHOLD_PX)) return;
    starts.delete(event.pointerId);
    options.onDrag();
    enterFree();
  };

  const onEnd = (event: PointerEvent): void => {
    starts.delete(event.pointerId);
  };

  const events = [
    ["pointerdown", onDown],
    ["pointermove", onMove],
    ["pointerup", onEnd],
    ["pointercancel", onEnd],
    ["wheel", enterFree],
  ] as const;
  for (const [type, handler] of events)
    element.addEventListener(type, handler as EventListener);
  syncTarget();

  return {
    applyPreset: (viewpoint, aspect) => {
      scene.setViewpoint(viewpoint);
      scene.fit(aspect);
      syncTarget();
      starts.clear();
    },
    update: () => {
      if (scene.viewpoint() === "free") {
        controls.update();
        return;
      }
      syncTarget();
    },
    dispose: () => {
      for (const [type, handler] of events)
        element.removeEventListener(type, handler as EventListener);
      controls.dispose();
    },
  };
}
