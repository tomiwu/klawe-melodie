import { Mesh, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { createFakeCanvas } from "../../test/support/fake-canvas";
import { createHandGuide } from "../hand/guide";
import { fingerX, handX, keyX, thumbX } from "../hand/layout";
import { initialPose, stepPose } from "../hand/motion";
import { POSITIONS } from "../hand/positions";
import { songById } from "../../test/support/songs";
import { createBadges } from "./badges";
import {
  BADGE_CURRENT,
  BADGE_OTHER_OPACITY,
  BADGE_SIZE,
  BADGE_Y,
  FINGER_LENGTHS,
  FINGER_RADIUS,
  KNUCKLE_Z,
  PRESS_ANGLE,
  REST_ANGLE,
  createHand,
  fingerAngle,
  hitLineGuard,
  knuckleY,
  sightlineZ,
} from "./hand";
import { HIT_Z } from "./timing";

const fakeCanvas = () =>
  ({
    width: 0,
    height: 0,
    getContext: () => createFakeCanvas(),
  }) as unknown as HTMLCanvasElement;

const song = songById("cicha-noc");
const guide = createHandGuide(song);
const cue = (index: number) => guide.cue(index);

function walk(node: Object3D, visit: (node: Object3D) => void): void {
  visit(node);
  for (const child of node.children) walk(child, visit);
}

describe("hand model", () => {
  it("has five fingers, five badges, a palm and a sleeve, hidden until a cue", () => {
    const hand = createHand(createBadges(fakeCanvas));
    expect(hand.fingers).toHaveLength(5);
    expect(hand.badges).toHaveLength(5);
    expect(hand.group.visible).toBe(false);
    expect(hand.state()).toEqual({
      visible: false,
      x: 0,
      finger: null,
      hand: null,
      mirrored: false,
      down: [],
    });
  });

  it("puts the thumb on the first key of the position and slides with the pose", () => {
    const hand = createHand(createBadges(fakeCanvas));
    const first = cue(0);
    hand.apply(initialPose(first), first);
    expect(hand.group.position.x).toBe(thumbX(first?.thumb ?? 0));
    const moved = song.notes.findIndex(
      (_, at) => cue(at)?.thumb !== first?.thumb,
    );
    const second = cue(moved);
    let pose = initialPose(first);
    pose = stepPose(pose, second, 500);
    hand.apply(pose, second);
    expect(hand.group.position.x).toBeGreaterThan(thumbX(first?.thumb ?? 0));
    expect(hand.group.position.x).toBeLessThanOrEqual(
      thumbX(second?.thumb ?? 0),
    );
  });

  it("presses only the finger of the current note", () => {
    const hand = createHand(createBadges(fakeCanvas));
    const first = cue(0);
    let pose = initialPose(first);
    pose = stepPose(pose, first, 1000);
    hand.apply(pose, first);
    const number = first?.finger ?? 0;
    for (const [at, bone] of hand.fingers.entries()) {
      const angle = -bone.rotation.x;
      if (at + 1 === number) expect(angle).toBeCloseTo(PRESS_ANGLE, 1);
      else expect(angle).toBeCloseTo(REST_ANGLE, 1);
    }
    expect(hand.state().finger).toBe(number);
  });

  it("makes the current badge big and bright and the others small and dim", () => {
    const hand = createHand(createBadges(fakeCanvas));
    const first = cue(0);
    hand.apply(initialPose(first), first);
    const number = first?.finger ?? 0;
    for (const [at, sprite] of hand.badges.entries()) {
      const isCurrent = at + 1 === number;
      expect(sprite.material.opacity).toBe(isCurrent ? 1 : BADGE_OTHER_OPACITY);
      expect(sprite.scale.x > BADGE_SIZE).toBe(isCurrent);
    }
    expect(hand.badges[number - 1]?.scale.x).toBeCloseTo(
      BADGE_SIZE * BADGE_CURRENT,
    );
  });

  it("hides the hand when there is no cue, and the badges without textures", () => {
    const bare = createHand({ texture: () => null });
    expect(bare.badges.every((sprite) => !sprite.visible)).toBe(true);
    const hand = createHand(createBadges(fakeCanvas));
    const first = cue(0);
    hand.apply(initialPose(first), first);
    expect(hand.group.visible).toBe(true);
    hand.apply(initialPose(null), null);
    expect(hand.group.visible).toBe(false);
  });

  it("mirrors the left hand and keeps the right hand as it is", () => {
    const song = songById("cicha-noc");
    const hand = createHand(createBadges(fakeCanvas));
    const left = createHandGuide(song, "twoHands").cue(0);
    hand.apply(initialPose(left), left);
    expect(hand.state()).toMatchObject({
      hand: left?.hand,
      mirrored: left?.hand === "L",
    });
    const cues = song.notes.map((_, at) =>
      createHandGuide(song, "twoHands").cue(at),
    );
    const lefts = cues.find((item) => item?.hand === "L") ?? null;
    const rights = cues.find((item) => item?.hand === "R") ?? null;
    hand.apply(initialPose(lefts), lefts);
    expect(hand.group.scale.x).toBe(-1);
    expect(hand.state().mirrored).toBe(true);
    hand.apply(initialPose(rights), rights);
    expect(hand.group.scale.x).toBe(1);
    expect(hand.state()).toMatchObject({ hand: "R", mirrored: false });
  });

  it("shows the hand letter on the badges of the fingers", () => {
    const hand = createHand(createBadges(fakeCanvas));
    const song = songById("cicha-noc");
    const guide = createHandGuide(song, "twoHands");
    const plain = hand.badges[0]?.material.map;
    const cue = guide.cue(0);
    hand.apply(initialPose(cue), cue);
    expect(hand.badges[0]?.material.map).not.toBe(plain);
    const one = createHandGuide(song, "oneHand").cue(0);
    hand.apply(initialPose(one), one);
    expect(hand.badges[0]?.material.map).toBe(plain);
  });

  it("casts no shadow", () => {
    const hand = createHand(createBadges(fakeCanvas));
    const shadows: boolean[] = [];
    walk(hand.group, (node) => {
      if (node instanceof Mesh) shadows.push(node.castShadow);
    });
    expect(shadows.length).toBeGreaterThan(5);
    expect(shadows.every((shadow) => !shadow)).toBe(true);
  });
});

describe("finger angle", () => {
  it("goes from the rest angle to the press angle", () => {
    expect(fingerAngle(0)).toBe(REST_ANGLE);
    expect(fingerAngle(1)).toBe(PRESS_ANGLE);
  });
});

describe("the hand does not hide the hit line", () => {
  it("keeps every finger tip and badge behind the guard line in the view of the camera", () => {
    const guard = hitLineGuard();
    expect(guard).toBeGreaterThan(HIT_Z);
    for (const [at, length] of FINGER_LENGTHS.entries()) {
      const y = knuckleY(at + 1) - length * Math.sin(REST_ANGLE);
      const z = KNUCKLE_Z - length * Math.cos(REST_ANGLE);
      expect(sightlineZ(z - FINGER_RADIUS, y + FINGER_RADIUS)).toBeGreaterThan(
        guard,
      );
    }
    const top = BADGE_Y + (BADGE_SIZE * BADGE_CURRENT) / 2;
    expect(sightlineZ(KNUCKLE_Z - 0.2, top)).toBeGreaterThan(guard);
  });

  it("puts each finger over its key in every position", () => {
    for (const [index, position] of POSITIONS.entries()) {
      for (const [at, pitch] of position.keys.entries()) {
        expect(handX(index) + fingerX(at + 1)).toBe(keyX(pitch));
      }
    }
  });
});
