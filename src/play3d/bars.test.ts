import { Mesh, MeshPhysicalMaterial } from "three";
import { describe, expect, it } from "vitest";
import { colourOf } from "../notes/colours";
import type { FallingNote } from "../render/layout";
import { keyX } from "../hand/layout";
import { createFakeSource } from "../../test/support/fake-canvas";
import {
  BAR_HEIGHT,
  BAR_LIFT,
  BLACK_BAR_RISE,
  DOT_MARGIN,
  LARGE_WIDTH,
  MAX_BARS,
  NORMAL_WIDTH,
  barLift,
  barWidth,
  createBarPool,
  type BarPoolOptions,
  dotOffset,
} from "./bars";
import { createBadges } from "./badges";
import { NO_LABELS, createLabels } from "./labels";
import { FAR_Z, HIT_Z, UNITS_PER_SECOND } from "./timing";

const frame = (
  notes: FallingNote[],
  songSec: number,
  extra: { hints?: boolean; large?: boolean } = {},
) => ({
  notes,
  songSec,
  hints: extra.hints ?? false,
  large: extra.large ?? false,
});

const note = (pitch: number, startSec: number, durationSec = 1) => ({
  pitch,
  startSec,
  durationSec,
});

const slotsOf = (pool: ReturnType<typeof createBarPool>) =>
  pool.group.children.filter((child) => child.visible);

describe("bar placement", () => {
  it("puts a bar in the lane of its pitch with its front end on the hit line", () => {
    const pool = createBarPool(NO_LABELS);
    pool.update(frame([note(64, 5, 2)], 5));
    const [slot] = slotsOf(pool);
    expect(slot?.position.x).toBe(keyX(64));
    const body = slot?.children[0] as Mesh;
    const front = (slot?.position.z ?? 0) + body.scale.z / 2;
    expect(front).toBeCloseTo(HIT_Z, 10);
    expect(body.scale.z).toBeCloseTo(2 * UNITS_PER_SECOND, 10);
    expect(pool.snapshot()).toEqual([
      {
        pitch: 64,
        frontZ: HIT_Z,
        backZ: HIT_Z - 2 * UNITS_PER_SECOND,
        x: keyX(64),
        finger: null,
        hand: null,
        sourceIndex: 0,
      },
    ]);
  });

  it("moves the bar towards the player as the song time grows", () => {
    const pool = createBarPool(NO_LABELS);
    const notes = [note(64, 5)];
    pool.update(frame(notes, 2));
    const early = pool.snapshot()[0]?.frontZ ?? 0;
    pool.update(frame(notes, 3));
    const later = pool.snapshot()[0]?.frontZ ?? 0;
    expect(later - early).toBeCloseTo(UNITS_PER_SECOND, 10);
    expect(early).toBeGreaterThan(FAR_Z);
  });

  it("holds a stopped bar with its front end on the hit line", () => {
    const pool = createBarPool(NO_LABELS);
    const notes = [note(64, 5)];
    for (let index = 0; index < 4; index += 1) pool.update(frame(notes, 5));
    expect(pool.snapshot()[0]?.frontZ).toBe(HIT_Z);
  });

  it("clips the bar at the hit line and drops it at the end of the note", () => {
    const pool = createBarPool(NO_LABELS);
    const notes = [note(64, 5, 2)];
    pool.update(frame(notes, 6));
    const clipped = pool.snapshot()[0];
    expect(clipped?.frontZ).toBe(HIT_Z);
    expect(HIT_Z - (clipped?.backZ ?? 0)).toBeCloseTo(UNITS_PER_SECOND, 10);
    pool.update(frame(notes, 7));
    expect(pool.snapshot()).toEqual([]);
    expect(slotsOf(pool)).toHaveLength(0);
  });

  it("shows only the notes that are on the track", () => {
    const pool = createBarPool(NO_LABELS);
    pool.update(frame([note(60, 1), note(62, 5), note(64, 20)], 2));
    expect(pool.snapshot().map((bar) => bar.pitch)).toEqual([62]);
    pool.update(null);
    expect(slotsOf(pool)).toHaveLength(0);
  });

  it("skips a pitch that has no lane", () => {
    const pool = createBarPool(NO_LABELS);
    pool.update(frame([note(20, 1)], 1));
    expect(pool.snapshot()).toEqual([]);
  });

  it("uses a fixed pool and ignores the bars over the limit", () => {
    const pool = createBarPool(NO_LABELS);
    const notes = Array.from({ length: MAX_BARS + 10 }, () => note(60, 1));
    const before = pool.group.children.length;
    pool.update(frame(notes, 1));
    expect(pool.group.children).toHaveLength(before);
    expect(before).toBe(MAX_BARS);
    expect(pool.snapshot()).toHaveLength(MAX_BARS);
  });

  it("reuses the same meshes in every frame", () => {
    const pool = createBarPool(NO_LABELS);
    const first = [...pool.group.children];
    const notes = [note(60, 1), note(62, 2)];
    pool.update(frame(notes, 0));
    pool.update(frame(notes, 1));
    expect(pool.group.children).toEqual(first);
  });
});

