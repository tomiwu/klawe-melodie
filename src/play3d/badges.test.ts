import { describe, expect, it } from "vitest";
import { createFakeCanvas } from "../../test/support/fake-canvas";
import { BADGE_SIZE_PX, NO_BADGES, createBadges } from "./badges";

function setup(withContext = true) {
  const contexts: ReturnType<typeof createFakeCanvas>[] = [];
  const badges = createBadges(() => {
    const context = createFakeCanvas();
    contexts.push(context);
    return {
      width: 0,
      height: 0,
      getContext: () => (withContext ? context : null),
    } as unknown as HTMLCanvasElement;
  });
  return { badges, contexts };
}

describe("finger badges", () => {
  it("draws a white disc with the finger number, for fingers 1 to 5", () => {
    const { badges, contexts } = setup();
    expect(contexts).toHaveLength(15);
    const texts = contexts.map((context) => context.of("fillText")[0]?.args[0]);
    expect(texts.slice(0, 5)).toEqual(["1", "2", "3", "4", "5"]);
    const disc = contexts[0]?.of("fill")[0];
    expect(disc?.fillStyle).toBe("#ffffff");
    expect(contexts[0]?.of("arc")[0]?.args[0]).toBe(BADGE_SIZE_PX / 2);
    expect(badges.texture(3)).not.toBeNull();
    expect(badges.texture(3)).not.toBe(badges.texture(4));
  });

  it("draws the Polish hand letter with the number on a coloured disc", () => {
    const { badges, contexts } = setup();
    const texts = contexts.map((context) => context.of("fillText")[0]?.args[0]);
    expect(texts.slice(5, 10)).toEqual(["L1", "L2", "L3", "L4", "L5"]);
    expect(texts.slice(10)).toEqual(["P1", "P2", "P3", "P4", "P5"]);
    const fills = contexts.map((context) => context.of("fill")[0]?.fillStyle);
    expect(new Set([fills[0], fills[5], fills[10]]).size).toBe(3);
    expect(badges.texture(2, "L")).not.toBe(badges.texture(2, "R"));
    expect(badges.texture(2, "R")).not.toBe(badges.texture(2));
  });

  it("gives no texture for a number that is not a finger", () => {
    expect(setup().badges.texture(6)).toBeNull();
  });

  it("gives no texture when the canvas has no 2D context", () => {
    expect(setup(false).badges.texture(1)).toBeNull();
    expect(NO_BADGES.texture(1)).toBeNull();
  });
});
