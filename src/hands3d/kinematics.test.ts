import { describe, expect, test } from "vitest";
import { Euler, Quaternion, Vector3 } from "three";
import {
  DEFAULT_THUMB,
  LIMITS,
  chordFinger,
  clamp,
  finger,
  opposedThumb,
  outerFinger,
  planar,
  thumb,
  type Pose,
} from "./kinematics";
import { palm } from "./palm";

const DEG = Math.PI / 180;
const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
const down = v(0, 0, -1);
const fingerRest = [
  v(0, 0, 0),
  v(0, 1, 0),
  v(0, 2.6, 0),
  v(0, 3.5, 0),
  v(0, 4, 0),
];
const thumbRest = [v(0, 0, 0), v(0.3, 1, 0), v(0.5, 2, 0), v(0.6, 2.5, 0)];

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function targets() {
  const next = random(7);
  const noisy = Array.from({ length: 300 }, () =>
    v((next() - 0.5) * 24, (next() - 0.5) * 24, (next() - 0.5) * 24),
  );
  const fixed = [
    v(0, 3, -1),
    v(0, 1.5, -2),
    v(0, -5, 0),
    v(0, 0, 0),
    v(0, 1, 0),
    v(30, 3, 0),
    v(-30, 3, 0),
    v(0, 40, 40),
    v(0, 3, 40),
    v(0, 3, -40),
    v(0, 3.2, -0.2),
  ];
  return [...fixed, ...noisy];
}

function segments(pose: Pose) {
  return pose.positions
    .slice(1)
    .map((p, i) => p.clone().sub(pose.positions[i] as Vector3));
}

function lengths(points: Vector3[]) {
  return points.slice(1).map((p, i) => p.distanceTo(points[i] as Vector3));
}

function bend(a: Vector3, b: Vector3, axis: Vector3) {
  return Math.atan2(a.clone().cross(b).dot(axis), a.dot(b));
}

const solvers = [
  ["finger", finger],
  ["outer finger", outerFinger],
] as const;

describe.each(solvers)("%s", (_, solve) => {
  test("keeps every bone at its anatomical length", () => {
    const rest = lengths(fingerRest);
    for (const target of targets())
      lengths(solve(fingerRest, target, down).positions).forEach(
        (length, i) => {
          expect(length).toBeCloseTo(rest[i] as number, 9);
        },
      );
  });

  test("bends PIP and DIP only as flexion-only hinges", () => {
    for (const target of targets()) {
      const [d1, d2, d3] = segments(solve(fingerRest, target, down)).slice(
        1,
      ) as [Vector3, Vector3, Vector3];
      const side = d1.clone().cross(down).normalize();
      const plane = d1.clone().cross(down).cross(d1).normalize();
      const pip = bend(d1, d2, side);
      const dip = bend(d2, d3, side);
      expect(pip).toBeGreaterThanOrEqual(-1e-6);
      expect(pip).toBeLessThanOrEqual(LIMITS.pip[1] + 1e-6);
      expect(dip).toBeGreaterThanOrEqual(-1e-6);
      expect(dip).toBeLessThanOrEqual(LIMITS.dip[1] + 1e-6);
      for (const d of [d2, d3]) expect(d.dot(side)).toBeCloseTo(0, 9);
      expect(plane.dot(side)).toBeCloseTo(0, 9);
    }
  });

  test("keeps MCP flexion and abduction inside their limits", () => {
    const limit = solve === finger ? 13 : 17;
    for (const target of targets()) {
      const d1 = segments(solve(fingerRest, target, down))[1] as Vector3;
      const flat = d1.clone().addScaledVector(down, -d1.dot(down));
      const yaw = Math.atan2(flat.x * -1, flat.y);
      expect(Math.abs(yaw)).toBeLessThanOrEqual((limit + 1e-6) * DEG);
      const flexion = Math.asin(d1.dot(down) / d1.length());
      expect(flexion).toBeGreaterThanOrEqual(LIMITS.mcpFlexion[0] - 1e-6);
      expect(flexion).toBeLessThanOrEqual(LIMITS.mcpFlexion[1] + 1e-6);
    }
  });

  test("never inverts or twists a finger", () => {
    const across = v(1, 0, 0);
    for (const target of targets()) {
      const pose = solve(fingerRest, target, down);
      const d1 = segments(pose)[1] as Vector3;
      expect(d1.y).toBeGreaterThan(0);
      for (const q of pose.rotations) {
        expect(q.length()).toBeCloseTo(1, 9);
        expect(across.clone().applyQuaternion(q).dot(down)).toBeCloseTo(0, 9);
      }
      pose.positions.forEach((p) => {
        expect(Number.isFinite(p.length())).toBe(true);
      });
    }
  });

  test("reaches a target inside the finger's range", () => {
    const pose = solve(fingerRest, v(0, 3.2, -1.2), down);
    expect(pose.positions.at(-1)?.distanceTo(v(0, 3.2, -1.2))).toBeLessThan(
      0.01,
    );
  });
});

