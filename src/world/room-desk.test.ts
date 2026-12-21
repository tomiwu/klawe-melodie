import { expect, it } from "vitest";
import {
  buildDesk,
  DESK_FALLBACK_COLOR,
  DESK_FALLBACK_Y,
  deskSpec,
  fitDesk,
  roomPalette,
  WALL_FALLBACK_COLOR,
  wallColor,
} from "./room-desk";

type Row = [number, number, number, number, number, number];

function cloud(rows: Row[]) {
  return {
    positionsMm: new Float32Array(rows.flatMap((r) => r.slice(0, 3))),
    rgb: new Uint8Array(rows.flatMap((r) => r.slice(3))),
  };
}

function desk(count: number, y: number): Row[] {
  return Array.from({ length: count }, (_, i) => [
    -600 + i * 20,
    y + (i % 3) - 1,
    100,
    120,
    90,
    60,
  ]);
}

const wall: Row[] = Array.from({ length: 10 }, (_, i) => [
  i,
  300,
  -600,
  10,
  20,
  30,
]);

it("uses the fallback height without a cloud or without enough support", () => {
  expect(fitDesk()).toBeUndefined();
  expect(fitDesk(cloud(desk(5, -100)))).toBeUndefined();
  expect(roomPalette().y).toBe(DESK_FALLBACK_Y);
});

it("rejects scattered heights", () => {
  const scattered: Row[] = Array.from({ length: 60 }, (_, i) => [
    -600 + i * 5,
    -160 + (i % 6) * 20,
    100,
    1,
    2,
    3,
  ]);
  expect(fitDesk(cloud(scattered))).toBeUndefined();
});

it("fits the dominant desk height ignoring the keyboard footprint", () => {
  const onKeyboard: Row[] = Array.from({ length: 80 }, (_, i) => [
    i,
    -70,
    -100,
    0,
    0,
    0,
  ]);
  const fit = fitDesk(cloud([...desk(40, -110), ...onKeyboard]));
  expect(fit?.y).toBeCloseTo(-110, 0);
  expect(fit?.inliers).toHaveLength(40);
});

it("samples desk and wall colours", () => {
  const palette = roomPalette(cloud([...desk(40, -100), ...wall]));
  expect(palette.desk).toBe((120 << 16) + (90 << 8) + 60);
  expect(palette.wall).toBe((10 << 16) + (20 << 8) + 30);
  expect(roomPalette(cloud(desk(40, -100))).wall).toBe(WALL_FALLBACK_COLOR);
  expect(wallColor()).toBe(WALL_FALLBACK_COLOR);
  expect(roomPalette().desk).toBe(DESK_FALLBACK_COLOR);
});

it("extrapolates a slab, four legs and a closed enclosure", () => {
  const spec = deskSpec();
  const slab = spec.boxes.find((part) => part.name === "slab");
  expect(slab?.max).toEqual({ x: 700, y: -82, z: 280 });
  expect(slab?.min).toEqual({ x: -700, y: -112, z: -420 });
  const legs = spec.boxes.filter((part) => part.name.startsWith("leg"));
  expect(legs).toHaveLength(4);
  for (const leg of legs) expect(leg.min.y).toBe(-82 - 720);
  const names = spec.panels.map((panel) => panel.name);
  expect(names).toEqual(["wall-back", "wall-left", "wall-right", "floor"]);
  expect(spec.panels[0]?.center.z).toBe(-900);
  expect(spec.panels[2]?.center.x).toBe(1400);
  expect(spec.panels[3]?.center.y).toBe(-82 - 720);
});

it("builds one mesh per box and panel", () => {
  const group = buildDesk();
  expect(group.children).toHaveLength(9);
});
