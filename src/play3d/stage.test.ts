import { describe, expect, it } from "vitest";
import { createStage, type StageState, type StageView } from "./stage";

function setup(result: "view" | "none" | "throw" = "view") {
  const log: string[] = [];
  const renders: [boolean, StageState | null][] = [];
  let lost: () => void = () => undefined;
  let loads = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const view: StageView = {
    mark: (pitch, mark, on) =>
      log.push(`mark ${String(pitch)} ${mark} ${String(on)}`),
    start: () => log.push("start"),
    stop: () => log.push("stop"),
  };
  const stage = createStage({
    load: async (onLost) => {
      loads += 1;
      lost = onLost;
      await gate;
      if (result === "throw") throw new Error("no webgl");
      return result === "view" ? view : null;
    },
    render: (visible, state) => renders.push([visible, state]),
  });
  return {
    stage,
    log,
    renders,
    release: async () => {
      release();
      await gate;
      await Promise.resolve();
      await Promise.resolve();
    },
    lose: () => {
      lost();
    },
    loads: () => loads,
  };
}

describe("3D stage", () => {
  it("does not load while the option is off", () => {
    const { stage, loads, renders } = setup();
    stage.show(false);
    expect(loads()).toBe(0);
    expect(renders.at(-1)).toEqual([false, null]);
  });

  it("loads once and shows the view when it is ready", async () => {
    const { stage, log, renders, release, loads } = setup();
    stage.show(true);
    stage.show(true);
    expect(renders.at(-1)).toEqual([false, null]);
    await release();
    expect(loads()).toBe(1);
    expect(renders.at(-1)).toEqual([true, "ready"]);
    expect(log).toEqual(["start"]);
  });

  it("stops the view when it is not wanted and starts it again", async () => {
    const { stage, log, release } = setup();
    stage.show(true);
    await release();
    stage.show(false);
    stage.show(true);
    expect(log).toEqual(["start", "stop", "start"]);
  });

  it("stays hidden when the option goes off before the load ends", async () => {
    const { stage, log, renders, release } = setup();
    stage.show(true);
    stage.show(false);
    await release();
    expect(renders.at(-1)).toEqual([false, "ready"]);
    expect(log).toEqual([]);
  });

  it("marks the keys of the view", async () => {
    const { stage, log, release } = setup();
    stage.mark(60, "pressed", true);
    stage.show(true);
    await release();
    stage.mark(60, "pressed", true);
    expect(log).toEqual(["start", "mark 60 pressed true"]);
  });

  it.each(["none", "throw"] as const)(
    "is unavailable when the load gives %s",
    async (result) => {
      const { stage, renders, release, log } = setup(result);
      stage.show(true);
      await release();
      expect(renders.at(-1)).toEqual([false, "unavailable"]);
      stage.show(true);
      expect(log).toEqual([]);
    },
  );

  it("switches to unavailable when the context is lost", async () => {
    const { stage, renders, release, log, lose, loads } = setup();
    stage.show(true);
    await release();
    lose();
    expect(renders.at(-1)).toEqual([false, "unavailable"]);
    expect(log).toEqual(["start", "stop"]);
    stage.show(true);
    stage.mark(60, "pressed", true);
    expect(loads()).toBe(1);
    expect(log).toEqual(["start", "stop"]);
  });
});
