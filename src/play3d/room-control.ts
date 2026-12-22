import type { RoomBuild } from "./room-layer";

export type RoomMode = "off" | "fast" | "world";
export const roomModes: readonly RoomMode[] = ["off", "fast", "world"];
export type RoomStatus =
  "idle" | "ready" | "offline" | "missing-engine" | "error";
export type WorldOutcome =
  | { build: RoomBuild; status: "ready" }
  | { build?: undefined; status: "offline" | "missing-engine" | "error" };

export const MAX_SHOTS = 3;
export const MIN_SHOTS = 2;

export interface RoomState {
  mode: RoomMode;
  busy: boolean;
  status: RoomStatus;
  shots: number;
}

interface RoomDeps {
  buildFast: () => Promise<RoomBuild | undefined>;
  buildWorld: () => Promise<WorldOutcome>;
  buildMultiview?: () => Promise<WorldOutcome>;
  captureShot?: () => boolean;
  clearShots?: () => void;
  apply: (build: RoomBuild | undefined) => void;
  render: (state: RoomState) => void;
}

export function roomMode(query: URLSearchParams): RoomMode {
  return roomModes.find((mode) => mode === query.get("room")) ?? "off";
}

export function createRoomControl(deps: RoomDeps) {
  const state: RoomState = {
    mode: "off",
    busy: false,
    status: "idle",
    shots: 0,
  };
  let ticket = 0;
  const show = () => {
    deps.render({ ...state });
  };

  async function work<T>(
    job: () => Promise<T>,
    finish: (result: T | undefined) => void,
  ) {
    const mine = ++ticket;
    state.busy = true;
    show();
    const result = await job().catch(() => undefined);
    if (mine !== ticket) return;
    state.busy = false;
    finish(result);
    show();
  }

  function finishFast(build: RoomBuild | undefined) {
    deps.apply(build);
    state.status = build ? "ready" : "error";
  }

  function finishWorld(outcome: WorldOutcome | undefined) {
    const result: WorldOutcome = outcome ?? { status: "error" };
    deps.apply(result.build);
    state.status = result.status;
  }

  function enter(mode: RoomMode) {
    if (mode !== state.mode) {
      state.shots = 0;
      deps.clearShots?.();
    }
    state.mode = mode;
    state.status = "idle";
    state.busy = false;
    ticket += 1;
  }

  function runWorld() {
    return work(deps.buildWorld, finishWorld);
  }

  function select(mode: RoomMode) {
    enter(mode);
    if (mode === "fast")
      return work<RoomBuild | undefined>(deps.buildFast, finishFast);
    deps.apply(undefined);
    if (mode === "world") return runWorld();
    show();
    return Promise.resolve();
  }

  function run() {
    return state.mode === "world" ? runWorld() : select("fast");
  }

  function canShoot() {
    return state.mode === "world" && !state.busy && state.shots < MAX_SHOTS;
  }

  function addShot() {
    if (canShoot() && deps.captureShot?.()) state.shots += 1;
    show();
  }

  function runMultiview() {
    const job = deps.buildMultiview;
    const ready =
      state.mode === "world" && !state.busy && state.shots >= MIN_SHOTS;
    return job && ready ? work(job, finishWorld) : Promise.resolve();
  }

  return { select, run, addShot, runMultiview, state: () => ({ ...state }) };
}
