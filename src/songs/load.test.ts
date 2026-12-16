import { describe, expect, it } from "vitest";
import { loadSongs, type FetchText } from "./load";

const BASE = "/klawe-melodie/";

const song = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Title ${id}`,
  bpm: 80,
  beatsPerBar: 3,
  steps: [
    [67, 1.5],
    [69, 0.5],
  ],
  ...extra,
});

// A fake server: URL to body. A missing URL fails like a network error.
function fakeFetch(files: Record<string, string>): {
  fetchText: FetchText;
  urls: string[];
} {
  const urls: string[] = [];
  const fetchText: FetchText = (url) => {
    urls.push(url);
    const body = files[url];
    return body === undefined
      ? Promise.reject(new Error(`HTTP 404 for ${url}`))
      : Promise.resolve(body);
  };
  return { fetchText, urls };
}

const text = (value: unknown): string =>
  typeof value === "string" ? value : JSON.stringify(value);

function server(
  ids: unknown,
  songs: Record<string, unknown>,
): Record<string, string> {
  const files: Record<string, string> = {
    [`${BASE}songs/index.json`]: text(ids),
  };
  for (const [id, value] of Object.entries(songs)) {
    files[`${BASE}songs/${id}.json`] = text(value);
  }
  return files;
}

async function load(ids: unknown, songs: Record<string, unknown>) {
  return loadSongs(fakeFetch(server(ids, songs)).fetchText, BASE);
}

const idsOf = (result: { songs: readonly { id: string }[] }): string[] =>
  result.songs.map((s) => s.id);

describe("loadSongs", () => {
  it("loads the songs in the order of index.json", async () => {
    const { fetchText, urls } = fakeFetch(
      server(["b", "a"], { a: song("a"), b: song("b") }),
    );
    const result = await loadSongs(fetchText, BASE);
    expect(idsOf(result)).toEqual(["b", "a"]);
    expect(result.errors).toEqual([]);
    expect(result.songs[0]?.notes).toEqual([
      { pitch: 67, start: 0, length: 1.5 },
      { pitch: 69, start: 1.5, length: 0.5 },
    ]);
    expect(urls).toContain("/klawe-melodie/songs/index.json");
    expect(urls).toContain("/klawe-melodie/songs/a.json");
  });

  it("uses the base of the app in every URL", async () => {
    const { fetchText, urls } = fakeFetch({
      "/songs/index.json": '["a"]',
      "/songs/a.json": text(song("a")),
    });
    const result = await loadSongs(fetchText, "/");
    expect(result.songs).toHaveLength(1);
    expect(urls.every((url) => url.startsWith("/songs/"))).toBe(true);
  });

  it("does not add a song that is not in index.json", async () => {
    const result = await load(["a"], { a: song("a"), extra: song("extra") });
    expect(idsOf(result)).toEqual(["a"]);
  });

  it("adds a song with a new file and a new id in index.json", async () => {
    const old = await load(["a"], { a: song("a") });
    const next = await load(["a", "new-carol"], {
      a: song("a"),
      "new-carol": song("new-carol"),
    });
    expect(idsOf(old)).toEqual(["a"]);
    expect(idsOf(next)).toEqual(["a", "new-carol"]);
  });

  it("skips a file with bad JSON and keeps the other songs", async () => {
    const result = await load(["a", "bad", "c"], {
      a: song("a"),
      bad: "{ not json",
      c: song("c"),
    });
    expect(idsOf(result)).toEqual(["a", "c"]);
    expect(result.errors).toEqual([expect.stringContaining("bad")]);
  });

  it("skips a file with a missing field", async () => {
    const broken: Record<string, unknown> = song("bad");
    delete broken["steps"];
    const result = await load(["bad", "a"], { bad: broken, a: song("a") });
    expect(idsOf(result)).toEqual(["a"]);
    expect(result.errors).toEqual([expect.stringContaining("steps")]);
  });

  it("skips a file with a wrong type", async () => {
    const result = await load(["bad"], { bad: song("bad", { bpm: "fast" }) });
    expect(result.songs).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining("bpm")]);
  });

  it("skips a song that fails validateSong", async () => {
    const result = await load(["bad", "a"], {
      bad: song("bad", { bpm: 5 }),
      a: song("a"),
    });
    expect(idsOf(result)).toEqual(["a"]);
    expect(result.errors).toEqual(["bad: bpm 5 is outside 40-200"]);
  });

  it("skips a song whose file is missing", async () => {
    const result = await load(["gone", "a"], { a: song("a") });
    expect(idsOf(result)).toEqual(["a"]);
    expect(result.errors).toEqual([expect.stringContaining("gone")]);
  });

  it("skips a file whose id differs from the id in index.json", async () => {
    const result = await load(["a", "b"], { a: song("a"), b: song("a") });
    expect(idsOf(result)).toEqual(["a"]);
    expect(result.errors).toEqual([
      'b: the id "a" in the file differs from the id in index.json',
    ]);
  });

  it("keeps the first song when an id repeats in index.json", async () => {
    const result = await load(["a", "a", "b"], {
      a: song("a"),
      b: song("b"),
    });
    expect(idsOf(result)).toEqual(["a", "b"]);
    expect(result.errors).toEqual(['duplicate song id "a"']);
  });

  it.each([["../secret"], ["A b"], [""], ["a/b"]])(
    "does not fetch the unsafe id %j",
    async (id) => {
      const { fetchText, urls } = fakeFetch(
        server([id, "a"], { a: song("a") }),
      );
      const result = await loadSongs(fetchText, BASE);
      expect(idsOf(result)).toEqual(["a"]);
      expect(result.errors).toHaveLength(1);
      expect(urls).toHaveLength(2);
    },
  );

  it("skips an entry of index.json that is not a text", async () => {
    const result = await load([5, "a"], { a: song("a") });
    expect(idsOf(result)).toEqual(["a"]);
    expect(result.errors).toHaveLength(1);
  });

  it("returns no songs and one error when index.json fails to load", async () => {
    const result = await loadSongs(fakeFetch({}).fetchText, BASE);
    expect(result.songs).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining("index.json")]);
  });

  it.each([["{ not json"], ['{"a":1}'], ['"a"']])(
    "returns no songs when index.json is %s",
    async (body) => {
      const result = await load(body, {});
      expect(result.songs).toEqual([]);
      expect(result.errors).toEqual([expect.stringContaining("index.json")]);
    },
  );

  it("returns no songs when no song is valid", async () => {
    const result = await load(["a"], { a: "[]" });
    expect(result.songs).toEqual([]);
    expect(result.errors).toHaveLength(1);
  });
});
