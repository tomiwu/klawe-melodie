import { expect, it, vi } from "vitest";
import {
  createRoomControl,
  roomMode,
  type RoomState,
  type WorldOutcome,
} from "./room-control";
import { buildFastRoom } from "./room-layer";

const ready = (): WorldOutcome => ({ build: buildFastRoom(), status: "ready" });

interface Overrides {
  buildFast?: () => Promise<ReturnType<typeof buildFastRoom> | undefined>;
  buildWorld?: () => Promise<WorldOutcome>;
  buildMultiview?: () => Promise<WorldOutcome>;
  captureShot?: () => boolean;
}

function setup(overrides: Overrides = {}) {
  const apply = vi.fn();
  const clearShots = vi.fn();
  const states: RoomState[] = [];
  const control = createRoomControl({
    buildFast: () => Promise.resolve(buildFastRoom()),
    buildWorld: () => Promise.resolve(ready()),
    captureShot: () => true,
    clearShots,
    ...overrides,
    apply,
    render: (state) => states.push(state),
  });
  return { apply, clearShots, states, control };
}

it("reads the room mode from the query and defaults to off", () => {
  expect(roomMode(new URLSearchParams("room=fast"))).toBe("fast");
  expect(roomMode(new URLSearchParams("room=world"))).toBe("world");
  expect(roomMode(new URLSearchParams("room=nope"))).toBe("off");
  expect(roomMode(new URLSearchParams(""))).toBe("off");
});

it("starts idle and switched off", () => {
  expect(setup().control.state()).toEqual({
    mode: "off",
    busy: false,
    status: "idle",
    shots: 0,
  });
});

it("is busy while building and applies the fast result once", async () => {
  const { apply, states, control } = setup();
  const pending = control.select("fast");
  expect(control.state()).toMatchObject({ mode: "fast", busy: true });
  await pending;
  expect(control.state()).toMatchObject({
    mode: "fast",
    busy: false,
    status: "ready",
  });
  expect(apply).toHaveBeenCalledOnce();
  expect(states.map((s) => s.busy)).toEqual([true, false]);
});

it("reports an error when the fast build yields nothing", async () => {
  const { apply, control } = setup({
    buildFast: () => Promise.resolve(undefined),
  });
  await control.select("fast");
  expect(apply).toHaveBeenCalledWith(undefined);
  expect(control.state().status).toBe("error");
});

it("applies nothing when the fast build fails", async () => {
  const { apply, control } = setup({
    buildFast: () => Promise.reject(new Error("failed")),
  });
  await control.select("fast");
  expect(apply).toHaveBeenCalledWith(undefined);
  expect(control.state()).toMatchObject({ busy: false, status: "error" });
});

it("clears the fast room and loads the world room on selection", async () => {
  const { apply, control } = setup();
  await control.select("fast");
  const pending = control.select("world");
  expect(apply).toHaveBeenLastCalledWith(undefined);
  expect(control.state()).toMatchObject({ mode: "world", busy: true });
  await pending;
  expect(control.state()).toMatchObject({ status: "ready", busy: false });
  expect(apply.mock.lastCall?.[0]).toBeDefined();
});

it.each(["offline", "missing-engine", "error"] as const)(
  "shows the %s world status without a room",
  async (status) => {
    const { apply, control } = setup({
      buildWorld: () => Promise.resolve({ status }),
    });
    await control.select("world");
    expect(control.state().status).toBe(status);
    expect(apply).toHaveBeenLastCalledWith(undefined);
  },
);

it("reports an error when the world build rejects", async () => {
  const { control } = setup({
    buildWorld: () => Promise.reject(new Error("failed")),
  });
  await control.select("world");
  expect(control.state()).toMatchObject({ status: "error", busy: false });
});

it("runs the world build again in the world mode and the fast build otherwise", async () => {
  const buildWorld = vi.fn(() => Promise.resolve(ready()));
  const buildFast = vi.fn(() => Promise.resolve(buildFastRoom()));
  const { control } = setup({ buildWorld, buildFast });
  await control.run();
  expect(control.state().mode).toBe("fast");
  expect(buildFast).toHaveBeenCalledOnce();
  await control.select("world");
  await control.run();
  expect(buildWorld).toHaveBeenCalledTimes(2);
  expect(buildFast).toHaveBeenCalledOnce();
});

