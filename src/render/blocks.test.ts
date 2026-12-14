import { describe, expect, it } from "vitest";
import { createFakeCanvas } from "../../test/support/fake-canvas";
import { drawBlock, drawFrame, drawGame, drawScene } from "./blocks";
import { createLayout, type FallingNote } from "./layout";
import type { Frame } from "./loop";

// Width 1500, height 800: white lane 100 px, hit line at y 680.
const layout = createLayout(1500, 800);

// A block 150 px high that ends on the hit line.
const rect = { y: 530, height: 150 };

function lane(pitch: number) {
  const found = layout.lanes[pitch - layout.low];
  if (!found) throw new Error("no lane");
  return found;
}

describe("drawBlock", () => {
  it("fills a white-key block with the sticker colour", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(72), rect, 72, false);
    const fills = canvas.of("fill");
    expect(fills).toHaveLength(1);
    expect(fills[0]?.fillStyle).toBe("#E53935");
  });

  it("rounds the block inside its lane", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(62), rect, 62, false);
    const [x, y, width, height, radius] = canvas.of("roundRect")[0]?.args ?? [];
    expect(x).toBeGreaterThan(100);
    expect(y).toBe(530);
    expect(width).toBeLessThan(100);
    expect(Number(x) + Number(width)).toBeLessThan(200);
    expect(height).toBe(150);
    expect(Number(radius)).toBeGreaterThan(0);
  });

  it("draws no label and no dot with hints off", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(72), rect, 72, false);
    expect(canvas.of("fillText")).toHaveLength(0);
    expect(canvas.of("arc")).toHaveLength(0);
  });

  it("writes the solfege name in white on a C block with hints on", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(72), rect, 72, true);
    const [text] = canvas.of("fillText");
    expect(text?.args[0]).toBe("do");
    expect(text?.fillStyle).toBe("white");
  });

  it("writes the solfege name in black on an E block", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(64), rect, 64, true);
    const [text] = canvas.of("fillText");
    expect(text?.args[0]).toBe("mi");
    expect(text?.fillStyle).toBe("black");
  });

  it("centres the label in the lane", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(62), rect, 62, true);
    const [text] = canvas.of("fillText");
    expect(text?.args[1]).toBe(150);
  });

  it("skips the label when the block is too short for it", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(62), { y: 670, height: 10 }, 62, true);
    expect(canvas.of("fillText")).toHaveLength(0);
  });

  it("draws a white dot on middle C", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(60), rect, 60, false);
    const dots = canvas.of("arc");
    expect(dots).toHaveLength(1);
    expect(dots[0]?.args[0]).toBe(50);
    const fills = canvas.of("fill");
    expect(fills).toHaveLength(2);
    expect(fills[1]?.fillStyle).toBe("white");
  });

  it("draws no dot on C in another octave", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(72), rect, 72, true);
    expect(canvas.of("arc")).toHaveLength(0);
  });

  it("draws a black-key block slate with a thin white outline and no label", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(61), rect, 61, true);
    expect(canvas.of("fill")[0]?.fillStyle).toBe("#37474F");
    const strokes = canvas.of("stroke");
    expect(strokes).toHaveLength(1);
    expect(strokes[0]?.strokeStyle).toBe("white");
    expect(canvas.lineWidth).toBeLessThanOrEqual(2);
    expect(canvas.of("fillText")).toHaveLength(0);
  });

  it("draws no outline on a white-key block", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(62), rect, 62, true);
    expect(canvas.of("stroke")).toHaveLength(0);
  });
});

