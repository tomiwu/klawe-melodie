import { describe, expect, it } from "vitest";
import { fakeTime } from "../../test/support/fake-time";
import { createFireworks, FIREWORKS_MS, isGoodPlay } from "./fireworks";

describe("isGoodPlay", () => {
  it("is good with no wrong presses", () => {
    expect(isGoodPlay(0, 24)).toBe(true);
  });

  it("is good with one quarter of the notes wrong", () => {
    expect(isGoodPlay(6, 24)).toBe(true);
    expect(isGoodPlay(2, 10)).toBe(true);
  });

  it("is not good with more than one quarter wrong", () => {
    expect(isGoodPlay(7, 24)).toBe(false);
    expect(isGoodPlay(3, 10)).toBe(false);
  });
});

function setup(effect: string | null = "rainbow") {
  const time = fakeTime();
  const log: string[] = [];
  let release: (value: string | null) => void = () => undefined;
  let held = false;
  const fireworks = createFireworks({
    schedule: time.schedule,
    tree: {
      readEffect: () => {
        log.push("read");
        if (!held) return Promise.resolve(effect);
        return new Promise((resolve) => {
          release = resolve;
        });
      },
      command: (body) => {
        log.push(body);
        return Promise.resolve(true);
      },
    },
  });
  return {
    fireworks,
    time,
    log,
    hold: () => {
      held = true;
    },
    release: (value: string | null) => {
      release(value);
    },
  };
}

const flush = async (): Promise<void> => {
  for (let step = 0; step < 6; step += 1) await Promise.resolve();
};

describe("fireworks", () => {
  it("reads the effect, shows fireworks and restores after 8 s", async () => {
    const { fireworks, time, log } = setup();
    fireworks.start();
    await flush();
    expect(log).toEqual(["read", "effect fireworks"]);
    time.advance(FIREWORKS_MS - 1);
    expect(log).toEqual(["read", "effect fireworks"]);
    time.advance(1);
    await flush();
    expect(log).toEqual(["read", "effect fireworks", "effect rainbow"]);
  });

  it("restores once only", async () => {
    const { fireworks, time, log } = setup();
    fireworks.start();
    await flush();
    time.advance(FIREWORKS_MS);
    fireworks.leave();
    time.advance(FIREWORKS_MS);
    await flush();
    expect(log.filter((line) => line === "effect rainbow")).toHaveLength(1);
  });

  it("restores at once when the player leaves early", async () => {
    const { fireworks, time, log } = setup();
    fireworks.start();
    await flush();
    time.advance(3000);
    fireworks.leave();
    await flush();
    expect(log).toEqual(["read", "effect fireworks", "effect rainbow"]);
    time.advance(FIREWORKS_MS);
    await flush();
    expect(log).toHaveLength(3);
  });

  it("sends fireworks and does not restore when the effect is unknown", async () => {
    const { fireworks, time, log } = setup(null);
    fireworks.start();
    await flush();
    time.advance(FIREWORKS_MS * 2);
    fireworks.leave();
    await flush();
    expect(log).toEqual(["read", "effect fireworks"]);
  });

  it("does nothing when the player leaves before the effect is read", async () => {
    const { fireworks, log, hold, release } = setup();
    hold();
    fireworks.start();
    fireworks.leave();
    release("rainbow");
    await flush();
    expect(log).toEqual(["read"]);
  });

  it("leave without a start does nothing", async () => {
    const { fireworks, log } = setup();
    fireworks.leave();
    await flush();
    expect(log).toEqual([]);
  });

  it("restores after a leave that came while fireworks were sent", async () => {
    const time = fakeTime();
    const log: string[] = [];
    let finish: (ok: boolean) => void = () => undefined;
    const fireworks = createFireworks({
      schedule: time.schedule,
      tree: {
        readEffect: () => Promise.resolve("rainbow"),
        command: (body) => {
          log.push(body);
          if (body !== "effect fireworks") return Promise.resolve(true);
          return new Promise((resolve) => {
            finish = resolve;
          });
        },
      },
    });
    fireworks.start();
    await flush();
    fireworks.leave();
    finish(true);
    await flush();
    expect(log).toEqual(["effect fireworks", "effect rainbow"]);
  });
});
