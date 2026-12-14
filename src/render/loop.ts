// Frame loop with injected clock, scheduler and surface. No DOM types here:
// the browser entry gives small adapters over the canvas and requestAnimationFrame.

export interface Size {
  width: number;
  height: number;
}

// The canvas, seen through what the loop needs.
export interface Surface {
  // Size on the page in CSS pixels.
  cssSize: () => Size;
  pixelRatio: () => number;
  // Set the size of the backing store in device pixels.
  resize: (pixels: Size) => void;
}

export interface Frame {
  nowMs: number;
  size: Size;
  pixelRatio: number;
}

export interface LoopDeps {
  surface: Surface;
  clock: { now: () => number };
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
  draw: (frame: Frame) => void;
}

export interface Loop {
  start: () => void;
  stop: () => void;
}

export function backingSize(size: Size, pixelRatio: number): Size {
  return {
    width: Math.round(size.width * pixelRatio),
    height: Math.round(size.height * pixelRatio),
  };
}

export function createLoop(deps: LoopDeps): Loop {
  let pending: number | null = null;
  let applied = "";

  // Setting the backing size clears the canvas, so do it only on change.
  const syncSize = (size: Size, pixelRatio: number): void => {
    const pixels = backingSize(size, pixelRatio);
    const key = `${String(pixels.width)}x${String(pixels.height)}`;
    if (key === applied) return;
    applied = key;
    deps.surface.resize(pixels);
  };

  const frame = (): void => {
    if (pending === null) return;
    const size = deps.surface.cssSize();
    const pixelRatio = deps.surface.pixelRatio();
    syncSize(size, pixelRatio);
    deps.draw({ nowMs: deps.clock.now(), size, pixelRatio });
    pending = deps.requestFrame(frame);
  };

  return {
    start: () => {
      if (pending !== null) return;
      pending = deps.requestFrame(frame);
    },
    stop: () => {
      if (pending === null) return;
      deps.cancelFrame(pending);
      pending = null;
    },
  };
}
