import {
  Color,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Texture,
  type Group,
} from "three";
import { describe, expect, it } from "vitest";
import type { HandCue } from "./guide";
import { KEY_COLOURS, colourOf } from "../notes/colours";
import { WHITE_PITCHES, handX, keyX } from "./layout";
import { initialPose, type HandPose } from "./motion";
import { cameraDistance, createHandScene } from "./scene";

const made: number[] = [];
const make = () =>
  createHandScene((finger) => {
    made.push(finger);
    return new Texture();
  });

const cue = (pitch: number, position: number, finger: number): HandCue => ({
  index: 0,
  pitch,
  position,
  finger,
});

function pressed(finger: number): HandPose {
  const pose = initialPose(null);
  return {
    ...pose,
    down: pose.down.map((_, at) => (at + 1 === finger ? 1 : 0)),
  };
}

const stripOf = (mesh: Mesh | undefined): Mesh | undefined =>
  (mesh?.children[0] as Group | undefined)?.children[0] as Mesh | undefined;

const colourOfKey = (mesh: Mesh | undefined): string =>
  (stripOf(mesh)?.material as MeshBasicMaterial).color.getHexString();

describe("keyboard of the hand scene", () => {
  it("has 15 white keys and 10 black keys", () => {
    const { keys } = make();
    expect(keys.size).toBe(25);
    expect(WHITE_PITCHES.every((pitch) => keys.has(pitch))).toBe(true);
  });

  it("puts each key at its x", () => {
    const { keys } = make();
    expect(keys.get(60)?.position.x).toBe(keyX(60));
    expect(keys.get(61)?.position.x).toBe(keyX(61));
    expect(keys.get(84)?.position.x).toBe(14.5);
  });

  it("puts a sticker in the colour of the key on each white key", () => {
    const { keys } = make();
    const expected: Record<number, string> = {
      60: "e53935",
      62: "fb8c00",
      64: "fdd835",
      65: "43a047",
      67: "29b6f6",
      69: "3949ab",
      71: "8e24aa",
      72: "e53935",
      84: "e53935",
    };
    for (const [pitch, hex] of Object.entries(expected)) {
      expect(colourOfKey(keys.get(Number(pitch)))).toBe(hex);
    }
  });

  it("has no sticker on a black key", () => {
    expect(make().keys.get(61)?.children).toHaveLength(0);
  });

  it("draws the strip with an unlit material, so the light keeps its colour", () => {
    const { keys } = make();
    for (const pitch of WHITE_PITCHES) {
      const strip = stripOf(keys.get(pitch));
      expect(strip?.material).toBeInstanceOf(MeshBasicMaterial);
      expect(colourOfKey(keys.get(pitch))).toBe(
        new Color(colourOf(pitch)).getHexString(),
      );
    }
  });

  it("puts the strip near the front of the key, over the full width", () => {
    const key = make().keys.get(60);
    const group = key?.children[0] as Group;
    const strip = stripOf(key);
    strip?.geometry.computeBoundingBox();
    const box = strip?.geometry.boundingBox;
    // The group lies flat: its local y is the length of the key.
    expect(group.position.z).toBeGreaterThan(1);
    expect(group.position.z).toBeLessThan(3);
    const width = (box?.max.x ?? 0) - (box?.min.x ?? 0);
    const depth = (box?.max.y ?? 0) - (box?.min.y ?? 0);
    expect(width).toBeGreaterThan(0.5);
    expect(width).toBeLessThan(0.94);
    expect(depth).toBeLessThan(width);
  });

  it("keeps the white dot of middle C and no other dot", () => {
    const { keys } = make();
    const dots = (pitch: number) =>
      (keys.get(pitch)?.children[0] as Group).children.slice(1);
    expect(dots(60)).toHaveLength(1);
    const dot = dots(60)[0] as Mesh;
    expect((dot.material as MeshBasicMaterial).color.getHexString()).toBe(
      "ffffff",
    );
    expect(dots(72)).toHaveLength(0);
  });

  it("uses the colours of the on-screen keyboard for the keys", () => {
    const { keys } = make();
    const hex = (pitch: number) =>
      ((keys.get(pitch) as Mesh).material as MeshStandardMaterial).color;
    expect(hex(60).getHexString()).toBe(
      new Color(KEY_COLOURS.white).getHexString(),
    );
    expect(hex(61).getHexString()).toBe(
      new Color(KEY_COLOURS.black).getHexString(),
    );
  });

  it("puts the black keys higher than the white keys", () => {
    const { keys } = make();
    const black = keys.get(61);
    const white = keys.get(60);
    expect(black?.position.y).toBeGreaterThan(white?.position.y ?? 0);
  });
});

