import { expect, it } from "vitest";
import { nominal } from "./camera";
import { poseFilter, tierOf } from "./pose-filter";

const start = nominal();
const radians = (degrees: number) => (degrees * Math.PI) / 180;

function moved(mm: number, degrees = 0) {
  return {
    ...start,
    center: { ...start.center, x: start.center.x + mm },
    angles: { ...start.angles, y: radians(degrees) },
  };
}

function locked() {
  const filter = poseFilter();
  filter.update("aruco2", start);
  return filter;
}

it("maps the tag count to a confidence tier", () => {
  expect(tierOf(1)).toBe("aruco1");
  expect(tierOf(2)).toBe("aruco2");
  expect(tierOf(4)).toBe("aruco2");
});

it("accepts the first pose without change", () => {
  const filter = poseFilter();
  expect(filter.tier()).toBe("stickers");
  expect(filter.update("stickers", start)).toBe(start);
  expect(filter.pinned()).toBe(false);
});

it("keeps the pose in the deadband", () => {
  const filter = locked();
  expect(filter.update("aruco2", moved(0.9, 0.19))).toBe(start);
  expect(filter.pinned()).toBe(true);
});

it("leaves the deadband when the angle alone is large enough", () => {
  const filter = locked();
  const pose = filter.update("aruco2", moved(0.5, 0.5));
  expect(pose).not.toBe(start);
});

it("glides toward a normal shift with a low-pass blend", () => {
  const filter = locked();
  const first = filter.update("aruco2", moved(20));
  expect(first.center.x - start.center.x).toBeCloseTo(5);
  const second = filter.update("aruco2", moved(20));
  expect(second.center.x - start.center.x).toBeCloseTo(5 + 0.25 * 15);
});

it("blends a normal rotation", () => {
  const filter = locked();
  const pose = filter.update("aruco2", moved(0, 4));
  expect(pose.angles.y).toBeCloseTo(radians(1));
});

it("does not snap on a single large jump", () => {
  const filter = locked();
  expect(filter.update("aruco2", moved(60))).toBe(start);
  expect(filter.update("aruco2", moved(0, 10))).toBe(start);
});

it("accepts a relocalization after five agreeing observations", () => {
  const filter = locked();
  const goal = moved(60);
  for (let i = 0; i < 4; i++) expect(filter.update("aruco2", goal)).toBe(start);
  expect(filter.update("aruco2", moved(62))).toEqual(moved(62));
  expect(filter.update("aruco2", moved(62))).toEqual(moved(62));
});

it("restarts the count when a candidate disagrees", () => {
  const filter = locked();
  for (let i = 0; i < 3; i++) filter.update("aruco2", moved(60));
  expect(filter.update("aruco2", moved(100))).toBe(start);
  for (let i = 0; i < 3; i++)
    expect(filter.update("aruco2", moved(60))).toBe(start);
  expect(filter.update("aruco2", moved(60))).toBe(start);
  expect(filter.update("aruco2", moved(60)).center.x).toBeCloseTo(60);
});

it("drops the candidate when a small shift arrives", () => {
  const filter = locked();
  for (let i = 0; i < 4; i++) filter.update("aruco2", moved(60));
  expect(filter.update("aruco2", moved(0.5))).toBe(start);
  expect(filter.update("aruco2", moved(60))).toBe(start);
  for (let i = 0; i < 3; i++) filter.update("aruco2", moved(60));
  expect(filter.update("aruco2", moved(60)).center.x).toBeCloseTo(60);
});

it("drops the candidate when a normal shift arrives", () => {
  const filter = locked();
  for (let i = 0; i < 4; i++) filter.update("aruco2", moved(60));
  filter.update("aruco2", moved(10));
  expect(filter.update("aruco2", moved(60))).not.toEqual(moved(60));
});

it("never lets a degraded tier overwrite a locked aruco2 pose", () => {
  const filter = locked();
  for (let i = 0; i < 8; i++) {
    expect(filter.update("aruco1", moved(60))).toBe(start);
    expect(filter.update("stickers", moved(10))).toBe(start);
  }
  expect(filter.tier()).toBe("aruco2");
});

it("counts agreements per tier below aruco2", () => {
  const filter = poseFilter();
  filter.update("aruco1", start);
  for (let i = 0; i < 4; i++) filter.update("aruco1", moved(60));
  expect(filter.update("stickers", moved(60))).toBe(start);
  for (let i = 0; i < 4; i++)
    expect(filter.update("aruco1", moved(60))).toBe(start);
  expect(filter.update("aruco1", moved(60))).toEqual(moved(60));
});

it("smooths a lower tier when aruco2 is not locked", () => {
  const filter = poseFilter();
  filter.update("aruco1", start);
  const pose = filter.update("stickers", moved(8));
  expect(pose.center.x - start.center.x).toBeCloseTo(2);
  expect(filter.tier()).toBe("aruco1");
});

it("upgrades at once to a higher tier", () => {
  const filter = poseFilter();
  filter.update("stickers", start);
  expect(filter.update("aruco1", moved(40))).toEqual(moved(40));
  expect(filter.tier()).toBe("aruco1");
  expect(filter.update("aruco2", moved(80))).toEqual(moved(80));
  expect(filter.pinned()).toBe(true);
});

it("takes an external pose and resets", () => {
  const filter = locked();
  filter.set(moved(30));
  expect(filter.update("aruco2", moved(30.5))).toEqual(moved(30));
  filter.reset();
  expect(filter.pinned()).toBe(false);
  expect(filter.update("stickers", moved(90))).toEqual(moved(90));
});

it("holds a keys pose still and ignores single outliers", () => {
  const filter = poseFilter();
  filter.update("aruco2", moved(80));
  expect(filter.update("keys", start)).toBe(start);
  expect(filter.pinned()).toBe(true);
  for (const mm of [3.9, -3, 12, 0.5, -20, 6, 2])
    expect(filter.update("keys", moved(mm, 0.2))).toBe(start);
  for (let i = 0; i < 8; i++)
    expect(filter.update("aruco2", moved(80))).toBe(start);
  expect(filter.tier()).toBe("keys");
});

it("follows a moved camera after five agreeing keys poses", () => {
  const filter = poseFilter();
  filter.update("keys", start);
  for (let i = 0; i < 4; i++)
    expect(filter.update("keys", moved(60 + i))).toBe(start);
  expect(filter.update("keys", moved(62))).toEqual(moved(62));
  filter.reset();
  expect(filter.update("keys", moved(90))).toEqual(moved(90));
});
