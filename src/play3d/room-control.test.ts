import { expect, it, vi } from "vitest";
import { createRoomControl, roomMode, type RoomState } from "./room-control";
import { buildFastRoom } from "./room-layer";

function setup(build = () => Promise.resolve(buildFastRoom())) {
  const apply = vi.fn();
  const states: RoomState[] = [];
  const control = createRoomControl({
    build,
    apply,
    render: (state) => states.push(state),
  });
  return { apply, states, control };
}

it("reads the room mode from the query and defaults to off", () => {
  expect(roomMode(new URLSearchParams("room=fast"))).toBe("fast");
  expect(roomMode(new URLSearchParams("room=world"))).toBe("world");
  expect(roomMode(new URLSearchParams("room=nope"))).toBe("off");
  expect(roomMode(new URLSearchParams(""))).toBe("off");
});

it("is busy while building and applies the result once", async () => {
  const { apply, states, control } = setup();
  const pending = control.select("fast");
  expect(control.state()).toEqual({ mode: "fast", busy: true });
  await pending;
  expect(control.state()).toEqual({ mode: "fast", busy: false });
  expect(apply).toHaveBeenCalledOnce();
  expect(states.map((s) => s.busy)).toEqual([true, false]);
});

it("clears the room when switching off or to the world mode", async () => {
  const { apply, control } = setup();
  await control.select("fast");
  await control.select("world");
  expect(apply).toHaveBeenLastCalledWith(undefined);
  await control.run();
  expect(control.state().mode).toBe("world");
  expect(apply).toHaveBeenCalledTimes(2);
  await control.select("off");
  expect(control.state().mode).toBe("off");
});

it("builds again on demand and from the off mode", async () => {
  const { apply, control } = setup();
  await control.run();
  await control.run();
  expect(control.state().mode).toBe("fast");
  expect(apply).toHaveBeenCalledTimes(2);
});

it("ignores a build that finishes after the mode changed", async () => {
  let finish: (() => void) | undefined;
  const slow = () =>
    new Promise<ReturnType<typeof buildFastRoom>>((resolve) => {
      finish = () => {
        resolve(buildFastRoom());
      };
    });
  const { apply, control } = setup(slow);
  const pending = control.select("fast");
  await control.select("off");
  finish?.();
  await pending;
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply).toHaveBeenCalledWith(undefined);
  expect(control.state().busy).toBe(false);
});

it("applies nothing when the build fails", async () => {
  const { apply, control } = setup(() => Promise.reject(new Error("failed")));
  await control.select("fast");
  expect(apply).toHaveBeenCalledWith(undefined);
  expect(control.state().busy).toBe(false);
});
