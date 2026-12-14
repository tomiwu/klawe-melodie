import type { CanvasLike } from "../../src/render/blocks";

// Recording fake of the canvas context. Each call keeps a snapshot of the
// style properties, so tests can check the colour that a fill used.

export interface DrawCall {
  op: string;
  args: readonly unknown[];
  fillStyle: string;
  strokeStyle: string;
  font: string;
}

export interface FakeCanvas extends CanvasLike {
  readonly calls: DrawCall[];
  of: (op: string) => DrawCall[];
}

export function createFakeCanvas(): FakeCanvas {
  const calls: DrawCall[] = [];
  const canvas: FakeCanvas = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    calls,
    of: (op) => calls.filter((call) => call.op === op),
    setTransform: method("setTransform"),
    clearRect: method("clearRect"),
    fillRect: method("fillRect"),
    beginPath: method("beginPath"),
    moveTo: method("moveTo"),
    lineTo: method("lineTo"),
    roundRect: method("roundRect"),
    arc: method("arc"),
    fill: method("fill"),
    stroke: method("stroke"),
    fillText: method("fillText"),
  };
  function method(op: string): (...args: unknown[]) => void {
    return (...args) => {
      record(op, args);
    };
  }
  function record(op: string, args: readonly unknown[]): void {
    calls.push({
      op,
      args,
      fillStyle: canvas.fillStyle,
      strokeStyle: canvas.strokeStyle,
      font: canvas.font,
    });
  }
  return canvas;
}
