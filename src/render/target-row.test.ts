import { describe, expect, it } from "vitest";
import { createFakeCanvas } from "../../test/support/fake-canvas";
import { createLayout, padRect } from "./layout";
import type { PadEffect } from "./pads";
import { drawTargetRow, padLook } from "./target-row";

const layout = createLayout(1500, 800);
const off: PadEffect = { glow: false, flash: 0, pulse: 0, wrong: 0 };

describe("padLook", () => {
  it("gives a white-key pad the sticker colour of its note", () => {
    expect(padLook(60, false).fill).toBe("#E53935");
    expect(padLook(64, false).fill).toBe("#FDD835");
  });

  it("gives a black-key pad a dark colour and no frame", () => {
    const look = padLook(61, true);
    expect(look.fill).toBe("#212121");
    expect(look.border).toBeNull();
    expect(look.overlays).toEqual([]);
  });

  it("lights a black pad while its note is played", () => {
    expect(padLook(61, true, { ...off, glow: true }).fill).toBe("#37474F");
  });

  it("frames a pad in white while its note is played", () => {
    expect(padLook(60, false, { ...off, glow: true }).border).toBe("#FFFFFF");
  });

  it("adds a white layer for a flash and a pulse", () => {
    expect(padLook(60, false, { ...off, flash: 1 }).overlays).toEqual([
      "rgba(255,255,255,0.85)",
    ]);
    expect(padLook(60, false, { ...off, pulse: 1 }).overlays).toEqual([
      "rgba(255,255,255,0.50)",
    ]);
  });

  it("gives a wrong key a red frame and a red layer", () => {
    const look = padLook(60, false, { ...off, wrong: 1 });
    expect(look.border).toBe("#FF0000");
    expect(look.overlays).toEqual(["rgba(255,0,0,0.90)"]);
  });
});

describe("drawTargetRow", () => {
  it("draws one pad for every lane, on the hit line, inside the canvas", () => {
    const canvas = createFakeCanvas();
    drawTargetRow(canvas, layout, new Map());
    const rects = canvas.of("fillRect");
    // The row background, 25 pads and the hit line.
    expect(rects).toHaveLength(1 + layout.lanes.length + 1);
    for (const call of rects) {
      const [, y, , height] = call.args as number[];
      expect(y).toBeGreaterThanOrEqual(680);
      expect((y ?? 0) + (height ?? 0)).toBeLessThanOrEqual(800);
    }
  });

  it("draws each pad in its lane in the colour of the note", () => {
    const canvas = createFakeCanvas();
    drawTargetRow(canvas, layout, new Map());
    const pad = padRect(
      layout,
      layout.lanes[0] ?? { x: 0, width: 0, black: false },
    );
    const call = canvas
      .of("fillRect")
      .find((item) => item.args[0] === pad.x && item.args[2] === pad.width);
    expect(call?.fillStyle).toBe("#E53935");
  });

  it("draws the hit line last: bright, across the canvas, on the row top", () => {
    const canvas = createFakeCanvas();
    drawTargetRow(canvas, layout, new Map([[60, { ...off, flash: 1 }]]));
    const rects = canvas.of("fillRect");
    const line = rects[rects.length - 1];
    expect(line?.args[0]).toBe(0);
    expect(line?.args[1]).toBe(680);
    expect(line?.args[2]).toBe(1500);
    expect(Number(line?.args[3])).toBeGreaterThanOrEqual(4);
    expect(line?.fillStyle).toBe("#FFFFFF");
  });

  it("draws the black pads after the white pads", () => {
    const canvas = createFakeCanvas();
    drawTargetRow(canvas, layout, new Map());
    const colours = canvas.of("fillRect").map((call) => call.fillStyle);
    expect(colours.lastIndexOf("#E53935")).toBeLessThan(
      colours.indexOf("#212121"),
    );
  });

  it("draws the frame and the layers of a pad with an effect", () => {
    const canvas = createFakeCanvas();
    drawTargetRow(canvas, layout, new Map([[60, { ...off, wrong: 1 }]]));
    const styles = canvas.of("fillRect").map((call) => call.fillStyle);
    expect(styles).toContain("#FF0000");
    expect(styles).toContain("rgba(255,0,0,0.90)");
  });
});
