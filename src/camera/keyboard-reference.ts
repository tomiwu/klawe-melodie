import type { Pixels } from "./pixels";
import { sameSize } from "./pixels";

export interface ReferenceOptions {
  readonly alpha?: number;
  readonly warmup?: number;
}

interface Store {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

function copy(next: Pixels): Store {
  return {
    width: next.width,
    height: next.height,
    rgba: Uint8ClampedArray.from(next.rgba),
  };
}

function blend(store: Store, next: Pixels, alpha: number) {
  for (let i = 0; i < store.rgba.length; i++) {
    const old = store.rgba[i] ?? 0;
    store.rgba[i] = old + ((next.rgba[i] ?? 0) - old) * alpha;
  }
}

export function keyboardReference({
  alpha = 0.25,
  warmup = 3,
}: ReferenceOptions = {}) {
  let store: Store | undefined;
  let clean = 0;
  function capture(next: Pixels) {
    if (store && sameSize(store, next)) {
      blend(store, next, alpha);
      clean++;
      return;
    }
    store = copy(next);
    clean = 1;
  }
  const ready = () => clean >= warmup;
  return {
    observe(next: Pixels, handsPresent: boolean) {
      if (!handsPresent) capture(next);
    },
    ready,
    frame(): Pixels | undefined {
      return ready() ? store : undefined;
    },
    reset() {
      store = undefined;
      clean = 0;
    },
  };
}

export type KeyboardReference = ReturnType<typeof keyboardReference>;
