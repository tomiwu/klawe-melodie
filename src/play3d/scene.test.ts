import {
  Box3,
  DirectionalLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Sprite,
  Vector3,
} from "three";
import { buildFastRoom } from "./room-layer";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { createFakeSource } from "../../test/support/fake-canvas";
import { songById } from "../../test/support/songs";
import { createHandGuide } from "../hand/guide";
import { initialPose } from "../hand/motion";
import type { GameScene } from "../render/blocks";
import { describe, expect, it } from "vitest";
import { colourOf } from "../notes/colours";
import { keyX } from "../hand/layout";
import { board, keyAt, pitchMm, toStage } from "../world/keys";
import { stageX } from "./keyboard";
import { FOV, KEYBOARD_BACK_Z, fitViewpoint } from "./camera";
import { HIT_Z, UNITS_PER_SECOND } from "./timing";
import { padColour } from "./track";
import {
  BLACK_RISE,
  SHADOW_MAP_SIZE,
  createPlayScene,
  keyOfHits,
  limitShadows,
} from "./scene";

const WHITE_PITCHES = board()
  .filter((k) => !k.black)
  .map((k) => k.midi);
const BLACK_PITCHES = board()
  .filter((k) => k.black)
  .map((k) => k.midi);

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
  it("has all 61 keys at the metric centres", () => {
    const { keys } = createPlayScene();
    expect(keys.size).toBe(61);
    for (const { midi, x } of board()) {
      expect(keys.get(midi)?.position.x).toBeCloseTo(4 + x / pitchMm);
    }
  });

  it("shares the geometry and the material between keys", () => {
    const { keys } = createPlayScene();
    const whites = WHITE_PITCHES.map((pitch) => keys.get(pitch));
    const blacks = BLACK_PITCHES.map((pitch) => keys.get(pitch));
    expect(new Set(whites.map((key) => key?.geometry)).size).toBe(8);
    expect(new Set(whites.map((key) => key?.material)).size).toBe(1);
    expect(new Set(blacks.map((key) => key?.geometry)).size).toBe(1);
    expect(new Set(blacks.map((key) => key?.material)).size).toBe(1);
  });

  it("uses ivory white keys and glossy ebony black keys", () => {
    const { keys } = createPlayScene();
    const white = keys.get(60)?.material as MeshPhysicalMaterial;
    const black = keys.get(61)?.material as MeshPhysicalMaterial;
    expect(white.color.getHexString()).toBe("f7f4ec");
    expect(white.clearcoat).toBe(0.22);
    expect(black.color.getHexString()).toBe("121318");
    expect(black.clearcoat).toBe(0.14);
    expect(black.envMapIntensity).toBeLessThan(white.envMapIntensity);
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

describe("continuous key travel", () => {
  it.each([0, 0.25, 1])("sets the angle for travel %f", (down) => {
    const { keys, setKeyTravel } = createPlayScene();
    setKeyTravel(60, down);
    expect((keys.get(60) as Mesh).rotation.x).toBe(keyAt(60, down).angle);
  });

  it("clamps the travel to the range from 0 to 1", () => {
    const { keys, setKeyTravel } = createPlayScene();
    setKeyTravel(60, 3);
    expect((keys.get(60) as Mesh).rotation.x).toBe(keyAt(60, 1).angle);
    setKeyTravel(60, -2);
    expect((keys.get(60) as Mesh).rotation.x).toBe(keyAt(60, 0).angle);
  });

  it("ignores a pitch without a key and keeps the logical state", () => {
    const { keys, setKeyTravel, mark } = createPlayScene();
    expect(() => {
      setKeyTravel(1, 1);
    }).not.toThrow();
    const mesh = keys.get(60) as Mesh;
    const material = mesh.material;
    setKeyTravel(60, 0.5);
    expect(mesh.material).toBe(material);
    mark(60, "pressed", true);
    expect(mesh.material).not.toBe(material);
  });
});

describe("bar pool options of the scene", () => {
  it("forwards the options to the bar pool", () => {
    const scene = createPlayScene({ barPool: { strict: true, capacity: 1 } });
    const game: GameScene = {
      notes: [
        { pitch: 60, startSec: 0, durationSec: 1 },
        { pitch: 62, startSec: 0, durationSec: 1 },
      ],
      songSec: 0,
      hints: false,
      large: false,
      shake: null,
      pads: { pulse: [], cues: [], flashOnStart: false },
    };
    expect(() => {
      scene.update(game, 0);
    }).toThrow("More than 1 bars are active");
  });
});

describe("pressed keys", () => {
  it.each([36, 60, 61, 66, 96])(
    "rotates key %i about the rear edge and releases it",
    (pitch) => {
      const { keys, mark } = createPlayScene();
      const mesh = keys.get(pitch) as Mesh;
      const pivot = mesh.position.clone();
      mark(pitch, "pressed", true);
      expect(mesh.position).toEqual(pivot);
      const key = keyAt(pitch, 1);
      const tip = mesh.localToWorld(
        new Vector3(-key.width / (2 * pitchMm), 0, key.depth / pitchMm),
      );
      const target = key.top.map(toStage)[0];
      expect(tip.y).toBeCloseTo(Number(target?.y));
      expect(tip.z).toBeCloseTo(Number(target?.z));
      mark(pitch, "pressed", false);
      expect(mesh.rotation.x).toBe(0);
    },
  );

  it.each([60, 61])("highlights pressed key %i and restores it", (pitch) => {
    const { keys, mark } = createPlayScene();
    const mesh = keys.get(pitch) as Mesh;
    const base = mesh.material;
    mark(pitch, "pressed", true);
    expect(mesh.material).not.toBe(base);
    expect(mesh.rotation.x).not.toBe(0);
    const pressed = mesh.material;
    mark(pitch, "target", true);
    expect(mesh.material).not.toBe(pressed);
    mark(pitch, "target", false);
    expect(mesh.material).toBe(pressed);
    mark(pitch, "pressed", false);
    expect(mesh.material).toBe(base);
    expect(mesh.rotation.x).toBe(0);
  });

  it("shows a reversible target on black and white keys without depressing them", () => {
    const { keys, mark } = createPlayScene();
    mark(64, "pressed", true);
    for (const pitch of [61, 62]) {
      const before = keys.get(pitch)?.material;
      mark(pitch, "target", true);
      expect(keys.get(pitch)?.material).not.toBe(before);
      mark(pitch, "target", false);
      expect(keys.get(pitch)?.material).toBe(before);
    }
    expect(keys.get(62)?.rotation.x).toBe(0);
    mark(99, "pressed", true);
    expect(keys.size).toBe(61);
  });
});

describe("lanes", () => {
  it("has a lane above each key, at the x of the key", () => {
    const { lanes } = createPlayScene();
    expect(lanes.size).toBe(61);
    for (const pitch of [...WHITE_PITCHES, ...BLACK_PITCHES]) {
      expect(lanes.get(pitch)?.position.x).toBe(stageX(pitch));
    }
  });

  it("puts the lanes behind the keys in the plane of the white keys", () => {
    const { lanes, keys } = createPlayScene();
    const lane = lanes.get(60);
    expect(lane?.position.y).toBeLessThan(0.05);
    expect(lane?.position.y).toBeGreaterThanOrEqual(0);
    expect(lane?.position.z).toBeLessThan(-3);
    expect(keys.get(60)?.position.y).toBe(0);
  });

  it("shares the lane geometry and the material", () => {
    const { lanes } = createPlayScene();
    const whites = WHITE_PITCHES.map((pitch) => lanes.get(pitch));
    expect(new Set(whites.map((lane) => lane?.geometry)).size).toBe(1);
    expect(new Set(whites.map((lane) => lane?.material)).size).toBe(1);
  });
});

describe("light", () => {
  it("caps fast shadows at 1024 without increasing a software renderer cap", () => {
    const { scene } = createPlayScene({ fast: true });
    const sun = scene.children.find(
      (light) => light instanceof DirectionalLight && light.castShadow,
    );
    if (!(sun instanceof DirectionalLight)) throw new Error("Missing sun");
    expect(sun.shadow.mapSize.toArray()).toEqual([1024, 1024]);
    sun.shadow.mapSize.set(512, 512);
    limitShadows(scene);
    expect(sun.shadow.mapSize.toArray()).toEqual([512, 512]);
  });

  it("has a shadow casting key light with a 2048 shadow map and a rim light", () => {
    const { scene } = createPlayScene();
    const lights: DirectionalLight[] = [];
    scene.traverse((node) => {
      if (node instanceof DirectionalLight) lights.push(node);
    });
    expect(lights).toHaveLength(2);
    const suns = lights.filter((light) => light.castShadow);
    const rims = lights.filter((light) => !light.castShadow);
    expect(suns).toHaveLength(1);
    expect(rims).toHaveLength(1);
    expect(rims[0]?.intensity).toBeCloseTo(0.38);
    expect(suns[0]?.shadow.mapSize.x).toBe(SHADOW_MAP_SIZE);
    expect(SHADOW_MAP_SIZE).toBe(2048);
    expect(suns[0]?.shadow.bias).toBe(-0.0004);
    expect(suns[0]?.shadow.normalBias).toBe(0.02);
    expect(suns[0]?.shadow.radius).toBe(4);
  });

  it("casts and receives shadows on the keys", () => {
    const { keys } = createPlayScene();
    expect(keys.get(60)?.castShadow).toBe(true);
    expect(keys.get(61)?.receiveShadow).toBe(true);
  });
});

describe("pick", () => {
  it("picks all key faces away from pads and stickers", () => {
    const play = createPlayScene();
    play.fit(16 / 9);
    for (const { midi, black } of board()) {
      const at = screenOf(
        play,
        stageX(midi),
        black ? BLACK_RISE : 0,
        black ? -0.5 : 1.3,
      );
      expect(play.pick(at.x, at.y)).toBe(midi);
    }
  });

  it("finds the white key under a point of its top", () => {
    const play = createPlayScene();
    play.fit(16 / 9);
    const at = screenOf(play, keyX(62) ?? 0, 0, 2);
    expect(play.pick(at.x, at.y)).toBe(62);
  });

  it("finds the black key before the white key under it", () => {
    const play = createPlayScene();
    play.fit(16 / 9);
    const at = screenOf(play, stageX(61), BLACK_RISE, -1.5);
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
    expect(before.y - after.y).toBeCloseTo(
      (before.z + 3) * Math.sin(keyAt(61, 1).angle),
    );
  });

  it("puts the pads on the player side of the hit line, away from the bars", () => {
    const { keys, scene } = createPlayScene();
    scene.updateMatrixWorld(true);
    for (const pitch of [60, 61]) {
      const children = keys.get(pitch)?.children ?? [];
      const pad = children[children.length - 1] as Mesh;
      const at = new Vector3();
      pad.getWorldPosition(at);
      expect(at.z).toBeGreaterThan(HIT_Z);
    }
  });

  it("has no bar before the first frame", () => {
    expect(createPlayScene().bars()).toEqual([]);
  });

  it("puts the front end of the bar on the hit line at the start time", () => {
    const play = createPlayScene();
    play.update(game(note.startSec), 0);
    expect(play.bars()).toEqual([
      {
        pitch: 64,
        frontZ: HIT_Z,
        backZ: HIT_Z - UNITS_PER_SECOND,
        x: keyX(64),
        finger: null,
        hand: null,
        sourceIndex: 0,
      },
    ]);
    play.update(null, 0);
    expect(play.bars()).toEqual([]);
  });

  it("makes the bar cast a shadow on the lanes that receive it", () => {
    const play = createPlayScene();
    expect([...play.lanes.values()].every((lane) => lane.receiveShadow)).toBe(
      true,
    );
    const sun = play.scene.children.find(
      (child): child is DirectionalLight =>
        child instanceof DirectionalLight && child.castShadow,
    );
    expect(sun?.castShadow).toBe(true);
  });
});

describe("feedback in the play scene", () => {
  const cues = [{ pitch: 62, kind: "wrong" as const, startMs: 1000 }];
  const frame = (extra: Partial<GameScene> = {}): GameScene => ({
    notes: [{ pitch: 60, startSec: 0, durationSec: 4 }],
    songSec: 0.05,
    hints: false,
    large: false,
    shake: null,
    pads: { pulse: [], cues: [], flashOnStart: false },
    ...extra,
  });
  const padOf = (play: ReturnType<typeof createPlayScene>, pitch: number) => {
    const children = play.keys.get(pitch)?.children ?? [];
    return children[children.length - 1] as Mesh;
  };
  const hexOf = (mesh: Mesh) =>
    (mesh.material as MeshBasicMaterial).color.getHexString();

  it("flashes the pad of a sounding note in Posłuchaj and fades it", () => {
    const play = createPlayScene();
    const listen = { pulse: [], cues: [], flashOnStart: true };
    play.update(frame({ pads: listen }), 0);
    const flashed = hexOf(padOf(play, 60));
    expect(flashed).not.toBe(colourOf(60).replace("#", "").toLowerCase());
    expect(play.pads()).toContainEqual(
      expect.objectContaining({ pitch: 60, glow: true }),
    );
    play.update(frame({ pads: listen, songSec: 3 }), 0);
    expect(hexOf(padOf(play, 60))).toBe(
      colourOf(60).replace("#", "").toLowerCase(),
    );
  });

  it("pulses the waiting pad", () => {
    const play = createPlayScene();
    const pads = { pulse: [64], cues: [], flashOnStart: false };
    const levels = new Set<string>();
    for (const nowMs of [0, 200, 600]) {
      play.update(frame({ pads }), nowMs);
      levels.add(hexOf(padOf(play, 64)));
    }
    expect(levels.size).toBeGreaterThan(1);
  });

  it.each([16 / 9, 9 / 16, 1, 4])(
    "keeps front bars behind and above the keys at aspect %f",
    (aspect) => {
      const play = createPlayScene();
      const game = frame({
        notes: [60, 61].map((pitch) => ({
          pitch,
          startSec: 0,
          durationSec: 4,
        })),
        pads: { pulse: [64], cues: [], flashOnStart: false },
      });
      play.update(game, 100);
      const bars = play.bars();
      expect(bars.length).toBeGreaterThan(0);
      play.setViewpoint("front");
      play.fit(aspect);
      play.mark(64, "pressed", true);
      play.update(game, 100);
      expect(play.keys.get(64)?.rotation.x).toBeGreaterThan(0);
      expect(play.lanes.get(64)?.parent?.visible).toBe(false);
      const top = screenOf(play, 4, BLACK_RISE, 3).y;
      const bounds: Box3[] = [];
      play.scene.updateMatrixWorld(true);
      play.scene.traverseVisible((node) => {
        if (node instanceof Mesh && node.geometry instanceof RoundedBoxGeometry)
          bounds.push(new Box3().setFromObject(node));
      });
      expect(bounds).toHaveLength(2);
      for (const [i, box] of bounds.entries()) {
        expect(box.max.z).toBeLessThan(KEYBOARD_BACK_Z);
        expect(play.bars()[i]?.frontZ).toBeCloseTo(box.max.z);
        const bottom = box.min.clone().project(play.camera).y;
        expect(bottom).toBeGreaterThan(top);
        expect(bottom).toBeLessThan(1);
      }
      expect(play.pads().find((p) => p.pitch === 64)?.pulse).toBeGreaterThan(0);
      play.setFreeCamera();
      expect(play.bars()).toEqual(bars);
      expect(play.lanes.get(64)?.parent?.visible).toBe(true);
    },
  );

  it("flashes a correct key and shows a wrong key in red", () => {
    const play = createPlayScene();
    const hit = [{ pitch: 60, kind: "hit" as const, startMs: 1000 }];
    play.update(
      frame({ pads: { pulse: [], cues: hit, flashOnStart: false } }),
      1000,
    );
    expect(play.pads().find((pad) => pad.pitch === 60)?.flash).toBe(1);
    play.update(
      frame({ pads: { pulse: [], cues, flashOnStart: false } }),
      1000,
    );
    expect(
      Number.parseInt(hexOf(padOf(play, 62)).slice(0, 2), 16),
    ).toBeGreaterThan(200);
    expect(play.pads().find((pad) => pad.pitch === 62)?.wrong).toBe(1);
    play.update(
      frame({ pads: { pulse: [], cues, flashOnStart: false } }),
      1300,
    );
    expect(play.pads().find((pad) => pad.pitch === 62)?.wrong).toBe(0);
  });

  it("does not change where the bars are", () => {
    const quiet = createPlayScene();
    const busy = createPlayScene();
    quiet.update(frame(), 1000);
    busy.update(
      frame({ pads: { pulse: [60], cues, flashOnStart: true } }),
      1000,
    );
    expect(busy.bars()).toEqual(quiet.bars());
  });

  it("shakes the bar of the current note and shows its finger number", () => {
    const play = createPlayScene({ makeCanvas: fakeCanvas });
    const base = frame({ finger: { index: 0, number: 2 } });
    play.update(base, 0);
    const still = play.bars()[0];
    expect(still?.finger).toBe(2);
    play.update({ ...base, shake: { index: 0, startMs: 1000 } }, 1017);
    const moved = play.bars()[0];
    expect(moved?.x).not.toBe(still?.x);
    expect(moved?.finger).toBe(2);
    expect(moved?.frontZ).toBe(still?.frontZ);
  });

  it("moves the hand and shows the finger", () => {
    const play = createPlayScene({ makeCanvas: fakeCanvas });
    const first = createHandGuide(songById("cicha-noc")).cue(0);
    play.setHand(initialPose(first), first);
    expect(play.hand()).toMatchObject({ visible: true, finger: 3 });
    let sprites = 0;
    play.scene.traverse((node) => {
      if (node instanceof Sprite) sprites += 1;
    });
    expect(sprites).toBe(5);
    play.setHand(initialPose(null), null);
    expect(play.hand().visible).toBe(false);
  });
});

const fakeCanvas = () => createFakeSource();

describe("body", () => {
  const parts = (hex: string) => {
    const { scene } = createPlayScene();
    const found: { mesh: Object3D; material: MeshStandardMaterial }[] = [];
    scene.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const material: unknown = node.material;
      if (
        material instanceof MeshStandardMaterial &&
        material.color.getHexString() === hex
      )
        found.push({ mesh: node, material });
    });
    return found;
  };

  it("has a dark keybed under the keys", () => {
    const [bed] = parts("0a0b0e");
    expect(bed?.mesh.position.y).toBeLessThan(0);
    expect(bed?.material.roughness).toBe(0.95);
  });

  it("has a crimson felt strip in front of the rail", () => {
    const [felt] = parts("8f1822");
    expect(felt?.mesh.position.y).toBeGreaterThan(-0.1);
    expect(felt?.mesh.position.z).toBeGreaterThan(KEYBOARD_BACK_Z);
  });

  it("has a satin black chassis with metallic trim", () => {
    expect(parts("15171d")).toHaveLength(3);
    expect(parts("2c3038")[0]?.material.metalness).toBe(0.45);
  });
});