describe("hand of the hand scene", () => {
  it("has five fingers and five badges, one badge texture each", () => {
    made.length = 0;
    const { fingers, badges } = make();
    expect(fingers).toHaveLength(5);
    expect(badges).toHaveLength(5);
    expect(made).toEqual([1, 2, 3, 4, 5]);
  });

  it("puts the finger 1 to 5 in a row, one key apart", () => {
    const { fingers } = make();
    expect(fingers.map((finger) => finger.position.x)).toEqual([0, 1, 2, 3, 4]);
  });

  it("moves the hand to the x of the pose", () => {
    const scene = make();
    scene.apply({ ...initialPose(null), x: handX(2) }, null);
    expect(scene.hand.position.x).toBe(7.5);
  });

  it("turns the finger down when it presses", () => {
    const scene = make();
    scene.apply(initialPose(null), null);
    const rest = scene.fingers[2]?.rotation.x ?? 0;
    scene.apply(pressed(3), cue(64, 0, 3));
    const down = scene.fingers[2]?.rotation.x ?? 0;
    expect(down).toBeLessThan(rest);
    expect(scene.fingers[0]?.rotation.x).toBe(rest);
  });

  it("makes the badge of the current finger large and bright", () => {
    const scene = make();
    scene.apply(pressed(3), cue(64, 0, 3));
    const sizes = scene.badges.map((badge) => badge.scale.x);
    expect(sizes[2]).toBeGreaterThan(sizes[0] ?? 0);
    expect(scene.badges[2]?.material.opacity).toBe(1);
    expect(scene.badges[0]?.material.opacity).toBeLessThan(1);
  });

  it("makes all badges small without a cue", () => {
    const scene = make();
    scene.apply(initialPose(null), null);
    expect(new Set(scene.badges.map((badge) => badge.scale.x)).size).toBe(1);
  });
});

describe("key of the cue", () => {
  it("lights the key of the cue and no other key", () => {
    const scene = make();
    scene.apply(initialPose(null), cue(64, 0, 3));
    const lit = [...scene.keys].filter(
      ([, key]) =>
        !(key.material as MeshStandardMaterial).emissive.equals(
          new Color("#000000"),
        ),
    );
    expect(lit.map(([pitch]) => pitch)).toEqual([64]);
  });

  it("lights the key of the cue with the target colour of the keyboard", () => {
    const scene = make();
    scene.apply(initialPose(null), cue(64, 0, 3));
    const key = scene.keys.get(64) as Mesh;
    expect((key.material as MeshStandardMaterial).emissive.getHexString()).toBe(
      new Color(KEY_COLOURS.target).getHexString(),
    );
  });

  it("lights no key without a cue", () => {
    const scene = make();
    scene.apply(initialPose(null), cue(64, 0, 3));
    scene.apply(initialPose(null), null);
    const lit = [...scene.keys.values()].filter(
      (key) => (key.material as MeshStandardMaterial).emissiveIntensity > 0,
    );
    expect(lit).toHaveLength(0);
  });

  it("pushes the key down with the finger and lifts it again", () => {
    const scene = make();
    const key = scene.keys.get(64);
    const home = key?.position.y ?? 0;
    scene.apply(pressed(3), cue(64, 0, 3));
    expect(key?.position.y).toBeLessThan(home);
    scene.apply(initialPose(null), null);
    expect(key?.position.y).toBe(home);
  });

  it("does not push a key for a note with no finger", () => {
    const scene = make();
    const key = scene.keys.get(61);
    const home = key?.position.y ?? 0;
    scene.apply(pressed(1), { index: 0, pitch: 61, position: 0, finger: null });
    expect(key?.position.y).toBe(home);
  });
});

describe("camera of the hand scene", () => {
  it("looks from behind and above at the middle of the keyboard", () => {
    const { camera } = make();
    expect(camera.position.x).toBeCloseTo(7.5);
    expect(camera.position.y).toBeGreaterThan(3);
    expect(camera.position.z).toBeGreaterThan(3);
  });

  it("goes farther away for a narrow window", () => {
    expect(cameraDistance(0.5)).toBeGreaterThan(cameraDistance(1));
  });

  it("keeps the strips at the front of the keys in view in a wide window", () => {
    // A wide window gives the same distance: the height limits it.
    expect(cameraDistance(10)).toBe(cameraDistance(4));
    expect(cameraDistance(10)).toBeGreaterThan(12);
  });

  it("fits to the aspect of the window", () => {
    const scene = make();
    scene.fit(0.5);
    expect(scene.camera.aspect).toBe(0.5);
    expect(scene.camera.position.z).toBeGreaterThan(13);
  });
});
