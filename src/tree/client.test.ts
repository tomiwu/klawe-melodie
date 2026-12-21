import { describe, expect, it } from "vitest";
import { fakeTime } from "../../test/support/fake-time";
import {
  createTree,
  REQUEST_TIMEOUT_MS,
  type FetchLike,
  type RequestInit,
} from "./client";

interface Seen {
  url: string;
  init: RequestInit | undefined;
}

type Answer =
  "ok" | "error" | "throw" | "hang" | { effect: unknown } | "badJson";

function setup(answer: Answer = "ok", address = "192.168.20.12") {
  const time = fakeTime();
  const seen: Seen[] = [];
  let failures = 0;
  let mode: Answer = answer;
  const fetch: FetchLike = (url, init) => {
    seen.push({ url, init });
    if (mode === "throw") return Promise.reject(new TypeError("blocked"));
    if (mode === "hang") {
      return new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    }
    if (mode === "error") {
      return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
    }
    if (mode === "badJson") {
      return Promise.resolve({
        ok: true,
        json: () => Promise.reject(new SyntaxError("bad")),
      });
    }
    const state = typeof mode === "object" ? mode : { effect: "rainbow" };
    return Promise.resolve({ ok: true, json: () => Promise.resolve(state) });
  };
  const tree = createTree({
    fetch,
    schedule: time.schedule,
    clock: time,
    address: () => address,
    onFailure: () => {
      failures += 1;
    },
  });
  return {
    tree,
    seen,
    time,
    failures: () => failures,
    setMode: (next: Answer) => {
      mode = next;
    },
  };
}

const range = { low: 60, high: 72 };

describe("tree note", () => {
  it("posts the note command as text/plain", () => {
    const { tree, seen } = setup();
    tree.note(60, 90, range);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe("http://192.168.20.12/api/cmd");
    expect(seen[0]?.init?.method).toBe("POST");
    expect(seen[0]?.init?.headers).toEqual({ "Content-Type": "text/plain" });
    expect(seen[0]?.init?.body).toBe("note 0 e53935 600 0.71");
  });

  it("uses the port of the address", () => {
    const { tree, seen } = setup("ok", "tree.lan:8080");
    tree.note(72, 127, range);
    expect(seen[0]?.url).toBe("http://tree.lan:8080/api/cmd");
  });

  it("sends nothing when the address is not valid", () => {
    const { tree, seen } = setup("ok", "https://tree");
    tree.note(60, 90, range);
    expect(seen).toHaveLength(0);
  });

  it("reports an error answer", async () => {
    const { tree, failures } = setup("error");
    tree.note(60, 90, range);
    await Promise.resolve();
    await Promise.resolve();
    expect(failures()).toBe(1);
  });

  it("reports a network failure and does not throw", async () => {
    const { tree, failures } = setup("throw");
    tree.note(60, 90, range);
    await Promise.resolve();
    await Promise.resolve();
    expect(failures()).toBe(1);
  });

  it("gives up on an answer that never comes", async () => {
    const { tree, failures, time, seen } = setup("hang");
    tree.note(60, 90, range);
    tree.note(62, 90, range);
    expect(seen).toHaveLength(1);
    time.advance(REQUEST_TIMEOUT_MS);
    for (let step = 0; step < 8; step += 1) await Promise.resolve();
    expect(failures()).toBe(1);
    time.advance(100);
    expect(seen).toHaveLength(2);
  });
});

describe("tree check", () => {
  it("gets the state and answers ok", async () => {
    const { tree, seen } = setup();
    expect(await tree.check()).toBe("ok");
    expect(seen[0]?.url).toBe("http://192.168.20.12/api/state");
    expect(seen[0]?.init?.method).toBeUndefined();
  });

  it("answers http for an error status", async () => {
    expect(await setup("error").tree.check()).toBe("http");
  });

  it("answers network when the request fails", async () => {
    expect(await setup("throw").tree.check()).toBe("network");
  });

  it("answers network when the address is not valid", async () => {
    expect(await setup("ok", "").tree.check()).toBe("network");
  });

  it("does not report a failure to the game", async () => {
    const { tree, failures } = setup("throw");
    await tree.check();
    expect(failures()).toBe(0);
  });
});

describe("tree readEffect", () => {
  it("reads the name of the effect", async () => {
    expect(await setup().tree.readEffect()).toBe("rainbow");
  });

  it.each([{ effect: 3 }, { effect: "a b" }, { effect: "" }, { other: 1 }])(
    "gives null for the state %j",
    async (state) => {
      const { tree, failures } = setup(state as { effect: unknown });
      expect(await tree.readEffect()).toBeNull();
      expect(failures()).toBe(0);
    },
  );

  it("gives null for a state that is not JSON", async () => {
    expect(await setup("badJson").tree.readEffect()).toBeNull();
  });

  it("gives null and reports a failure when the tree does not answer", async () => {
    const { tree, failures } = setup("throw");
    expect(await tree.readEffect()).toBeNull();
    expect(failures()).toBe(1);
  });
});

describe("tree command", () => {
  it("posts the body and answers true", async () => {
    const { tree, seen } = setup();
    expect(await tree.command("effect fireworks")).toBe(true);
    expect(seen[0]?.init?.body).toBe("effect fireworks");
  });

  it("answers false when the tree does not answer", async () => {
    const { tree, failures } = setup("error");
    expect(await tree.command("effect fireworks")).toBe(false);
    expect(failures()).toBe(1);
  });
});
