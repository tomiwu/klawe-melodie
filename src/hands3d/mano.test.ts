import { Euler, Vector3 } from "three";
import { expect, it } from "vitest";
import type { Joint } from "../camera/types";
import { bindMano, type Surface } from "./mano";

const rest: Joint[] = Array.from({ length: 21 }, (_, i) => {
  if (!i) return { x: 0, y: 0, z: 0 };
  const finger = Math.floor((i - 1) / 4);
  const joint = (i - 1) % 4;
  return { x: 0.018 * (finger - 2), y: 0.06 + 0.03 * joint, z: 0 };
});

const mesh: Surface = {
  side: "R",
  confidence: 1,
  joints: rest,
  vertices: rest,
  faces: [],
};

const origin = new Vector3();

function deform(target: Joint[], scale = 1) {
  const positions = new Float32Array(21 * 3);
  bindMano(mesh).deform(target, scale, origin, positions);
  return Array.from({ length: 21 }, (_, i) =>
    new Vector3().fromArray(positions, 3 * i),
  );
}

const targetOf = (map: (p: Joint, i: number) => Vector3): Joint[] =>
  rest.map((p, i) => map(p, i));

const rested = targetOf((p) => new Vector3(p.x, p.y, p.z).multiplyScalar(1000));

function steps(points: Vector3[], finger: number) {
  const base = 4 * finger + 1;
  return [1, 2, 3].map((k) =>
    (points[base + k] as Vector3).distanceTo(points[base + k - 1] as Vector3),
  );
}

it("keeps the rest pose when the target equals the rest joints", () => {
  const points = deform(rested);
  points.forEach((p, i) => {
    const joint = rest[i] as Joint;
    expect(
      p.distanceTo(new Vector3(joint.x, joint.y, joint.z).multiplyScalar(1000)),
    ).toBeLessThan(0.5);
  });
});

it("builds each bone from its fixed rest length along the target direction", () => {
  const turn = new Euler(0.4, 0.7, 1.2);
  const stretched = targetOf((p, i) =>
    new Vector3(p.x * 1000 * 1.8, p.y * 1000 * (i > 4 ? 2.2 : 1.3), p.z)
      .applyEuler(turn)
      .add(new Vector3(30, -20, 400)),
  );
  const points = deform(stretched);
  for (const finger of [1, 2, 3])
    steps(points, finger).forEach((mm) => {
      expect(mm).toBeCloseTo(30, 0);
    });
  const knuckle = (points[9] as Vector3).distanceTo(points[0] as Vector3);
  expect(knuckle).toBeCloseTo(60, 0);
});

it("scales every rest bone length with the fitted scale", () => {
  const doubled = deform(rested, 2);
  const single = deform(rested, 1);
  const tip = (points: Vector3[]) =>
    (points[12] as Vector3).distanceTo(points[0] as Vector3);
  expect(tip(doubled) / tip(single)).toBeCloseTo(2, 1);
});

it("does not stretch a bone when the target joint moves away", () => {
  const far = rested.map((p, i) => (i === 12 ? { ...p, y: p.y * 3 } : p));
  const points = deform(far);
  expect((points[12] as Vector3).distanceTo(points[11] as Vector3)).toBeCloseTo(
    30,
    0,
  );
});
