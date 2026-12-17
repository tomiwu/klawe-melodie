import { describe, expect, it } from "vitest";
import { createFakeCanvas } from "../../test/support/fake-canvas";
import { pl } from "../i18n/pl";
import { LARGE_FONT, NORMAL_FONT, NO_LABELS, createLabels } from "./labels";

function setup() {
  const contexts: ReturnType<typeof createFakeCanvas>[] = [];
  const labels = createLabels(() => {
    const context = createFakeCanvas();
    contexts.push(context);
    return {
      width: 0,
      height: 0,
      getContext: () => context,
    } as unknown as HTMLCanvasElement;
  });
  return { labels, contexts };
}

describe("label textures", () => {
  it("makes one normal and one large texture for each solfege name", () => {
    const { labels, contexts } = setup();
    expect(contexts).toHaveLength(14);
    const texts = contexts.flatMap((context) =>
      context.of("fillText").map((call) => call.args[0]),
    );
    expect(new Set(texts)).toEqual(new Set(pl.solfege));
    const fonts = new Set(contexts.map((c) => c.of("fillText")[0]?.font));
    expect(fonts).toEqual(
      new Set([
        `${String(NORMAL_FONT)}px sans-serif`,
        `${String(LARGE_FONT)}px sans-serif`,
      ]),
    );
    expect(labels.material(60, false)).not.toBeNull();
  });

  it("shares a material between the same names in two octaves", () => {
    const { labels } = setup();
    expect(labels.material(60, false)).toBe(labels.material(72, false));
    expect(labels.material(60, false)).not.toBe(labels.material(60, true));
  });

  it("has no label for a black key", () => {
    const { labels } = setup();
    expect(labels.material(61, false)).toBeNull();
  });

  it("paints dark text on the yellow and the light blue name", () => {
    const { contexts } = setup();
    const colours = new Set(
      contexts.map((c) => c.of("fillText")[0]?.fillStyle),
    );
    expect(colours).toEqual(new Set(["white", "black"]));
  });

  it("has an empty set without a canvas", () => {
    expect(NO_LABELS.material(60, false)).toBeNull();
    const labels = createLabels(
      () => ({ getContext: () => null }) as unknown as HTMLCanvasElement,
    );
    expect(labels.material(60, true)).toBeNull();
  });
});