describe.each(solvers)("%s arch", (_, solve) => {
  test("keeps a PIP and DIP arch for distant targets", () => {
    for (const target of targets()) {
      const [, , d2, d3] = segments(solve(fingerRest, target, down)) as [
        Vector3,
        Vector3,
        Vector3,
        Vector3,
      ];
      const d1 = segments(solve(fingerRest, target, down))[1] as Vector3;
      const side = d1.clone().cross(down).normalize();
      expect(bend(d1, d2, side)).toBeGreaterThanOrEqual(LIMITS.pip[0] - 1e-6);
      expect(bend(d2, d3, side)).toBeGreaterThanOrEqual(LIMITS.dip[0] - 1e-6);
    }
  });
});

test("keeps the hinge angles independent of the rest pose", () => {
  const tilted = fingerRest.map((p) => p.clone());
  tilted[3]?.setZ(-0.16);
  const pose = finger(tilted, v(0, 9, -1), down);
  const [, proximal, middle, distal] = segments(pose) as [
    Vector3,
    Vector3,
    Vector3,
    Vector3,
  ];
  expect(proximal.angleTo(middle)).toBeCloseTo(LIMITS.pip[0], 6);
  expect(middle.angleTo(distal)).toBeCloseTo(LIMITS.dip[0], 6);
});

test("reaches a wide chord without stretching the phalanges", () => {
  const goal = v(0.94, 3.1, -1);
  const relaxed = finger(fingerRest, goal, down);
  const spread = chordFinger(fingerRest, goal, down);
  expect(relaxed.positions.at(-1)?.distanceTo(goal)).toBeGreaterThan(0.2);
  expect(spread.positions.at(-1)?.distanceTo(goal)).toBeLessThan(0.01);
  lengths(spread.positions).forEach((length, i) => {
    expect(length).toBeCloseTo(lengths(fingerRest)[i] as number, 9);
  });
});

describe("thumb", () => {
  test("keeps a gentle IP curl for distant targets", () => {
    for (const target of targets()) {
      const [, r1, r2] = thumb(thumbRest, target, down).rotations as [
        Quaternion,
        Quaternion,
        Quaternion,
        Quaternion,
      ];
      expect(r2.angleTo(r1)).toBeGreaterThanOrEqual(LIMITS.thumbIp[0] - 1e-6);
    }
  });

  test("keeps bone lengths and joint limits under noisy targets", () => {
    const rest = lengths(thumbRest);
    for (const target of targets()) {
      const pose = thumb(thumbRest, target, down);
      lengths(pose.positions).forEach((length, i) => {
        expect(length).toBeCloseTo(rest[i] as number, 9);
      });
      const [swing, r1, r2, r3] = pose.rotations as [
        Quaternion,
        Quaternion,
        Quaternion,
        Quaternion,
      ];
      expect(swing.angleTo(new Quaternion())).toBeLessThanOrEqual(
        LIMITS.thumbCone + 1e-6,
      );
      expect(r1.angleTo(swing)).toBeLessThanOrEqual(LIMITS.thumbMcp[1] + 1e-6);
      expect(r2.angleTo(r1)).toBeLessThanOrEqual(LIMITS.thumbIp[1] + 1e-6);
      expect(r3.angleTo(r2)).toBeLessThan(1e-6);
    }
  });
});

