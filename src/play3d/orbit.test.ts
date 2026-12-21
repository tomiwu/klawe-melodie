import { describe, expect, it } from "vitest";
import { nominal } from "../world/camera";
import { createPlayScene } from "./scene";
import {
  DRAG_THRESHOLD_PX,
  MAX_ORBIT_DISTANCE,
  MAX_POLAR_ANGLE,
  MIN_ORBIT_DISTANCE,
  createOrbit,
  movedBeyond,
} from "./orbit";

class FakeElement extends EventTarget {
  style: Record<string, string> = {};
  ownerDocument = new EventTarget();
  clientWidth = 800;
  clientHeight = 600;
  setPointerCapture(): void {}
  releasePointerCapture(): void {}
  hasPointerCapture(): boolean {
    return false;
  }
  getBoundingClientRect(): object {
    return { left: 0, top: 0, width: 800, height: 600 };
  }
}

function pointer(type: string, x: number, y: number, id = 1): Event {
  return Object.assign(new Event(type), {
    pointerId: id,
    pointerType: "mouse",
    clientX: x,
    clientY: y,
    button: 0,
    buttons: 1,
    isPrimary: true,
  });
}

function asElement(element: FakeElement): HTMLElement {
  if (!isHtml(element)) throw new Error("fake element");
  return element;
}

function isHtml(value: FakeElement): value is FakeElement & HTMLElement {
  return Object.keys(value.style).length >= 0;
}

function setup() {
  const scene = createPlayScene();
  const element = new FakeElement();
  const log: string[] = [];
  const orbit = createOrbit({
    camera: scene.camera,
    element: asElement(element),
    scene,
    onFree: () => log.push("free"),
    onDrag: () => log.push("drag"),
  });
  return { scene, element, orbit, log };
}

describe("movedBeyond", () => {
  it("is true only past the limit", () => {
    expect(movedBeyond({ x: 0, y: 0 }, { x: 3, y: 4 }, 4)).toBe(true);
    expect(movedBeyond({ x: 0, y: 0 }, { x: 3, y: 2 }, 4)).toBe(false);
  });
});

describe("orbit limits", () => {
  it("keeps the camera above the floor and inside a sane range", () => {
    expect(MIN_ORBIT_DISTANCE).toBe(8);
    expect(MAX_ORBIT_DISTANCE).toBe(120);
    expect(MAX_POLAR_ANGLE).toBeLessThan(Math.PI / 2);
    expect(DRAG_THRESHOLD_PX).toBe(4);
  });
});

describe("orbit presets", () => {
  it("applies a preset to the scene and syncs the target", () => {
    const { scene, orbit } = setup();
    orbit.applyPreset("side", 2);
    expect(scene.viewpoint()).toBe("side");
    expect(scene.camera.aspect).toBe(2);
    orbit.update();
    expect(scene.viewpoint()).toBe("side");
  });

  it("does not move the camera on update in a preset", () => {
    const { scene, orbit } = setup();
    orbit.applyPreset("player", 1.5);
    const before = scene.camera.position.clone();
    orbit.update();
    expect(scene.camera.position.distanceTo(before)).toBe(0);
  });

  it("locks the registered camera through drags and zoom until another preset", () => {
    const { scene, element, orbit, log } = setup();
    orbit.applyPreset("matched", 2);
    scene.fit(2, nominal());
    const before = scene.camera.clone();
    element.dispatchEvent(pointer("pointerdown", 100, 100));
    element.dispatchEvent(pointer("pointermove", 300, 100));
    element.dispatchEvent(pointer("pointerup", 300, 100));
    element.dispatchEvent(new Event("wheel"));
    orbit.update();
    expect(scene.viewpoint()).toBe("matched");
    expect(scene.camera.position).toEqual(before.position);
    expect(scene.camera.quaternion.equals(before.quaternion)).toBe(true);
    expect(scene.camera.projectionMatrix).toEqual(before.projectionMatrix);
    expect(log).not.toContain("free");
    orbit.applyPreset("player", 2);
    element.dispatchEvent(pointer("pointerdown", 100, 100));
    element.dispatchEvent(pointer("pointermove", 120, 100));
    expect(scene.viewpoint()).toBe("free");
    orbit.dispose();
  });
});

describe("orbit drag and wheel", () => {
  it("keeps the preset on a click and a small move", () => {
    const { scene, element, log } = setup();
    element.dispatchEvent(pointer("pointerdown", 100, 100));
    element.dispatchEvent(pointer("pointermove", 102, 102));
    element.dispatchEvent(pointer("pointerup", 102, 102));
    expect(scene.viewpoint()).toBe("top");
    expect(log).toEqual([]);
  });

  it("goes free and releases keys after a drag past 4 px", () => {
    const { scene, element, log } = setup();
    element.dispatchEvent(pointer("pointerdown", 100, 100));
    element.dispatchEvent(pointer("pointermove", 110, 100));
    expect(scene.viewpoint()).toBe("free");
    expect(log).toEqual(["drag", "free"]);
    element.dispatchEvent(pointer("pointermove", 130, 100));
    expect(log).toEqual(["drag", "free"]);
  });

  it("ignores moves without a press and after a cancel", () => {
    const { scene, element } = setup();
    element.dispatchEvent(pointer("pointermove", 300, 300));
    element.dispatchEvent(pointer("pointerdown", 1, 1));
    element.dispatchEvent(pointer("pointercancel", 1, 1));
    element.dispatchEvent(pointer("pointermove", 300, 300));
    expect(scene.viewpoint()).toBe("top");
  });

  it("goes free on the wheel once", () => {
    const { scene, element, log } = setup();
    const wheel = (): Event =>
      Object.assign(new Event("wheel", { cancelable: true }), {
        deltaY: -100,
        deltaMode: 0,
        clientX: 400,
        clientY: 300,
      });
    element.dispatchEvent(wheel());
    element.dispatchEvent(wheel());
    expect(scene.viewpoint()).toBe("free");
    expect(log).toEqual(["free"]);
  });

  it("keeps the free camera moving with damping on update", () => {
    const { scene, element, orbit } = setup();
    scene.fit(16 / 9);
    element.dispatchEvent(pointer("pointerdown", 100, 100));
    element.dispatchEvent(pointer("pointermove", 160, 100));
    const before = scene.camera.position.clone();
    orbit.update();
    orbit.update();
    expect(scene.camera.position.distanceTo(before)).toBeGreaterThan(0);
    expect(scene.camera.position.y).toBeGreaterThan(0);
  });

  it("forgets presses when a preset is applied and stops after dispose", () => {
    const { scene, element, orbit } = setup();
    element.dispatchEvent(pointer("pointerdown", 100, 100));
    orbit.applyPreset("front", 1);
    element.dispatchEvent(pointer("pointermove", 200, 200));
    expect(scene.viewpoint()).toBe("front");
    orbit.dispose();
    element.dispatchEvent(pointer("pointerdown", 100, 100));
    element.dispatchEvent(pointer("pointermove", 200, 200));
    expect(scene.viewpoint()).toBe("front");
  });
});
