import { Mesh, MeshBasicMaterial } from "three";
import type { PadEffect } from "../render/pads";
import { describe, expect, it } from "vitest";
import { colourOf } from "../notes/colours";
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
    expect(material.color.getHexString()).toBe("dce6ff");
    expect(material.opacity).toBe(0.55);
    expect(hitLine.position.x).toBe(4);
    hitLine.geometry.computeBoundingBox();
    expect(hitLine.geometry.boundingBox?.max.x).toBe(18);
    const half = hitLine.geometry.boundingBox?.max.z ?? 0;
    expect(half * 2).toBeCloseTo(HIT_LINE_DEPTH);
    expect(hitLine.position.z - half).toBeCloseTo(HIT_Z);
  });

  it("puts each pad on the player side of the hit line, so that no bar covers it", () => {
    const track = createTrack(BACK);
    const white = track.pad(60, { centreZ: 0, topY: 0.25 });
    white.geometry.computeBoundingBox();
    const half = white.geometry.boundingBox?.max.y ?? 0;
    const nearEdge = white.position.z - half - (HIT_Z + HIT_LINE_DEPTH);
    const farEdge = white.position.z + half - (HIT_Z + HIT_LINE_DEPTH);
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

  it("shares geometry by key kind and gives each pad its own material", () => {
    const track = createTrack(BACK);
    const a = track.pad(60, { centreZ: 0, topY: 0 });
    const b = track.pad(72, { centreZ: 0, topY: 0 });
    const black = track.pad(61, { centreZ: 0, topY: 0 });
    expect(a.geometry).toBe(b.geometry);
    expect(a.material).not.toBe(b.material);
    expect(a.geometry).not.toBe(black.geometry);
  });
});

describe("pad feedback", () => {
  const effect = (extra: Partial<PadEffect>): PadEffect => ({
    glow: false,
    flash: 0,
    pulse: 0,
    wrong: 0,
    ...extra,
  });
  const hex = (pad: Mesh): string =>
    (pad.material as MeshBasicMaterial).color.getHexString();
  const frameOf = (pad: Mesh): Mesh => pad.children[0] as Mesh;

  it("starts with the 2D colours and no frame", () => {
    const track = createTrack(BACK);
    const pad = track.pad(60, { centreZ: 0, topY: 0 });
    expect(hex(pad)).toBe(colourOf(60).replace("#", "").toLowerCase());
    expect(frameOf(pad).visible).toBe(false);
  });

  it("hides idle pads and shows them while they have an effect", () => {
    const track = createTrack(BACK);
    const pad = track.pad(60, { centreZ: 0, topY: 0 });
    const opacity = () => (pad.material as MeshBasicMaterial).opacity;
    expect(opacity()).toBe(0);
    track.apply(new Map([[60, effect({ glow: true })]]));
    expect(opacity()).toBe(0.92);
    track.apply(new Map([[60, effect({})]]));
    expect(opacity()).toBe(0);
  });

  it("flashes a pad white and shows a white frame, then goes back", () => {
    const track = createTrack(BACK);
    const pad = track.pad(60, { centreZ: 0, topY: 0 });
    const base = hex(pad);
    track.apply(new Map([[60, effect({ flash: 1 })]]));
    expect(hex(pad)).not.toBe(base);
    expect(frameOf(pad).visible).toBe(true);
    track.apply(new Map());
    expect(hex(pad)).toBe(base);
    expect(frameOf(pad).visible).toBe(false);
  });

  it("shows a red pad with a red frame for a wrong key", () => {
    const track = createTrack(BACK);
    const pad = track.pad(62, { centreZ: 0, topY: 0 });
    track.apply(new Map([[62, effect({ wrong: 1 })]]));
    const frame = frameOf(pad).material as MeshBasicMaterial;
    expect(frame.color.getHexString()).toBe("ff0000");
    expect(Number.parseInt(hex(pad).slice(0, 2), 16)).toBeGreaterThan(200);
  });

  it("changes only the pads that have an effect", () => {
    const track = createTrack(BACK);
    const lit = track.pad(60, { centreZ: 0, topY: 0 });
    const other = track.pad(62, { centreZ: 0, topY: 0 });
    const before = hex(other);
    track.apply(new Map([[60, effect({ pulse: 1 })]]));
    expect(hex(other)).toBe(before);
    expect(frameOf(lit).visible).toBe(true);
  });

  it("lists the effects of the last frame", () => {
    const track = createTrack(BACK);
    expect(track.states()).toEqual([]);
    track.apply(new Map([[64, effect({ wrong: 0.5 })]]));
    expect(track.states()).toEqual([{ pitch: 64, ...effect({ wrong: 0.5 }) }]);
  });
});
