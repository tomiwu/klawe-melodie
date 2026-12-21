import type { KeyboardView } from "../ui/keyboard";

export type StageState = "unavailable" | "ready";

export interface StageView {
  mark: KeyboardView["mark"];
  start: () => void;
  stop: () => void;
}

interface StageDeps {
  load: (onLost: () => void) => Promise<StageView | null>;
  render: (visible: boolean, state: StageState | null) => void;
}

export interface Stage3d extends KeyboardView {
  show: (wanted: boolean) => void;
}

export function createStage(deps: StageDeps): Stage3d {
  let wanted = false;
  let running = false;
  let loading = false;
  let state: StageState | null = null;
  let view: StageView | null = null;

  const update = (): void => {
    const visible = wanted && view !== null;
    deps.render(visible, state);
    if (visible === running) return;
    running = visible;
    if (visible) view?.start();
    else view?.stop();
  };

  const lost = (): void => {
    view?.stop();
    running = false;
    view = null;
    state = "unavailable";
    update();
  };

  const settle = (loaded: StageView | null): void => {
    view = loaded;
    state = loaded === null ? "unavailable" : "ready";
    update();
  };

  const fetchView = (): void => {
    if (loading || state !== null) return;
    loading = true;
    void deps.load(lost).then(settle, () => {
      settle(null);
    });
  };

  return {
    show: (next) => {
      wanted = next;
      if (next) fetchView();
      update();
    },
    mark: (pitch, mark, on) => {
      view?.mark(pitch, mark, on);
    },
  };
}
