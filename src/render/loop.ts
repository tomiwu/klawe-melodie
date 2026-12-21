export interface Size {
  width: number;
  height: number;
}

export interface Surface {
  cssSize: () => Size;
  pixelRatio: () => number;
  resize: (pixels: Size) => void;
}

export interface Frame {
  nowMs: number;
  size: Size;
  pixelRatio: number;
}

interface LoopDeps {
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