describe("bar look", () => {
  it("shares one unlit material for each colour", () => {
    const pool = createBarPool(NO_LABELS);
    pool.update(frame([note(60, 1), note(72, 1), note(62, 1)], 1));
    const materials = slotsOf(pool).map(
      (slot) => (slot.children[0] as Mesh).material as MeshPhysicalMaterial,
    );
    expect(materials[0]).toBeInstanceOf(MeshPhysicalMaterial);
    expect(materials[0]?.clearcoat).toBe(0.25);
    expect(materials[0]?.emissiveIntensity).toBe(0.22);
    expect(materials[0]).toBe(materials[1]);
    expect(materials[0]).not.toBe(materials[2]);
    expect(materials[0]?.color.getHexString()).toBe(
      colourOf(60).slice(1).toLowerCase(),
    );
  });

  it("makes a black-key bar dark and a little higher", () => {
    const pool = createBarPool(NO_LABELS);
    pool.update(frame([note(61, 1)], 1));
    const [slot] = slotsOf(pool);
    const material = (slot?.children[0] as Mesh)
      .material as MeshPhysicalMaterial;
    expect(material.color.getHexString()).toBe(
      colourOf(61).slice(1).toLowerCase(),
    );
    expect(slot?.position.y).toBe(BAR_LIFT + BLACK_BAR_RISE);
    expect(slot?.position.x).toBeCloseTo(1 - 2 / 22.8);
    expect(barLift(60)).toBe(BAR_LIFT);
    expect(BAR_HEIGHT).toBeGreaterThan(0);
  });

  it("lets the bars cast shadows", () => {
    const pool = createBarPool(NO_LABELS);
    const body = pool.group.children[0]?.children[0] as Mesh;
    expect(body.castShadow).toBe(true);
  });

  it("makes the large style wider", () => {
    expect(barWidth(60, true)).toBe(LARGE_WIDTH.white);
    expect(barWidth(60, false)).toBe(NORMAL_WIDTH.white);
    expect(barWidth(61, true)).toBe(LARGE_WIDTH.black);
    expect(LARGE_WIDTH.white).toBeGreaterThan(NORMAL_WIDTH.white);
    const pool = createBarPool(NO_LABELS);
    pool.update(frame([note(60, 1)], 1, { large: true }));
    const [slot] = slotsOf(pool);
    expect((slot?.children[0] as Mesh).scale.x).toBe(LARGE_WIDTH.white);
  });

  it("puts the white dot of middle C on the top of its bar only", () => {
    const pool = createBarPool(NO_LABELS);
    pool.update(frame([note(60, 1, 2), note(62, 1, 2)], 1));
    const [middle, other] = slotsOf(pool);
    expect(middle?.children[2]?.visible).toBe(true);
    expect(other?.children[2]?.visible).toBe(false);
    expect(middle?.children[2]?.position.y).toBeGreaterThan(BAR_HEIGHT);
    expect(middle?.children[2]?.position.z).toBeCloseTo(
      -UNITS_PER_SECOND + DOT_MARGIN,
    );
  });

  it("keeps the dot on a short bar", () => {
    expect(dotOffset(0.2)).toBeCloseTo(0.1);
    expect(dotOffset(5)).toBe(DOT_MARGIN);
  });
});