describe("viewpoints", () => {
  const roomOf = (play: ReturnType<typeof createPlayScene>) =>
    play.scene.children[0];

  it("starts on the top view with the room hidden", () => {
    const play = createPlayScene();
    expect(play.viewpoint()).toBe("top");
    expect(roomOf(play)?.visible).toBe(false);
    expect(play.camera.fov).toBe(FOV);
  });

  it("overlays RGB points on the hand and keys in the realistic view", () => {
    const play = createPlayScene();
    const sample = {
      positionsMm: new Float32Array([0, 20, 0, 0, 0, 0]),
      rgb: new Uint8Array([238, 146, 98, 171, 196, 214]),
    };
    const { points, update } = play.cloud;
    update(sample, true);
    expect(points.geometry.index?.getX(0)).toBe(1);
    expect(play.handModels.visible).toBe(true);
    for (const view of ["cloud", "realistic"] as const) {
      play.setViewpoint(view);
      expect(points.visible).toBe(true);
      expect(points.material.size).toBeGreaterThanOrEqual(3.2);
      expect(points.material.opacity).toBeGreaterThanOrEqual(0.95);
      expect(points.material.depthTest).toBe(false);
      expect(points.material.depthWrite).toBe(false);
      expect(play.handModels.visible).toBe(view === "realistic");
      expect(play.models.visible).toBe(view === "realistic");
    }
    expect(play.skeleton.L.bones.renderOrder).toBeGreaterThan(
      points.renderOrder,
    );
    expect(play.skeleton.R.dots.renderOrder).toBeGreaterThan(
      points.renderOrder,
    );
    expect(play.keys.get(64)?.parent?.visible).toBe(true);
    update(sample, false);
    expect(play.handModels.visible).toBe(true);
    update(sample, true);
    expect(play.handModels.visible).toBe(true);
    update(undefined, true);
    expect(play.handModels.visible).toBe(true);
    expect(points.visible).toBe(false);
  });

  it("swaps the plain room for the completed room outside the top view", () => {
    const play = createPlayScene();
    const plain = roomOf(play);
    play.setRoomLayer(buildFastRoom());
    expect(play.roomLayer.group.visible).toBe(false);
    play.setViewpoint("player");
    expect(play.roomLayer.group.visible).toBe(true);
    expect(plain?.visible).toBe(false);
    play.setViewpoint("cloud");
    expect(play.roomLayer.group.visible).toBe(true);
    play.setRoomLayer(undefined);
    expect(play.roomLayer.group.visible).toBe(false);
    play.setViewpoint("player");
    expect(plain?.visible).toBe(true);
  });

  it("shows the aligned skeletons only in the realistic preset", () => {
    const play = createPlayScene();
    play.setViewpoint("cloud");
    expect(play.skeleton.group.visible).toBe(false);
    expect(play.lanes.get(64)?.parent?.visible).toBe(false);
    expect(roomOf(play)?.visible).toBe(false);
    const position = play.camera.position.clone();
    play.setViewpoint("realistic");
    expect(play.camera.position).toEqual(position);
    expect(play.models.visible).toBe(true);
    expect(play.keys.size).toBe(61);
    const { group, L, R, update } = play.skeleton;
    expect(group.visible).toBe(true);
    const joints = Array.from({ length: 21 }, (_, i) => new Vector3(i, 2, 3));
    update([
      { side: "L", joints },
      { side: "R", joints },
    ]);
    expect(L.bones.material.color).not.toEqual(R.bones.material.color);
    expect(L.bones.material.depthTest).toBe(false);
    expect(L.bones.count).toBe(23);
    expect(R.dots.material.color.getHex()).toBe(0xffffff);
    expect(R.dots.count).toBe(5);
    const matrix = new Matrix4();
    R.dots.getMatrixAt(2, matrix);
    expect(new Vector3().setFromMatrixPosition(matrix)).toEqual(joints[12]);
    L.bones.getMatrixAt(0, matrix);
    expect(new Vector3().setFromMatrixPosition(matrix)).toEqual(
      new Vector3(7, 2, 3),
    );
    update([{ side: "R", joints }]);
    expect(L.root.visible).toBe(false);
    expect(R.root.visible).toBe(true);
    play.setFreeCamera();
    expect(group.visible).toBe(false);
    expect(play.lanes.get(64)?.parent?.visible).toBe(true);
  });

  it("applies each play preset on fit and shows the room", () => {
    const play = createPlayScene();
    for (const viewpoint of ["player", "side", "front"] as const) {
      play.setViewpoint(viewpoint);
      play.fit(16 / 9);
      const pose = fitViewpoint(viewpoint, 16 / 9);
      expect(play.viewpoint()).toBe(viewpoint);
      expect(play.camera.fov).toBe(pose.fov);
      expect(play.camera.aspect).toBeCloseTo(16 / 9, 5);
      expect(play.camera.position.x).toBeCloseTo(pose.position.x, 5);
      expect(play.camera.position.y).toBeCloseTo(pose.position.y, 5);
      expect(play.target()).toEqual(pose.target);
      expect(roomOf(play)?.visible).toBe(true);
    }
  });

  it("returns to the exact top view", () => {
    const play = createPlayScene();
    play.fit(16 / 9);
    const before = play.camera.position.clone();
    play.setViewpoint("front");
    play.fit(16 / 9);
    play.setViewpoint("top");
    play.fit(16 / 9);
    expect(play.camera.position.distanceTo(before)).toBeCloseTo(0, 5);
    expect(roomOf(play)?.visible).toBe(false);
  });

  it("keeps the camera in free mode and still follows the aspect", () => {
    const play = createPlayScene();
    play.setViewpoint("player");
    play.fit(2);
    play.setFreeCamera();
    play.camera.position.set(3, 9, 12);
    play.fit(1.2);
    expect(play.viewpoint()).toBe("free");
    expect(play.camera.aspect).toBe(1.2);
    expect(play.camera.position.toArray()).toEqual([3, 9, 12]);
    expect(roomOf(play)?.visible).toBe(true);
  });

  it("keeps picking the same key in a preset", () => {
    const play = createPlayScene();
    play.setViewpoint("player");
    play.fit(16 / 9);
    const ndc = new Vector3(stageX(64), 0, 2).project(play.camera);
    expect(play.pick(ndc.x, ndc.y)).toBe(64);
  });
});
