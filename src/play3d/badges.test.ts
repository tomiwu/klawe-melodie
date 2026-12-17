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
    expect(contexts).toHaveLength(5);
    const texts = contexts.map((context) => context.of("fillText")[0]?.args[0]);
    expect(texts).toEqual(["1", "2", "3", "4", "5"]);
    const disc = contexts[0]?.of("fill")[0];
    expect(disc?.fillStyle).toBe("#ffffff");
    expect(contexts[0]?.of("arc")[0]?.args[0]).toBe(BADGE_SIZE_PX / 2);
    expect(badges.texture(3)).not.toBeNull();
    expect(badges.texture(3)).not.toBe(badges.texture(4));
  });

  it("gives no texture for a number that is not a finger", () => {
    expect(setup().badges.texture(6)).toBeNull();
  });

  it("gives no texture when the canvas has no 2D context", () => {
    expect(setup(false).badges.texture(1)).toBeNull();
    expect(NO_BADGES.texture(1)).toBeNull();
  });
});
