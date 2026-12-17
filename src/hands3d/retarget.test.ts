import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fixtureFrame } from "../camera/fixture";
import { detectKeyboard } from "../camera/detect";
import { decode } from "jpeg-js";
import { bind } from "./rig";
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
  expect(map.depth(point(0.8))).toBeCloseTo(0, 1);
  const fused = keyboardMap(
    { low, high: { point: point(0.54), pitch: 72 } },
    d,
  );
  expect(fused.step).toBeLessThan(-0.034);
  expect(fused.step).toBeGreaterThan(-0.26 / 7);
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
      follower(name === "left" ? "L" : "R")(
        fixtureFrame(100, 100),
        keyboardMap(null, null),
        100,
      ),
    );
    expect(tip?.position).not.toEqual(before);
    expect(palm?.position).toEqual(base);
    expect(scene.getObjectByName("wrist")?.position.y).toBeGreaterThan(0.05);
  }
});
