import type { RoomBuild } from "./room-layer";

export type RoomMode = "off" | "fast" | "world";
export const roomModes: readonly RoomMode[] = ["off", "fast", "world"];

export interface RoomState {
  mode: RoomMode;
  busy: boolean;
}

interface RoomDeps {
  build: () => Promise<RoomBuild | undefined>;
  apply: (build: RoomBuild | undefined) => void;
  render: (state: RoomState) => void;
}

export function roomMode(query: URLSearchParams): RoomMode {
  return roomModes.find((mode) => mode === query.get("room")) ?? "off";
}

export function createRoomControl(deps: RoomDeps) {
  const state: RoomState = { mode: "off", busy: false };
  let ticket = 0;
  const show = () => {
    deps.render({ ...state });
  };

  async function build() {
    const mine = ++ticket;
    state.busy = true;
    show();
    const result = await deps.build().catch(() => undefined);
    if (mine !== ticket) return;
    state.busy = false;
    deps.apply(result);
    show();
  }

  function select(mode: RoomMode) {
    state.mode = mode;
    if (mode === "fast") return build();
    ticket += 1;
    state.busy = false;
    deps.apply(undefined);
    show();
    return Promise.resolve();
  }

  function run() {
    return state.mode === "world" ? Promise.resolve() : select("fast");
  }

  return { select, run, state: () => ({ ...state }) };
}