const fakeCanvas = () => createFakeSource();

describe("bar labels", () => {
  const labels = createLabels(fakeCanvas);

  it("shows the solfege label on the top when hints are on", () => {
    const pool = createBarPool(labels);
    pool.update(frame([note(60, 1, 2)], 1, { hints: true }));
    const [slot] = slotsOf(pool);
    const label = slot?.children[1] as Mesh;
    expect(label.visible).toBe(true);
    expect(label.material).toBe(labels.material(60, false));
    expect(label.position.y).toBeGreaterThan(BAR_HEIGHT);
  });

  it("uses the large label in the large style", () => {
    const pool = createBarPool(labels);
    pool.update(frame([note(62, 1, 2)], 1, { hints: true, large: true }));
    const label = slotsOf(pool)[0]?.children[1] as Mesh;
    expect(label.material).toBe(labels.material(62, true));
  });

  it("hides the label without hints, on a black key and on a short bar", () => {
    const pool = createBarPool(labels);
    pool.update(
      frame([note(60, 1, 2), note(61, 1, 2), note(62, 1, 0.05)], 1, {
        hints: true,
      }),
    );
    const [, black, short] = slotsOf(pool);
    expect((black?.children[1] as Mesh).visible).toBe(false);
    expect((short?.children[1] as Mesh).visible).toBe(false);
    pool.update(frame([note(60, 1, 2)], 1, { hints: false }));
    expect((slotsOf(pool)[0]?.children[1] as Mesh).visible).toBe(false);
  });
});

describe("finger badge on a bar", () => {
  const notes = [note(60, 5, 3), note(62, 5, 3)];
  const withFinger = (index: number, number: number, songSec = 5) => ({
    ...frame(notes, songSec),
    finger: { index, number },
  });

  it("shows the number on the front end of the bar of the current note only", () => {
    const pool = createBarPool(NO_LABELS, createBadges(fakeCanvas));
    pool.update(withFinger(1, 3));
    const [first, second] = slotsOf(pool);
    expect(first?.children[3]?.visible).toBe(false);
    const badge = second?.children[3] as Mesh;
    expect(badge.visible).toBe(true);
    expect(badge.position.z).toBeGreaterThan(0);
    expect(pool.snapshot().map((bar) => bar.finger)).toEqual([null, 3]);
  });

  it("uses a different badge texture for each finger number", () => {
    const pool = createBarPool(NO_LABELS, createBadges(fakeCanvas));
    pool.update(withFinger(0, 1));
    const one = (slotsOf(pool)[0]?.children[3] as Mesh).material;
    pool.update(withFinger(0, 5));
    const five = (slotsOf(pool)[0]?.children[3] as Mesh).material;
    expect(one).not.toBe(five);
  });

  it("uses a different badge texture for each hand, and reports the hand", () => {
    const pool = createBarPool(NO_LABELS, createBadges(fakeCanvas));
    const withHand = (hand: "L" | "R") => ({
      ...withFinger(0, 2),
      finger: { index: 0, number: 2, hand },
    });
    pool.update(withHand("L"));
    const left = (slotsOf(pool)[0]?.children[3] as Mesh).material;
    expect(pool.snapshot()[0]?.hand).toBe("L");
    pool.update(withHand("R"));
    const right = (slotsOf(pool)[0]?.children[3] as Mesh).material;
    expect(pool.snapshot()[0]?.hand).toBe("R");
    expect(left).not.toBe(right);
    pool.update(withFinger(0, 2));
    expect(pool.snapshot()[0]?.hand).toBeNull();
  });

  it("hides the badge when the bar is too short, or there is no badge texture", () => {
    const pool = createBarPool(NO_LABELS, createBadges(fakeCanvas));
    pool.update({
      ...frame([note(60, 5, 0.1)], 5),
      finger: { index: 0, number: 2 },
    });
    expect(slotsOf(pool)[0]?.children[3]?.visible).toBe(false);
    const bare = createBarPool(NO_LABELS);
    bare.update(withFinger(0, 2));
    expect(slotsOf(bare)[0]?.children[3]?.visible).toBe(false);
    expect(bare.snapshot()[0]?.finger).toBeNull();
  });

  it("moves the label back to leave room for the badge", () => {
    const pool = createBarPool(
      createLabels(fakeCanvas),
      createBadges(fakeCanvas),
    );
    pool.update({ ...withFinger(0, 2), hints: true });
    const label = slotsOf(pool)[0]?.children[1] as Mesh;
    expect(label.position.z).toBeLessThan(0);
    pool.update({ ...frame(notes, 5), hints: true });
    expect((slotsOf(pool)[0]?.children[1] as Mesh).position.z).toBe(0);
  });
});