describe("drawBlock large", () => {
  it("fills more of the lane than a normal block", () => {
    const normal = createFakeCanvas();
    drawBlock(normal, lane(72), rect, 72, false);
    const large = createFakeCanvas();
    drawBlock(large, lane(72), rect, 72, false, true);
    const before = normal.of("roundRect")[0]?.args ?? [];
    const after = large.of("roundRect")[0]?.args ?? [];
    expect(Number(after[2])).toBeGreaterThan(Number(before[2]));
    expect(Number(after[0])).toBeLessThan(Number(before[0]));
    expect(after[2]).toBeLessThan(100);
  });

  it("writes a bigger solfege name with hints on", () => {
    const normal = createFakeCanvas();
    drawBlock(normal, lane(72), rect, 72, true);
    const large = createFakeCanvas();
    drawBlock(large, lane(72), rect, 72, true, true);
    const size = (font: string | undefined): number => parseInt(font ?? "0");
    expect(size(large.of("fillText")[0]?.font)).toBeGreaterThan(
      size(normal.of("fillText")[0]?.font),
    );
  });

  it("writes no solfege name with hints off", () => {
    const canvas = createFakeCanvas();
    drawBlock(canvas, lane(72), rect, 72, false, true);
    expect(canvas.of("fillText")).toHaveLength(0);
  });
});

describe("drawScene", () => {
  const notes: FallingNote[] = [
    { pitch: 60, startSec: 2, durationSec: 1 },
    { pitch: 64, startSec: 3, durationSec: 1 },
    { pitch: 62, startSec: 60, durationSec: 1 },
    { pitch: 40, startSec: 2, durationSec: 1 },
  ];

  it("clears the canvas, then draws the hit line", () => {
    const canvas = createFakeCanvas();
    drawScene(canvas, layout, [], 0, false);
    expect(canvas.calls[0]?.op).toBe("fillRect");
    const lines = canvas.of("fillRect");
    const hitLine = lines[lines.length - 1];
    expect(hitLine?.args[1]).toBeLessThanOrEqual(680);
    expect(Number(hitLine?.args[1]) + Number(hitLine?.args[3])).toBeGreaterThan(
      680,
    );
    expect(hitLine?.args[2]).toBe(1500);
  });

  it("draws visible blocks only and skips notes outside the lanes", () => {
    const canvas = createFakeCanvas();
    drawScene(canvas, layout, notes, 2, false);
    // C at 2 s and E at 3 s are visible. D at 60 s is far above. 40 has no lane.
    expect(canvas.of("roundRect")).toHaveLength(2);
  });

  it("draws the hit line under the blocks", () => {
    const canvas = createFakeCanvas();
    drawScene(canvas, layout, notes, 2, false);
    const lastRect = canvas.calls
      .map((call) => call.op)
      .lastIndexOf("fillRect");
    const firstBlock = canvas.calls.findIndex(
      (call) => call.op === "roundRect",
    );
    expect(lastRect).toBeLessThan(firstBlock);
  });

  it("passes the hints flag on to the blocks", () => {
    const canvas = createFakeCanvas();
    drawScene(canvas, layout, notes, 2, true);
    expect(canvas.of("fillText").map((call) => call.args[0])).toEqual([
      "do",
      "mi",
    ]);
  });
});

describe("drawFrame", () => {
  it("scales to the pixel ratio and draws the scene for the song time", () => {
    const canvas = createFakeCanvas();
    const frame: Frame = {
      nowMs: 2000,
      size: { width: 1500, height: 800 },
      pixelRatio: 2,
    };
    const notes: FallingNote[] = [{ pitch: 60, startSec: 1, durationSec: 1 }];
    drawFrame(canvas, frame, { notes, startMs: 1000, speed: 100, hints: true });
    expect(canvas.calls[0]).toMatchObject({
      op: "setTransform",
      args: [2, 0, 0, 2, 0, 0],
    });
    // Song time is 1 s: the C block has its bottom on the hit line.
    const [block] = canvas.of("roundRect");
    expect(Number(block?.args[1]) + Number(block?.args[3])).toBe(680);
  });

  it("uses the speed to turn wall time into song time", () => {
    const canvas = createFakeCanvas();
    const frame: Frame = {
      nowMs: 3000,
      size: { width: 1500, height: 800 },
      pixelRatio: 1,
    };
    const notes: FallingNote[] = [{ pitch: 60, startSec: 1, durationSec: 1 }];
    drawFrame(canvas, frame, { notes, startMs: 1000, speed: 50, hints: false });
    // 2 s wall time at 50 % is 1 s song time.
    const [block] = canvas.of("roundRect");
    expect(Number(block?.args[1]) + Number(block?.args[3])).toBe(680);
  });
});

