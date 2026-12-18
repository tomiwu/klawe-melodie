const MIN_GAP_MS = 50;
export const MAX_QUEUE = 64;

export type Schedule = (run: () => void, ms: number) => () => void;

interface SenderDeps {
  clock: { now: () => number };
  schedule: Schedule;
}

interface Entry {
  run: () => Promise<void>;
  essential: boolean;
  drop: () => void;
}

export interface Sender {
  submit: <T>(run: () => Promise<T>, essential?: boolean) => Promise<T | null>;
}

function dropIndex(queue: readonly Entry[]): number {
  const plain = queue.findIndex((entry) => !entry.essential);
  return plain === -1 ? 0 : plain;
}

export function createSender(deps: SenderDeps): Sender {
  const queue: Entry[] = [];
  let busy = false;
  let waiting = false;
  let lastStart = -MIN_GAP_MS;

  const pump = (): void => {
    const entry = queue[0];
    if (busy || waiting || entry === undefined) return;
    const wait = lastStart + MIN_GAP_MS - deps.clock.now();
    if (wait > 0) {
      waiting = true;
      deps.schedule(() => {
        waiting = false;
        pump();
      }, wait);
      return;
    }
    queue.shift();
    busy = true;
    lastStart = deps.clock.now();
    void entry.run().then(() => {
      busy = false;
      pump();
    });
  };

  const makeRoom = (): void => {
    if (queue.length < MAX_QUEUE) return;
    const [dropped] = queue.splice(dropIndex(queue), 1);
    dropped?.drop();
  };

  return {
    submit: <T>(run: () => Promise<T>, essential = false) =>
      new Promise<T | null>((resolve) => {
        makeRoom();
        queue.push({
          essential,
          run: async () => {
            try {
              resolve(await run());
            } catch {
              resolve(null);
            }
          },
          drop: () => {
            resolve(null);
          },
        });
        pump();
      }),
  };
}
