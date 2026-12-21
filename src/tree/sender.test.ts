import { describe, expect, it } from "vitest";
import { fakeTime } from "../../test/support/fake-time";
import { createSender, MAX_QUEUE } from "./sender";

interface Call {
  name: string;
  finish: (value: string) => void;
  fail: () => void;
}

function setup() {
  const time = fakeTime();
  const calls: Call[] = [];
  const started: string[] = [];
  const sender = createSender({ clock: time, schedule: time.schedule });
  const job = (name: string) => () =>
    new Promise<string>((resolve, reject) => {
      started.push(name);
      calls.push({
        name,
        finish: (value) => {
          resolve(value);
        },
        fail: () => {
          reject(new Error(name));
        },
      });
    });
  const settle = async (name: string) => {
    calls.find((call) => call.name === name)?.finish(name);
    await Promise.resolve();
    await Promise.resolve();
  };
  return { time, sender, job, started, settle, calls };
}

describe("sender", () => {
  it("starts the first job at once", () => {
    const { sender, job, started } = setup();
    void sender.submit(job("a"));
    expect(started).toEqual(["a"]);
  });

  it("keeps one request in flight", async () => {
    const { sender, job, started, settle, time } = setup();
    void sender.submit(job("a"));
    void sender.submit(job("b"));
    time.advance(500);
    expect(started).toEqual(["a"]);
    await settle("a");
    expect(started).toEqual(["a", "b"]);
  });

  it("waits 50 ms between two starts", async () => {
    const { sender, job, started, settle, time } = setup();
    void sender.submit(job("a"));
    time.advance(10);
    await settle("a");
    void sender.submit(job("b"));
    expect(started).toEqual(["a"]);
    time.advance(39);
    expect(started).toEqual(["a"]);
    time.advance(1);
    expect(started).toEqual(["a", "b"]);
  });

  it("starts at most 20 jobs in each second", async () => {
    const { sender, time } = setup();
    const starts: number[] = [];
    for (let index = 0; index < 600; index += 1) {
      void sender.submit(async () => {
        starts.push(time.now());
        return Promise.resolve("done");
      });
      time.advance(5);
      await Promise.resolve();
      await Promise.resolve();
    }
    time.advance(10000);
    expect(starts.length).toBeGreaterThan(20);
    for (const start of starts) {
      const inWindow = starts.filter((s) => s >= start && s < start + 1000);
      expect(inWindow.length).toBeLessThanOrEqual(20);
    }
  });

  it("keeps at most MAX_QUEUE commands and drops the oldest", async () => {
    const { sender, job, started, settle } = setup();
    const results: (string | null)[] = [];
    void sender.submit(job("first")).then((value) => results.push(value));
    const waiting = Array.from(
      { length: MAX_QUEUE + 2 },
      (_, i) => `w${String(i)}`,
    );
    for (const name of waiting) {
      void sender.submit(job(name)).then((value) => results.push(value));
    }
    await Promise.resolve();
    expect(started).toEqual(["first"]);
    await settle("first");
    expect(results).toEqual([null, null, "first"]);
  });

  it("settles a dropped command with null", async () => {
    const { sender, job } = setup();
    const first = sender.submit(job("a"));
    const second = sender.submit(job("b"));
    for (let i = 0; i < MAX_QUEUE; i += 1)
      void sender.submit(job(`c${String(i)}`));
    const last = sender.submit(job("last"));
    expect(await second).toBeNull();
    expect(first).toBeInstanceOf(Promise);
    expect(last).toBeInstanceOf(Promise);
  });

  it("drops a plain command before an essential one", async () => {
    const { sender, job, settle, started, time } = setup();
    void sender.submit(job("a"));
    void sender.submit(job("keep"), true);
    for (let i = 0; i < MAX_QUEUE; i += 1)
      void sender.submit(job(`b${String(i)}`));
    await settle("a");
    time.advance(50);
    expect(started.slice(0, 2)).toEqual(["a", "keep"]);
    expect(started).not.toContain("b0");
  });

  it("drops the oldest when only essential commands wait", async () => {
    const { sender, job } = setup();
    void sender.submit(job("a"));
    const old = sender.submit(job("x0"), true);
    for (let i = 1; i <= MAX_QUEUE; i += 1) {
      void sender.submit(job(`x${String(i)}`), true);
    }
    expect(await old).toBeNull();
  });

  it("goes on after a job fails", async () => {
    const { sender, job, started, calls, time } = setup();
    const first = sender.submit(job("a"));
    void sender.submit(job("b"));
    calls[0]?.fail();
    expect(await first).toBeNull();
    await Promise.resolve();
    time.advance(50);
    expect(started).toEqual(["a", "b"]);
  });

  it("goes on after a job throws at once", async () => {
    const { sender, started, time, job } = setup();
    const first = sender.submit(() => {
      throw new Error("sync");
    });
    void sender.submit(job("b"));
    expect(await first).toBeNull();
    await Promise.resolve();
    time.advance(50);
    expect(started).toEqual(["b"]);
  });

  it("returns the value of the job", async () => {
    const { sender, job, settle } = setup();
    const result = sender.submit(job("a"));
    await settle("a");
    expect(await result).toBe("a");
  });
});
