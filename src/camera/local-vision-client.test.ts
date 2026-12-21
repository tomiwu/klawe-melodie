import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import {
  DEFAULT_VISION_URL,
  visionClient,
  visionUrl,
  type Fetcher,
} from "./local-vision-client";

const ORIGIN = "http://127.0.0.1:8767";
const health = (mirage = true, wilor = true) => ({
  status: "ok",
  mirage: { available: mirage, backend: "mock", reason: "" },
  wilor: { available: wilor, backend: "mock", reason: "" },
});
const mirageReply = {
  hands: [{ box: [0.1, 0.1, 0.5, 0.5], confidence: 0.9 }],
  handCount: 1,
  keyboardOcclusion: 0.1,
  activeZoneConfidence: 0.9,
};
const wilorReply = {
  hands: [
    {
      handedness: "Left",
      confidence: 0.9,
      joints: Array.from({ length: 21 }, () => [0, 0, 0]),
    },
  ],
};

const reply = (body: unknown, ok = true) =>
  Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);

function setup(routes: Record<string, () => Promise<Response>>) {
  const calls: { path: string; init: RequestInit }[] = [];
  const fetcher: Fetcher = (input, init) => {
    const path = input.slice(ORIGIN.length);
    calls.push({ path, init });
    const route = routes[path];
    return route ? route() : Promise.reject(new Error("refused"));
  };
  let clock = 0;
  const report = vi.fn();
  const client = visionClient({
    origin: ORIGIN,
    fetcher,
    now: () => clock,
    report,
  });
  onTestFinished(() => {
    client.wilor.setEnabled(false);
    client.mirage.setEnabled(false);
  });
  return {
    client,
    calls,
    report,
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

it("reports WiLoR hand and mesh counts only for model requests", async () => {
  const mesh = {
    ...wilorReply.hands[0],
    vertices: Array.from({ length: 778 }, () => [0, 0, 0]),
    faces: Array.from({ length: 1538 }, () => [0, 1, 2]),
  };
  const { client, report, tick } = setup({
    "/health": () => reply(health()),
    "/wilor": () => reply({ hands: [mesh] }),
  });
  client.wilor.setEnabled(true);
  await settled();
  client.wilor.submit("{}");
  tick(125);
  await settled();
  expect(report.mock.calls).toEqual([
    [{ kind: "wilor", status: "ok", ms: 125, handsReturned: 1, hasMesh: true }],
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it.each([
  [null, DEFAULT_VISION_URL],
  ["http://localhost:9000", "http://localhost:9000"],
  ["https://127.0.0.1:9001/x?y=1", "https://127.0.0.1:9001"],
  ["http://evil.example:8767", DEFAULT_VISION_URL],
  ["ftp://127.0.0.1:8767", DEFAULT_VISION_URL],
  ["file:///etc/passwd", DEFAULT_VISION_URL],
  ["http://127.0.0.1.evil.example", DEFAULT_VISION_URL],
  ["not a url", DEFAULT_VISION_URL],
  ["", DEFAULT_VISION_URL],
])("resolves the vision URL for %s", (given, expected) => {
  const query = new URLSearchParams(given === null ? "" : { visionUrl: given });
  expect(visionUrl(query)).toBe(expected);
});

it("starts off and sends no request", async () => {
  const { client, calls } = setup({});
  client.mirage.submit("{}");
  client.wilor.submit("{}");
  await settled();
  expect(calls).toEqual([]);
  expect(client.mirage.status()).toBe("off");
  expect(client.mirage.read(0)).toBeUndefined();
});

it("goes from connecting to active after a healthy probe", async () => {
  const { client, calls } = setup({ "/health": () => reply(health()) });
  const listener = vi.fn();
  client.subscribe(listener);
  client.mirage.setEnabled(true);
  expect(client.mirage.status()).toBe("connecting");
  await settled();
  expect(client.mirage.status()).toBe("active");
  expect(calls.map((c) => c.path)).toEqual(["/health"]);
  expect(calls[0]?.init).toMatchObject({
    method: "GET",
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  expect(listener).toHaveBeenCalledTimes(2);
  client.mirage.setEnabled(true);
  expect(calls).toHaveLength(1);
});

it("goes offline when the server is missing or the model is unavailable", async () => {
  const missing = setup({});
  missing.client.mirage.setEnabled(true);
  await settled();
  expect(missing.client.mirage.status()).toBe("offline");
  const partial = setup({ "/health": () => reply(health(true, false)) });
  partial.client.wilor.setEnabled(true);
  await settled();
  expect(partial.client.wilor.status()).toBe("offline");
});

it.each([
  ["a failed status", () => reply(health(), false)],
  ["a bad status field", () => reply({ ...health(), status: "no" })],
  ["a non-object", () => reply("ok")],
  ["a missing model entry", () => reply({ status: "ok" })],
])("goes offline for %s", async (_, route) => {
  const { client } = setup({ "/health": route });
  client.mirage.setEnabled(true);
  await settled();
  expect(client.mirage.status()).toBe("offline");
});

it("sends no request to a model that is off", async () => {
  const { client, calls } = setup({ "/health": () => reply(health()) });
  client.mirage.setEnabled(true);
  await settled();
  client.mirage.setEnabled(false);
  client.mirage.submit("{}");
  client.wilor.submit("{}");
  await settled();
  expect(client.mirage.status()).toBe("off");
  expect(calls.map((c) => c.path)).toEqual(["/health"]);
});

it("posts a frame and caches a fresh result", async () => {
  const { client, calls, tick } = setup({
    "/health": () => reply(health()),
    "/mirage": () => reply(mirageReply),
  });
  client.mirage.setEnabled(true);
  await settled();
  client.mirage.submit('{"a":1}');
  await settled();
  const post = calls.find((c) => c.path === "/mirage");
  expect(post?.init).toMatchObject({ method: "POST", body: '{"a":1}' });
  expect(client.mirage.read(0)?.handCount).toBe(1);
  expect(client.mirage.read(1500)?.handCount).toBe(1);
  expect(client.mirage.read(1501)).toBeUndefined();
  client.mirage.clear();
  expect(client.mirage.read(0)).toBeUndefined();
  tick(1);
});

it("uses separate health, cold and warm deadlines", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const { client, tick } = setup({
    "/health": () => reply(health()),
    "/wilor": () => reply(wilorReply),
  });
  client.wilor.setEnabled(true);
  await settled();
  client.wilor.submit("{}");
  await settled();
  tick(120);
  client.wilor.submit("{}");
  await settled();
  expect(timeout.mock.calls).toEqual([[2000], [20_000], [10_000]]);
});

it("uses the warm deadline immediately for a preloaded model", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const { client } = setup({
    "/health": () =>
      reply({ ...health(), wilor: { available: true, ready: true } }),
    "/wilor": () => reply(wilorReply),
  });
  client.wilor.setEnabled(true);
  await settled();
  client.wilor.submit("{}");
  await settled();
  expect(timeout).toHaveBeenLastCalledWith(10_000);
});

it("rejects a late inference after its deadline and probes again from failure time", async () => {
  vi.useFakeTimers();
  const { client, calls } = setup({
    "/health": () => reply(health()),
    "/wilor": () => reply(wilorReply),
  });
  client.wilor.setEnabled(true);
  await vi.advanceTimersByTimeAsync(0);
  const deadline = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(deadline.signal);
  const receive = vi.fn();
  client.wilor.submit("{}", 0, receive);
  deadline.abort();
  await vi.advanceTimersByTimeAsync(2999);
  expect(receive).not.toHaveBeenCalled();
  expect(client.wilor.status()).toBe("offline");
  expect(calls).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(client.wilor.status()).toBe("active");
  expect(calls.map((call) => call.path)).toEqual([
    "/health",
    "/wilor",
    "/health",
  ]);
});

it("measures freshness from capture, including time waiting before submission", async () => {
  const { client, tick } = setup({
    "/health": () => reply(health()),
    "/wilor": () => reply(wilorReply),
  });
  client.wilor.setEnabled(true);
  await settled();
  tick(500);
  expect(client.wilor.submit("{}", 501)).toBe(false);
  expect(client.wilor.submit("{}", 100)).toBe(true);
  tick(900);
  await settled();
  expect(client.wilor.read(99)).toBeUndefined();
  expect(client.wilor.read(1400, 99)).toBeUndefined();
  expect(client.wilor.read(1600)?.hands).toHaveLength(1);
  expect(client.wilor.read(1601)).toBeUndefined();
});

it("drops expired and future replies without marking a working model offline", async () => {
  const { client, tick } = setup({
    "/health": () => reply(health()),
    "/mirage": () => reply(mirageReply),
  });
  client.mirage.setEnabled(true);
  await settled();
  client.mirage.submit("{}", 0);
  tick(1501);
  await settled();
  expect(client.mirage.read(0)).toBeUndefined();
  expect(client.mirage.submit("{}", 0)).toBe(false);
  client.mirage.submit("{}", 1501);
  tick(-1);
  await settled();
  expect(client.mirage.read(1501)).toBeUndefined();
  expect(client.mirage.status()).toBe("active");
});

it("invalidates a cleared request without disturbing the next stream", async () => {
  const first = Promise.withResolvers<Response>();
  const second = Promise.withResolvers<Response>();
  const route = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const { client, calls, tick } = setup({
    "/health": () => reply(health()),
    "/mirage": route,
  });
  client.mirage.setEnabled(true);
  await settled();
  client.mirage.submit("{}");
  client.mirage.clear();
  expect(calls[1]?.init.signal?.aborted).toBe(true);
  expect(client.mirage.submit("{}")).toBe(true);
  first.resolve(await reply(mirageReply));
  await settled();
  tick(200);
  expect(client.mirage.read(200)).toBeUndefined();
  expect(client.mirage.submit("{}")).toBe(false);
  second.resolve(await reply(mirageReply));
  await settled();
  expect(client.mirage.read(200)?.handCount).toBe(1);
});

it("keeps one request in flight and skips frames in between", async () => {
  let release: (response: Response) => void = () => undefined;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const { client, calls, tick } = setup({
    "/health": () => reply(health()),
    "/mirage": () => pending,
  });
  client.mirage.setEnabled(true);
  await settled();
  client.mirage.submit("{}");
  tick(500);
  client.mirage.submit("{}");
  client.mirage.submit("{}");
  expect(calls.filter((c) => c.path === "/mirage")).toHaveLength(1);
  release(await reply(mirageReply));
  await settled();
  tick(500);
  client.mirage.submit("{}");
  expect(calls.filter((c) => c.path === "/mirage")).toHaveLength(2);
});

it("spaces posts by a minimum gap", async () => {
  const { client, calls, tick } = setup({
    "/health": () => reply(health()),
    "/wilor": () => reply(wilorReply),
  });
  client.wilor.setEnabled(true);
  await settled();
  client.wilor.submit("{}");
  await settled();
  tick(50);
  client.wilor.submit("{}");
  expect(calls.filter((c) => c.path === "/wilor")).toHaveLength(1);
  tick(100);
  client.wilor.submit("{}");
  expect(calls.filter((c) => c.path === "/wilor")).toHaveLength(2);
  await settled();
  expect(client.wilor.read(150)?.hands).toHaveLength(1);
});

it("goes offline and clears the result when a post fails or reports unavailable", async () => {
  const failing = setup({
    "/health": () => reply(health()),
    "/mirage": () => reply({ available: false, reason: "none" }),
  });
  failing.client.mirage.setEnabled(true);
  await settled();
  failing.client.mirage.submit("{}");
  await settled();
  expect(failing.client.mirage.status()).toBe("offline");
  expect(failing.client.mirage.read(0)).toBeUndefined();
  const broken = setup({
    "/health": () => reply(health()),
    "/mirage": () => Promise.reject(new Error("down")),
  });
  broken.client.mirage.setEnabled(true);
  await settled();
  broken.client.mirage.submit("{}");
  await settled();
  expect(broken.client.mirage.status()).toBe("offline");
});

it("treats a malformed HTTP 200 reply as a failure", async () => {
  const { client } = setup({
    "/health": () => reply(health()),
    "/wilor": () => reply({ nonsense: true }),
  });
  client.wilor.setEnabled(true);
  await settled();
  client.wilor.submit("{}");
  await settled();
  expect(client.wilor.status()).toBe("offline");
  expect(client.wilor.read(0)).toBeUndefined();
});

it("retries without camera frames and stops retrying when disabled", async () => {
  vi.useFakeTimers();
  let up = false;
  const { client, calls } = setup({ "/health": () => reply(health(up, up)) });
  client.wilor.setEnabled(true);
  client.mirage.setEnabled(true);
  await vi.advanceTimersByTimeAsync(2999);
  expect(client.wilor.status()).toBe("offline");
  expect(calls).toHaveLength(2);
  client.mirage.setEnabled(false);
  up = true;
  await vi.advanceTimersByTimeAsync(3001);
  expect(calls).toHaveLength(3);
  expect(client.wilor.status()).toBe("active");
  expect(client.mirage.status()).toBe("off");
});

it("retries the health probe after the delay and recovers", async () => {
  let up = false;
  const { client, calls, tick } = setup({
    "/health": () => (up ? reply(health()) : Promise.reject(new Error("x"))),
  });
  client.mirage.setEnabled(true);
  await settled();
  expect(client.mirage.status()).toBe("offline");
  client.mirage.submit("{}");
  expect(calls).toHaveLength(1);
  up = true;
  tick(3000);
  client.mirage.submit("{}");
  client.mirage.submit("{}");
  await settled();
  expect(calls).toHaveLength(2);
  expect(client.mirage.status()).toBe("active");
});

it("ignores a late reply after the model was switched off", async () => {
  let release: (response: Response) => void = () => undefined;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const { client } = setup({ "/health": () => pending });
  client.mirage.setEnabled(true);
  client.mirage.setEnabled(false);
  release(await reply(health()));
  await settled();
  expect(client.mirage.status()).toBe("off");
});

it("stops notifying an unsubscribed listener", async () => {
  const { client } = setup({ "/health": () => reply(health()) });
  const listener = vi.fn();
  const stop = client.subscribe(listener);
  stop();
  client.wilor.setEnabled(true);
  await settled();
  expect(listener).not.toHaveBeenCalled();
});

it("uses the global fetch and clock by default", async () => {
  const spy = vi.fn(() => reply(health()));
  vi.stubGlobal("fetch", spy);
  const client = visionClient({ origin: ORIGIN });
  client.mirage.setEnabled(true);
  await settled();
  expect(spy).toHaveBeenCalledWith(`${ORIGIN}/health`, expect.anything());
  expect(client.mirage.status()).toBe("active");
  vi.unstubAllGlobals();
});