describe("thumb naturalness", () => {
  const config = {
    ...DEFAULT_THUMB,
    coneRad: (22 * Math.PI) / 180,
    ipMin: (8 * Math.PI) / 180,
    ipMax: (64 * Math.PI) / 180,
  };

  test("tracks the observed side of the thumb bend without moving the goal", () => {
    const target = v(0, 2.22, -0.4);
    for (const side of [-1, 1]) {
      const pose = opposedThumb(thumbRest, target, down, v(side, 0, 0), config);
      expect((pose.positions[1] as Vector3).x * side).toBeLessThan(0);
      expect(pose.positions.at(-1)?.distanceTo(target)).toBeLessThan(0.001);
    }
  });

  test("keeps the thumb stable at the base and at extreme reaches", () => {
    const rest = lengths(thumbRest);
    for (const target of targets()) {
      const pose = opposedThumb(thumbRest, target, down, v(1, 0, 0), config);
      lengths(pose.positions).forEach((length, i) => {
        expect(length).toBeCloseTo(rest[i] as number, 9);
      });
      expect(pose.rotations[0]?.angleTo(new Quaternion())).toBeLessThanOrEqual(
        66 * DEG + 1e-6,
      );
      for (const q of pose.rotations) expect(q.length()).toBeCloseTo(1, 9);
    }
  });

  test("defaults to the natural pianist limits", () => {
    expect(LIMITS.thumbCone).toBeCloseTo((22 * Math.PI) / 180);
    expect(LIMITS.thumbMcp[0]).toBeCloseTo((2 * Math.PI) / 180);
    expect(LIMITS.thumbIp[1]).toBeCloseTo((64 * Math.PI) / 180);
    expect(LIMITS.thumbDownBias).toBe(0.35);
    expect(DEFAULT_THUMB.tuck).toBe(0);
    expect(DEFAULT_THUMB.curlBias).toBe(0);
  });

  test("matches the default call when given the default config", () => {
    for (const target of targets()) {
      const a = thumb(thumbRest, target, down);
      const b = thumb(thumbRest, target, down, DEFAULT_THUMB);
      expect(
        b.positions.at(-1)?.distanceTo(a.positions.at(-1) as Vector3),
      ).toBe(0);
    }
  });

  test("a tighter cone limits the swing", () => {
    const narrow = { ...config, coneRad: 0.05 };
    for (const target of targets()) {
      const swing = thumb(thumbRest, target, down, narrow).rotations[0];
      expect(swing?.angleTo(new Quaternion())).toBeLessThanOrEqual(0.05 + 1e-6);
    }
  });

  test("tuck pulls the swing back toward the rest direction", () => {
    const target = v(3, 2, 1);
    const free = thumb(thumbRest, target, down, config).rotations[0];
    const tucked = thumb(thumbRest, target, down, { ...config, tuck: 0.65 })
      .rotations[0];
    expect(tucked?.angleTo(new Quaternion())).toBeLessThan(
      free?.angleTo(new Quaternion()) as number,
    );
  });

  test("clamps tuck and keeps the IP within its range for any curl bias", () => {
    const target = v(1, 3, 0.5);
    for (const curlBias of [-5, 0, 5]) {
      const pose = thumb(thumbRest, target, down, {
        ...config,
        tuck: 4,
        curlBias,
      });
      const [, r1, r2] = pose.rotations as [Quaternion, Quaternion, Quaternion];
      expect(r2.angleTo(r1)).toBeGreaterThanOrEqual(config.ipMin - 1e-6);
      expect(r2.angleTo(r1)).toBeLessThanOrEqual(config.ipMax + 1e-6);
    }
  });
});

describe("planar", () => {
  test("clamps the lead angle to the base limit", () => {
    const links = [{ length: 1, tilt: 0 }];
    const [lead] = planar(links, () => [], { x: 0, y: 5 }, [0, 0.1]);
    expect(lead).toBe(0.1);
  });
});

describe("clamp", () => {
  test("limits values and treats NaN as zero", () => {
    expect(clamp(5, [-1, 1])).toBe(1);
    expect(clamp(-5, [-1, 1])).toBe(-1);
    expect(clamp(Number.NaN, [-1, 1])).toBe(0);
  });
});

describe("palm", () => {
  const joints = (overrides: Record<number, [number, number, number]>) =>
    Array.from({ length: 21 }, (_, i) => {
      const [x, y, z] = overrides[i] ?? [0, 0, 0];
      return { x, y, z };
    });

  test("stays neutral without a full hand", () => {
    expect(palm([]).angleTo(new Quaternion())).toBe(0);
  });

  test("clamps yaw and roll for extreme landmarks", () => {
    const wild = joints({
      0: [0, 0, 5],
      5: [-1, 40, 0],
      9: [90, 0, 4.9],
      17: [1, -40, 0],
    });
    const euler = new Euler().setFromQuaternion(palm(wild));
    expect(Math.abs(euler.y)).toBeLessThanOrEqual(0.22 + 1e-9);
    expect(Math.abs(euler.z)).toBeLessThanOrEqual(0.14 + 1e-9);
    expect(Math.abs(euler.x)).toBeLessThan(1e-9);
  });

  test("uses the height of the middle knuckle for bounded wrist pitch", () => {
    const tilt = (height: number) =>
      new Euler().setFromQuaternion(
        palm(joints({ 0: [2, 1, 5], 9: [2, height, 3] })),
      ).x;
    expect(tilt(1.2)).toBeCloseTo(Math.atan(0.1) / 2);
    expect(tilt(-1)).toBeCloseTo(-0.14);
  });

  test("keeps a flat hand level", () => {
    const flat = joints({
      0: [2, 0, 5],
      5: [1, 0, 3],
      9: [2, 0, 3],
      17: [4, 0, 3],
    });
    expect(palm(flat).angleTo(new Quaternion())).toBeLessThan(1e-9);
  });

  test("mirrors for a left hand", () => {
    const left = joints({
      0: [2, 0, 5],
      5: [4, 0, 3],
      9: [2, 0, 3],
      17: [1, 0, 3],
    });
    expect(palm(left).angleTo(new Quaternion())).toBeLessThan(1e-9);
  });
});
