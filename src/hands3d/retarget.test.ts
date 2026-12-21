import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fixtureFrame } from "../camera/fixture";
import { detectKeyboard } from "../camera/detect";
import { decode } from "jpeg-js";
import { bind } from "./rig";
import { detector } from "../tracking/detection";
import { keyAt } from "../world/keys";
import { keyboardMap, follower } from "./retarget";

test("calibration determines direction and overrides large spacing errors", () => {
  const d = detectKeyboard(
    decode(readFileSync("test/fixtures/camera/cam-1.jpg")),
  );
  const point = (x: number) => ({ x, y: 0.86 });
  const low = { point: point(0.8), pitch: 60 };
  const map = keyboardMap({ low, high: { point: point(0.1), pitch: 72 } }, d);
  expect(map.error).toBeGreaterThan(0.1);
  expect(map.x(point(0.7))).toBeCloseTo(1.5);
  expect(map.depth({ x: 0.5, y: d.top / d.height })).toBeGreaterThan(0.8);
  expect(map.depth({ x: 0.5, y: d.bottom / d.height })).toBeLessThan(-0.8);
  const fused = keyboardMap(
    { low, high: { point: point(0.54), pitch: 72 } },
    d,
  );
  expect(fused.step).toBeLessThan(0);
  expect(fused.x(point(0.8))).toBeCloseTo(0.5);
  expect(fused.x(point(0.54))).toBeCloseTo(7.5);
  expect(keyboardMap({ low, high: low }, d).step).toBeGreaterThan(0);
});

test("interpolates wrist and bones and rests after 500 ms", () => {
  const map = keyboardMap(null, null);
  const move = follower("R");
  const a = move(fixtureFrame(100, 0), map, 100);
  const b = move(fixtureFrame(200, 3000), map, 200);
  expect(b.position.x).toBeGreaterThan(a.position.x);
  expect(b.position.x - a.position.x).toBeLessThan(0.181);
  expect(b.bones).toHaveLength(15);
  expect(b.bones[2]?.y).toBeLessThan(0);
  expect(move(null, map, 700).state).toBe("tracked");
  expect(move(null, map, 701).state).toBe("rest");
  expect(move(fixtureFrame(800, 0), map, 800).state).toBe("tracked");
  const frame = fixtureFrame(900, 0);
  expect(
    move(
      { ...frame, hands: frame.hands.map((h) => ({ ...h, score: 0.4 })) },
      map,
      900,
    ).state,
  ).toBe("tracked");
  expect(move(null, map, 1301).visible).toBe(false);
});

test("a mislabeled right hand cannot create a second skin", () => {
  const map = keyboardMap(null, null);
  const left = follower("L"),
    right = follower("R");
  const both = fixtureFrame(0, 0);
  const one = {
    atMs: 600,
    hands: both.hands.slice(1).map((h) => ({ ...h, side: "L" as const })),
  };
  expect(left(null, map, 0).visible).toBe(false);
  expect(right(one, map, 600).visible).toBe(true);
  expect(left(one, map, 600).visible).toBe(false);
  expect(left(fixtureFrame(610, 0), map, 610).visible).toBe(true);
  expect(left(null, map, 1111).visible).toBe(false);
});

test("small tip noise and wrist drift do not move a stationary hand", () => {
  const follow = follower("R"),
    map = keyboardMap(null, null);
  const frame = fixtureFrame(0, 0);
  const start = follow(frame, map, 0).position.x;
  const hands = frame.hands.map((h) => ({
    ...h,
    image: h.image?.map((p) => ({ ...p, x: p.x + 0.2 })) ?? [],
    tips: h.tips.map((p) => ({ ...p, x: p.x + 0.002 })),
  }));
  expect(follow({ hands, atMs: 80 }, map, 80).position.x).toBe(start);
  expect(
    follow(fixtureFrame(1000, 3000), map, 1000).position.x,
  ).toBeGreaterThan(start + 4);
});

test("only the assigned pad descends and release restores the wrist", async () => {
  for (const name of ["left", "right"]) {
    const data = new Uint8Array(readFileSync(`public/hands/${name}.glb`));
    const { scene } = await new GLTFLoader().parseAsync(data.buffer, "");
    const rig = bind(scene);
    const run = detector({ mirrored: false, offsetMs: 0 });
    const output = run({
      kind: "camera",
      seq: 1,
      receivedMs: 0,
      frame: fixtureFrame(0, 3000),
      estimatedTime: false,
    });
    rig.apply(output);
    const x = rig.root.position.x;
    const pitches =
      name === "left" ? [69, 67, 65, 64, 62] : [77, 79, 81, 83, 84];
    let seq = 1;
    const play = (pitch: number, v: number) =>
      rig.apply(
        run({
          kind: "midi",
          seq: ++seq,
          receivedMs: seq,
          event: { t: seq, data: [144, pitch, v] },
        }),
      );
    for (const [i, pitch] of pitches.entries()) {
      const pads = play(pitch, 90);
      const slope = Math.tan(keyAt(pitch, 1).angle);
      expect(pads[i]?.y).toBeCloseTo(-slope * (3 + Number(pads[i]?.z)), 2);
      expect(pads.filter((p) => p.y > 0)).toHaveLength(4);
      play(pitch, 0);
      expect(rig.root.position.x).toBeCloseTo(x, 0);
    }
    play(72, 90);
    expect(rig.root.position.x).toBeCloseTo(x, 0);
  }
});

test("both local skins deform from the fixture", async () => {
  for (const name of ["left", "right"]) {
    const data = new Uint8Array(readFileSync(`public/hands/${name}.glb`));
    const { scene } = await new GLTFLoader().parseAsync(data.buffer, "");
    const rig = bind(scene);
    const tip = scene.getObjectByName("index-finger-tip");
    const palm = scene.getObjectByName("middle-finger-metacarpal");
    const base = palm?.position.clone();
    const before = tip?.position.clone();
    rig.apply(
      detector({ mirrored: false, offsetMs: 0 })({
        kind: "camera",
        seq: 1,
        receivedMs: 100,
        frame: fixtureFrame(100, 100),
        estimatedTime: false,
      }),
    );
    expect(tip?.position).not.toEqual(before);
    expect(palm?.position).toEqual(base);
    expect(scene.getObjectByName("wrist")?.position.y).toBeGreaterThan(0.05);
  }
});
