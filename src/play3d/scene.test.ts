import {
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  Object3D,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { KEY_COLOURS, colourOf } from "../notes/colours";
import { BLACK_PITCHES, WHITE_PITCHES, keyX } from "../hand/layout";
import { HIT_Z, UNITS_PER_SECOND } from "./timing";
import { padColour } from "./track";
import {
  BLACK_RISE,
  BLACK_HEIGHT,
  KEY_HEIGHT,
  KEY_TRAVEL,
  SHADOW_MAP_SIZE,
  createPlayScene,
  homeY,
  keyOfHits,
} from "./scene";

const screenOf = (
  scene: ReturnType<typeof createPlayScene>,
  x: number,
  y: number,
  z: number,
) => new Vector3(x, y, z).project(scene.camera);

const colourOfKey = (mesh: Mesh | undefined): string =>
  (
    (mesh?.children[0]?.children[0] as Mesh | undefined)
      ?.material as MeshBasicMaterial
  ).color.getHexString();

describe("keys of the play scene", () => {
  it("has 15 white keys and 10 black keys at the layout x", () => {
    const { keys } = createPlayScene();
    expect(keys.size).toBe(25);
    for (const pitch of [...WHITE_PITCHES, ...BLACK_PITCHES]) {
      expect(keys.get(pitch)?.position.x).toBe(keyX(pitch));
    }
  });

  it("shares the geometry and the material between keys", () => {
    const { keys } = createPlayScene();
    const whites = WHITE_PITCHES.map((pitch) => keys.get(pitch));
    const blacks = BLACK_PITCHES.map((pitch) => keys.get(pitch));
    expect(new Set(whites.map((key) => key?.geometry)).size).toBe(1);
    expect(new Set(whites.map((key) => key?.material)).size).toBe(1);
    expect(new Set(blacks.map((key) => key?.geometry)).size).toBe(1);
    expect(new Set(blacks.map((key) => key?.material)).size).toBe(1);
  });

  it("uses glossy white keys and satin black keys", () => {
    const { keys } = createPlayScene();
    const white = keys.get(60)?.material as MeshPhysicalMaterial;
    const black = keys.get(61)?.material as MeshPhysicalMaterial;
    expect(white.clearcoat).toBe(1);
    expect(white.color.getHexString()).toBe("fafafa");
    expect(white.color.getHexString()).toBe(KEY_COLOURS.white.replace("#", ""));
    expect(black.color.getHexString()).toBe("000000");
    expect(black.roughness).toBeGreaterThan(white.roughness);
  });

  it("bevels the keys", () => {
    const { keys } = createPlayScene();
    const white = keys.get(60)?.geometry;
    expect(white?.attributes["position"]?.count).toBeGreaterThan(24);
  });

  it("puts a strip in the colour of the on-screen key on each white key", () => {
    const { keys } = createPlayScene();
    for (const pitch of WHITE_PITCHES) {
      expect(colourOfKey(keys.get(pitch))).toBe(
        colourOf(pitch).replace("#", "").toLowerCase(),
      );
    }
    expect(keys.get(61)?.children).toHaveLength(1);
  });

  it("draws the strips with unlit materials and shares them by colour", () => {
    const { keys } = createPlayScene();
    const strips = WHITE_PITCHES.map(
      (pitch) => keys.get(pitch)?.children[0]?.children[0] as Mesh,
    );
    expect(
      strips.every((strip) => strip.material instanceof MeshBasicMaterial),
    ).toBe(true);
    expect(new Set(strips.map((strip) => strip.material)).size).toBe(7);
    expect(keys.get(60)?.children[0]?.children).toHaveLength(2);
    expect(keys.get(62)?.children[0]?.children).toHaveLength(1);
  });
});

describe("pressed keys", () => {
  it("moves a white key down and back", () => {
    const { keys, mark } = createPlayScene();
    mark(60, "pressed", true);
    expect(keys.get(60)?.position.y).toBeCloseTo(-KEY_HEIGHT / 2 - KEY_TRAVEL);
    mark(60, "pressed", false);
    expect(keys.get(60)?.position.y).toBe(-KEY_HEIGHT / 2);
  });

  it("moves a black key down and back", () => {
    const { keys, mark } = createPlayScene();
    mark(61, "pressed", true);
    expect(keys.get(61)?.position.y).toBeCloseTo(homeY(61) - KEY_TRAVEL);
    mark(61, "pressed", false);
    expect(keys.get(61)?.position.y).toBe(BLACK_RISE - BLACK_HEIGHT / 2);
  });

  it("leaves the other keys and ignores the target mark", () => {
    const { keys, mark } = createPlayScene();
    mark(64, "pressed", true);
    mark(62, "target", true);
    expect(keys.get(62)?.position.y).toBe(-KEY_HEIGHT / 2);
    mark(99, "pressed", true);
    expect(keys.size).toBe(25);
  });
});

describe("lanes", () => {
  it("has a lane above each key, at the x of the key", () => {
    const { lanes } = createPlayScene();
    expect(lanes.size).toBe(25);
    for (const pitch of [...WHITE_PITCHES, ...BLACK_PITCHES]) {
      expect(lanes.get(pitch)?.position.x).toBe(keyX(pitch));
    }
  });

  it("puts the lanes behind the keys in the plane of the white keys", () => {
    const { lanes, keys } = createPlayScene();
    const lane = lanes.get(60);
    expect(lane?.position.y).toBeLessThan(0.05);
    expect(lane?.position.y).toBeGreaterThanOrEqual(0);
    expect(lane?.position.z).toBeLessThan(-3);
    const keyTop = (keys.get(60)?.position.y ?? 0) + KEY_HEIGHT / 2;
    expect(keyTop).toBe(0);
  });

  it("shares the lane geometry and the material", () => {
    const { lanes } = createPlayScene();
    const whites = WHITE_PITCHES.map((pitch) => lanes.get(pitch));
    expect(new Set(whites.map((lane) => lane?.geometry)).size).toBe(1);
    expect(new Set(whites.map((lane) => lane?.material)).size).toBe(1);
  });
});

describe("light", () => {
  it("has one directional light with a 1024 shadow map", () => {
    const { scene } = createPlayScene();
    const suns: DirectionalLight[] = [];
    scene.traverse((node) => {
      if (node instanceof DirectionalLight) suns.push(node);
    });
    expect(suns).toHaveLength(1);
    expect(suns[0]?.castShadow).toBe(true);
    expect(suns[0]?.shadow.mapSize.x).toBe(SHADOW_MAP_SIZE);
    expect(SHADOW_MAP_SIZE).toBe(1024);
  });

  it("casts and receives shadows on the keys", () => {
    const { keys } = createPlayScene();
    expect(keys.get(60)?.castShadow).toBe(true);
    expect(keys.get(61)?.receiveShadow).toBe(true);
  });
});

describe("pick", () => {
  it("finds the white key under a point of its top", () => {
    const play = createPlayScene();
    play.fit(16 / 9);
    const at = screenOf(play, keyX(62) ?? 0, 0, 2);
    expect(play.pick(at.x, at.y)).toBe(62);
  });

  it("finds the black key before the white key under it", () => {
    const play = createPlayScene();
    play.fit(16 / 9);
    const at = screenOf(play, keyX(61) ?? 0, BLACK_RISE, -1.5);
    expect(play.pick(at.x, at.y)).toBe(61);
  });

  it("finds the key from the strip on it", () => {
    const play = createPlayScene();
    play.fit(9 / 16);
    const at = screenOf(play, keyX(72) ?? 0, 0.26, 2.2);
    expect(play.pick(at.x, at.y)).toBe(72);
  });

  it("finds no key in the lanes or outside the scene", () => {
    const play = createPlayScene();
    play.fit(16 / 9);
    const lane = screenOf(play, 7.5, 0, -9);
    expect(play.pick(lane.x, lane.y)).toBeNull();
    expect(play.pick(-1, -1)).toBeNull();
  });

  it("finds the same key after the aspect ratio changes", () => {
    const play = createPlayScene();
    for (const aspect of [16 / 9, 9 / 16, 1]) {
      play.fit(aspect);
      const at = screenOf(play, keyX(79) ?? 0, 0, 1.5);
      expect(play.pick(at.x, at.y)).toBe(79);
    }
  });
});

describe("key lookup from a raycast hit", () => {
  const key = new Object3D();
  const child = new Object3D();
  key.add(child);
  const other = new Object3D();
  const keys = new Map([[65, key]]);

  it("returns the pitch of a hit on the key itself", () => {
    expect(keyOfHits(keys, [{ object: key }])).toBe(65);
  });

  it("returns the pitch of a hit on a child of the key", () => {
    expect(keyOfHits(keys, [{ object: child }])).toBe(65);
  });

  it("takes the first hit that belongs to a key", () => {
    const keys2 = new Map([
      [65, key],
      [66, other],
    ]);
    expect(
      keyOfHits(keys2, [{ object: new Object3D() }, { object: other }]),
    ).toBe(66);
  });

  it("returns null for no hits or a hit outside the keys", () => {
    expect(keyOfHits(keys, [])).toBeNull();
    expect(keyOfHits(keys, [{ object: other }])).toBeNull();
  });
});

describe("target zone, hit line and bars of the play scene", () => {
  const note = { pitch: 64, startSec: 5, durationSec: 1 };
  const game = (songSec: number) => ({
    notes: [note],
    songSec,
    hints: false,
    large: false,
    shake: null,
    pads: { pulse: [], cues: [], flashOnStart: false },
  });

  it("puts one pad on each key, in the sticker colour or dark", () => {
    const { keys } = createPlayScene();
    for (const pitch of [...WHITE_PITCHES, ...BLACK_PITCHES]) {
      const children = keys.get(pitch)?.children ?? [];
      const pad = children[children.length - 1] as Mesh;
      const colour = (pad.material as MeshBasicMaterial).color.getHexString();
      expect(colour).toBe(padColour(pitch).slice(1).toLowerCase());
    }
  });

  it("moves a pad down with its key", () => {
    const { keys, mark } = createPlayScene();
    const pad = keys.get(61)?.children[0] as Mesh;
    const before = new Vector3();
    pad.getWorldPosition(before);
    mark(61, "pressed", true);
    keys.get(61)?.updateMatrixWorld(true);
    const after = new Vector3();
    pad.getWorldPosition(after);
    expect(before.y - after.y).toBeCloseTo(KEY_TRAVEL);
  });

  it("keeps the pads behind the hit line", () => {
    const { keys, scene } = createPlayScene();
    scene.updateMatrixWorld(true);
    for (const pitch of [60, 61]) {
      const children = keys.get(pitch)?.children ?? [];
      const pad = children[children.length - 1] as Mesh;
      const at = new Vector3();
      pad.getWorldPosition(at);
      expect(at.z).toBeLessThan(HIT_Z);
    }
  });

  it("has no bar before the first frame", () => {
    expect(createPlayScene().bars()).toEqual([]);
  });

  it("puts the front end of the bar on the hit line at the start time", () => {
    const play = createPlayScene();
    play.update(game(note.startSec));
    expect(play.bars()).toEqual([
      { pitch: 64, frontZ: HIT_Z, backZ: HIT_Z - UNITS_PER_SECOND },
    ]);
    play.update(null);
    expect(play.bars()).toEqual([]);
  });

  it("makes the bar cast a shadow on the lanes that receive it", () => {
    const play = createPlayScene();
    expect([...play.lanes.values()].every((lane) => lane.receiveShadow)).toBe(
      true,
    );
    const sun = play.scene.children.find(
      (child): child is DirectionalLight => child instanceof DirectionalLight,
    );
    expect(sun?.castShadow).toBe(true);
  });
});
