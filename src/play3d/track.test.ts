import { MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import { colourOf } from "../notes/colours";
import { WHITE_PITCHES } from "../hand/layout";
import { HIT_Z } from "./timing";
import {
  HIT_LINE_DEPTH,
  PAD_MARGIN,
  createTrack,
  padColour,
  padSpan,
} from "./track";

const BACK = -3;

describe("pad span", () => {
  it("leaves a margin on each side of a white pad", () => {
    expect(padSpan(1, false)).toEqual({
      near: PAD_MARGIN,
      far: 1 - PAD_MARGIN,
    });
  });

  it("makes a black pad shorter, as in 2D, next to the hit line", () => {
    const white = padSpan(1, false);
    const black = padSpan(1, true);
    expect(black.near).toBe(white.near);
    expect(black.far - black.near).toBeCloseTo(0.6 * (white.far - white.near));
  });
});

describe("pad colour", () => {
  it("has the sticker colour on white keys and a dark pad on black keys", () => {
    expect(padColour(60)).toBe(colourOf(60));
    expect(padColour(61)).toBe("#212121");
  });
});

describe("track", () => {
  it("puts a bright white bar across all lanes just in front of the bars", () => {
    const { hitLine } = createTrack(BACK);
    const material = hitLine.material as MeshBasicMaterial;
    expect(material.color.getHexString()).toBe("ffffff");
    expect(hitLine.position.x).toBe(WHITE_PITCHES.length / 2);
    hitLine.geometry.computeBoundingBox();
    const half = hitLine.geometry.boundingBox?.max.z ?? 0;
    expect(half * 2).toBeCloseTo(HIT_LINE_DEPTH);
    expect(hitLine.position.z - half).toBeCloseTo(HIT_Z);
  });

  it("puts each pad between the back of the key and the hit line", () => {
    const track = createTrack(BACK);
    const white = track.pad(60, { centreZ: 0, topY: 0.25 });
    white.geometry.computeBoundingBox();
    const half = white.geometry.boundingBox?.max.y ?? 0;
    const nearEdge = HIT_Z - (white.position.z + half);
    const farEdge = HIT_Z - (white.position.z - half);
    expect(white.position.y).toBeGreaterThan(0.25);
    expect(nearEdge).toBeCloseTo(PAD_MARGIN);
    expect(farEdge).toBeCloseTo(1 - PAD_MARGIN);
  });

  it("moves a pad into the local space of its key", () => {
    const track = createTrack(BACK);
    const flat = track.pad(61, { centreZ: 0, topY: 0 });
    const moved = track.pad(61, { centreZ: -1.2, topY: 0 });
    expect(moved.position.z - flat.position.z).toBeCloseTo(1.2);
  });

  it("shares geometry by key kind and material by colour", () => {
    const track = createTrack(BACK);
    const a = track.pad(60, { centreZ: 0, topY: 0 });
    const b = track.pad(72, { centreZ: 0, topY: 0 });
    const black = track.pad(61, { centreZ: 0, topY: 0 });
    expect(a.geometry).toBe(b.geometry);
    expect(a.material).toBe(b.material);
    expect(a.geometry).not.toBe(black.geometry);
  });
});