it("removes the room in the off mode", async () => {
  const { apply, control } = setup();
  await control.select("fast");
  await control.select("off");
  expect(control.state()).toMatchObject({ mode: "off", status: "idle" });
  expect(apply).toHaveBeenLastCalledWith(undefined);
});

it("ignores a build that finishes after the mode changed", async () => {
  let finish: (() => void) | undefined;
  const slow = () =>
    new Promise<ReturnType<typeof buildFastRoom>>((resolve) => {
      finish = () => {
        resolve(buildFastRoom());
      };
    });
  const { apply, control } = setup({ buildFast: slow });
  const pending = control.select("fast");
  await control.select("off");
  finish?.();
  await pending;
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply).toHaveBeenCalledWith(undefined);
  expect(control.state().busy).toBe(false);
});

it("counts shots up to three in the world mode only", async () => {
  const captureShot = vi.fn(() => true);
  const { control } = setup({ captureShot });
  control.addShot();
  expect(control.state().shots).toBe(0);
  expect(captureShot).not.toHaveBeenCalled();
  await control.select("world");
  for (let i = 0; i < 5; i++) control.addShot();
  expect(control.state().shots).toBe(3);
  expect(captureShot).toHaveBeenCalledTimes(3);
});

it("does not count a shot that was not captured", async () => {
  const { control } = setup({ captureShot: () => false });
  await control.select("world");
  control.addShot();
  expect(control.state().shots).toBe(0);
});

it("does not count a shot without a capture function", async () => {
  const control = createRoomControl({
    buildFast: () => Promise.resolve(undefined),
    buildWorld: () => Promise.resolve({ status: "offline" }),
    apply: vi.fn(),
    render: vi.fn(),
  });
  await control.select("world");
  control.addShot();
  await control.runMultiview();
  expect(control.state().shots).toBe(0);
});

it("does not count a shot while busy", () => {
  const { control } = setup({ buildWorld: () => new Promise(() => undefined) });
  void control.select("world");
  control.addShot();
  expect(control.state().shots).toBe(0);
});

it("clears the shots when the mode changes", async () => {
  const { clearShots, control } = setup();
  await control.select("world");
  control.addShot();
  await control.select("world");
  expect(control.state().shots).toBe(1);
  await control.select("fast");
  expect(control.state().shots).toBe(0);
  expect(clearShots).toHaveBeenCalled();
});

it("fuses the room from at least two shots", async () => {
  const buildMultiview = vi.fn(() => Promise.resolve(ready()));
  const { apply, control } = setup({ buildMultiview });
  await control.select("world");
  control.addShot();
  await control.runMultiview();
  expect(buildMultiview).not.toHaveBeenCalled();
  control.addShot();
  await control.runMultiview();
  expect(buildMultiview).toHaveBeenCalledOnce();
  expect(control.state()).toMatchObject({ status: "ready", shots: 2 });
  expect(apply.mock.lastCall?.[0]).toBeDefined();
});

it("reports a failed fusion and skips it outside the world mode", async () => {
  const buildMultiview = vi.fn(() =>
    Promise.resolve<WorldOutcome>({ status: "offline" }),
  );
  const { control } = setup({ buildMultiview });
  await control.runMultiview();
  await control.select("world");
  control.addShot();
  control.addShot();
  await control.runMultiview();
  expect(control.state().status).toBe("offline");
  expect(buildMultiview).toHaveBeenCalledOnce();
});

it("does not fuse while busy", async () => {
  const buildMultiview = vi.fn(() => Promise.resolve(ready()));
  const { control } = setup({ buildMultiview });
  await control.select("world");
  control.addShot();
  control.addShot();
  const first = control.runMultiview();
  await control.runMultiview();
  await first;
  expect(buildMultiview).toHaveBeenCalledOnce();
});