describe("draw time", () => {
  it("draws 40 visible blocks in under 4 ms per frame", () => {
    const notes: FallingNote[] = Array.from({ length: 40 }, (_, index) => ({
      pitch: 60 + (index % 25),
      startSec: index * 0.1,
      durationSec: 0.3,
    }));
    const frames = 200;
    const canvas = createFakeCanvas();
    drawScene(canvas, layout, notes, 1, true);
    const visible = canvas.of("roundRect").length;
    expect(visible).toBe(40);
    const started = performance.now();
    for (let index = 0; index < frames; index += 1) {
      const target = createFakeCanvas();
      drawScene(target, layout, notes, 1, true);
    }
    const perFrame = (performance.now() - started) / frames;
    console.log(`draw time per frame, 40 blocks: ${perFrame.toFixed(3)} ms`);
    expect(perFrame).toBeLessThan(4);
  });
});

describe("drawGame", () => {
  const frame: Frame = {
    nowMs: 5000,
    size: { width: 1500, height: 800 },
    pixelRatio: 1,
  };
  const notes: FallingNote[] = [
    { pitch: 60, startSec: 1, durationSec: 1 },
    { pitch: 64, startSec: 2, durationSec: 1 },
  ];

  it("draws the scene at the song time of the game", () => {
    const canvas = createFakeCanvas();
    drawGame(canvas, frame, {
      notes,
      songSec: 1,
      hints: false,
      large: false,
      shake: null,
    });
    const [block] = canvas.of("roundRect");
    expect(Number(block?.args[1]) + Number(block?.args[3])).toBe(680);
  });

  it("shifts the block of the shake sideways", () => {
    const still = createFakeCanvas();
    drawGame(still, frame, {
      notes,
      songSec: 1,
      hints: false,
      large: false,
      shake: null,
    });
    const shaken = createFakeCanvas();
    // 20 ms into the shake the offset is not zero.
    const shake = { index: 0, startMs: 4980 };
    drawGame(shaken, frame, {
      notes,
      songSec: 1,
      hints: false,
      large: false,
      shake,
    });
    const [before] = still.of("roundRect");
    const [after] = shaken.of("roundRect");
    expect(after?.args[0]).not.toBe(before?.args[0]);
    expect(after?.args[1]).toBe(before?.args[1]);
  });

  it("shakes only the block of the index", () => {
    const still = createFakeCanvas();
    drawGame(still, frame, {
      notes,
      songSec: 1.5,
      hints: false,
      large: false,
      shake: null,
    });
    const shaken = createFakeCanvas();
    const shake = { index: 0, startMs: 4980 };
    drawGame(shaken, frame, {
      notes,
      songSec: 1.5,
      hints: false,
      large: false,
      shake,
    });
    expect(shaken.of("roundRect")[1]?.args[0]).toBe(
      still.of("roundRect")[1]?.args[0],
    );
  });

  it("stops the shake after 200 ms", () => {
    const still = createFakeCanvas();
    drawGame(still, frame, {
      notes,
      songSec: 1,
      hints: false,
      large: false,
      shake: null,
    });
    const late = createFakeCanvas();
    const shake = { index: 0, startMs: 4800 };
    drawGame(late, frame, {
      notes,
      songSec: 1,
      hints: false,
      large: false,
      shake,
    });
    expect(late.of("roundRect")[0]?.args[0]).toBe(
      still.of("roundRect")[0]?.args[0],
    );
  });

  it("draws large blocks when the scene asks for them", () => {
    const still = createFakeCanvas();
    drawGame(still, frame, {
      notes,
      songSec: 1,
      hints: false,
      large: false,
      shake: null,
    });
    const large = createFakeCanvas();
    drawGame(large, frame, {
      notes,
      songSec: 1,
      hints: false,
      large: true,
      shake: null,
    });
    expect(Number(large.of("roundRect")[0]?.args[2])).toBeGreaterThan(
      Number(still.of("roundRect")[0]?.args[2]),
    );
  });
});
