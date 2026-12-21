import type { CanvasLike } from "../../src/render/blocks";
import type { CanvasSource } from "../../src/play3d/canvas-source";

interface DrawCall {
  op: string;
  args: readonly unknown[];
  fillStyle: CanvasLike["fillStyle"];
  strokeStyle: CanvasLike["strokeStyle"];
  font: string;
}

interface FakeCanvas extends CanvasLike {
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
    fillRect: method("fillRect"),
    beginPath: method("beginPath"),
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

export function createFakeSource(
  context: CanvasLike | null = createFakeCanvas(),
): CanvasSource {
  return {
    target: { width: 0, height: 0, getContext: () => context },
    image: { width: 0, height: 0, close: () => undefined },
  };
}
