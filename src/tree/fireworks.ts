import type { Tree } from "./client";
import type { Schedule } from "./sender";

export const FIREWORKS_MS = 8000;
const WRONG_SHARE = 4;

export function isGoodPlay(wrong: number, notes: number): boolean {
  return wrong * WRONG_SHARE <= notes;
}

interface FireworksDeps {
  tree: Pick<Tree, "readEffect" | "command">;
  schedule: Schedule;
}

export interface Fireworks {
  start: () => void;
  leave: () => void;
}

interface Pending {
  effect: string;
  cancel: () => void;
}

export function createFireworks(deps: FireworksDeps): Fireworks {
  let session = 0;
  let pending: Pending | null = null;

  const restore = (effect: string): void => {
    void deps.tree.command(`effect ${effect}`);
  };

  const begin = async (id: number): Promise<void> => {
    const effect = await deps.tree.readEffect();
    if (id !== session) return;
    await deps.tree.command("effect fireworks");
    if (effect === null) return;
    if (id !== session) {
      restore(effect);
      return;
    }
    const cancel = deps.schedule(() => {
      pending = null;
      restore(effect);
    }, FIREWORKS_MS);
    pending = { effect, cancel };
  };

  return {
    start: () => {
      session += 1;
      void begin(session);
    },
    leave: () => {
      session += 1;
      if (pending === null) return;
      pending.cancel();
      restore(pending.effect);
      pending = null;
    },
  };
}