describe("shake of a bar", () => {
  it("moves only the bar of the shaken note along x", () => {
    const pool = createBarPool(NO_LABELS);
    const notes = [note(60, 5), note(62, 5)];
    pool.update({ ...frame(notes, 5), sway: { index: 1, offset: 0.2 } });
    const [first, second] = slotsOf(pool);
    expect(first?.position.x).toBeCloseTo(0.5, 10);
    expect(second?.position.x).toBeCloseTo((keyX(62) ?? 0) + 0.2);
    pool.update(frame(notes, 5));
    expect(slotsOf(pool)[1]?.position.x).toBeCloseTo(1.5, 10);
  });
});

describe("bar pool options", () => {
  const pool = (options: BarPoolOptions) =>
    createBarPool(NO_LABELS, undefined, options);

  it("records the source index of each placed note", () => {
    const bars = createBarPool(NO_LABELS);
    bars.update(frame([note(61, 50), note(60, 0), note(62, 0)], 0));
    expect(bars.snapshot().map((bar) => bar.sourceIndex)).toEqual([1, 2]);
  });

  it("supports pitches outside the lesson range", () => {
    const bars = pool({ pitches: [36, 96] });
    bars.update(frame([note(36, 0), note(96, 0), note(60, 0)], 0));
    expect(bars.snapshot().map((bar) => bar.pitch)).toEqual([36, 96]);
  });

  it("limits the pool to the capacity", () => {
    const bars = pool({ capacity: 1 });
    bars.update(frame([note(60, 0), note(62, 0)], 0));
    expect(bars.snapshot()).toHaveLength(1);
    expect(bars.group.children).toHaveLength(1);
  });

  it("rejects an unsupported pitch in strict mode", () => {
    const bars = pool({ strict: true });
    expect(() => {
      bars.update(frame([note(37, 0)], 0));
    }).toThrow("Unsupported bar pitch 37");
  });

  it("ignores an unsupported pitch off the track in strict mode", () => {
    const bars = pool({ strict: true });
    bars.update(frame([note(37, 500)], 0));
    expect(bars.snapshot()).toEqual([]);
  });

  it("rejects an overflow in strict mode", () => {
    const bars = pool({ strict: true, capacity: 1 });
    expect(() => {
      bars.update(frame([note(60, 0), note(62, 0)], 0));
    }).toThrow("More than 1 bars are active");
  });

  it("accepts a full pool in strict mode", () => {
    const bars = pool({ strict: true, capacity: 2 });
    bars.update(frame([note(60, 0), note(62, 0)], 0));
    expect(bars.snapshot()).toHaveLength(2);
  });
});
