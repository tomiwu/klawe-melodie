import { describe, expect, it } from "vitest";
import { BLACK_KEY_COLOUR, colourOf } from "../notes/colours";
import {
  FLASH_MS,
  flashLevel,
  padEffects,
  type PadEffect,
} from "../render/pads";
import { mix, paintPad, parseHex } from "./feedback";

const idle: PadEffect = { glow: false, flash: 0, pulse: 0, wrong: 0 };
const effect = (extra: Partial<PadEffect>): PadEffect => ({
  ...idle,
  ...extra,
});

describe("hex colours", () => {
  it("reads a hex colour as numbers from 0 to 1", () => {
    expect(parseHex("#FF8000")).toEqual({ r: 1, g: 128 / 255, b: 0 });
  });
});

describe("mix", () => {
  it("goes from the base to the other colour", () => {
    const black = { r: 0, g: 0, b: 0 };
    const white = { r: 1, g: 1, b: 1 };
    expect(mix(black, white, 0)).toEqual(black);
    expect(mix(black, white, 0.5)).toEqual({ r: 0.5, g: 0.5, b: 0.5 });
    expect(mix(black, white, 1)).toEqual(white);
  });
});

describe("pad paint", () => {
  it("keeps the 2D colour and no frame for an idle pad", () => {
    expect(paintPad(60, false, idle)).toEqual({
      rgb: parseHex(colourOf(60)),
      frame: null,
    });
    expect(paintPad(61, true, idle).rgb).toEqual(parseHex("#212121"));
  });

  it("lights a black pad and gives a white frame when a note sounds", () => {
    const paint = paintPad(61, true, effect({ glow: true }));
    expect(paint.rgb).toEqual(parseHex(BLACK_KEY_COLOUR));
    expect(paint.frame).toBe("white");
  });

  it("mixes white into the pad for a flash and for a pulse", () => {
    const base = parseHex(colourOf(60));
    const flash = paintPad(60, false, effect({ flash: 1 })).rgb;
    expect(flash).toEqual(mix(base, { r: 1, g: 1, b: 1 }, 0.85));
    const pulse = paintPad(60, false, effect({ pulse: 1 }));
    expect(pulse.rgb).toEqual(mix(base, { r: 1, g: 1, b: 1 }, 0.5));
    expect(pulse.frame).toBe("white");
  });

  it("goes red with a red frame for a wrong key", () => {
    const paint = paintPad(62, false, effect({ wrong: 1 }));
    expect(paint.frame).toBe("red");
    expect(paint.rgb.r).toBeGreaterThan(paint.rgb.g);
    expect(paint.rgb.g).toBeLessThan(0.15);
  });

  it("fades back to the idle colour when the flash ends", () => {
    const fading = flashLevel(FLASH_MS - 1);
    const paint = paintPad(60, false, effect({ flash: fading }));
    const base = parseHex(colourOf(60));
    expect(Math.abs(paint.rgb.g - base.g)).toBeLessThan(0.01);
  });

  it("works from the effects of the 2D view", () => {
    const notes = [{ pitch: 60, startSec: 0, durationSec: 1 }];
    const effects = padEffects(
      notes,
      0.1,
      { pulse: [], cues: [], flashOnStart: true },
      0,
    );
    const lit = effects.get(60) ?? idle;
    expect(paintPad(60, false, lit).rgb.g).toBeGreaterThan(
      parseHex(colourOf(60)).g,
    );
  });
});
