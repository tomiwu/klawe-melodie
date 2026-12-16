export interface PointerKeys {
  down: (id: number, x: number, y: number) => void;
  up: (id: number) => void;
  releaseAll: () => void;
}

interface PointerDeps {
  pick: (x: number, y: number) => number | null;
  input: { down: (pitch: number) => void; up: (pitch: number) => void };
}

export function toNdc(
  client: { x: number; y: number },
  box: { left: number; top: number; width: number; height: number },
): { x: number; y: number } {
  return {
    x: ((client.x - box.left) / Math.max(box.width, 1)) * 2 - 1,
    y: -(((client.y - box.top) / Math.max(box.height, 1)) * 2 - 1),
  };
}

export function createPointerKeys(deps: PointerDeps): PointerKeys {
  const held = new Map<number, number>();

  const up = (id: number): void => {
    const pitch = held.get(id);
    if (pitch === undefined) return;
    held.delete(id);
    deps.input.up(pitch);
  };

  return {
    down: (id, x, y) => {
      up(id);
      const pitch = deps.pick(x, y);
      if (pitch === null) return;
      held.set(id, pitch);
      deps.input.down(pitch);
    },
    up,
    releaseAll: () => {
      for (const id of [...held.keys()]) up(id);
    },
  };
}
