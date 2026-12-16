import { songFromJson } from "./parse";
import type { Song } from "./types";
import { ID_PATTERN } from "./validate";

// Load the songs of the menu from JSON files (ADR 0004).
// `fetchText` returns the body of a URL. It rejects on any failure.
export type FetchText = (url: string) => Promise<string>;

export interface LoadResult {
  songs: Song[];
  // One text per skipped song or failed list. For the console.
  errors: string[];
}

interface Entry {
  song: Song | null;
  errors: string[];
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function fetchJson(fetchText: FetchText, url: string): Promise<unknown> {
  return JSON.parse(await fetchText(url));
}

function checkId(listed: string, song: Song): Entry {
  return song.id === listed
    ? { song, errors: [] }
    : {
        song: null,
        errors: [
          `${listed}: the id "${song.id}" in the file differs from the id in index.json`,
        ],
      };
}

async function loadOne(
  fetchText: FetchText,
  base: string,
  id: unknown,
): Promise<Entry> {
  if (typeof id !== "string" || !ID_PATTERN.test(id))
    return {
      song: null,
      errors: [`index.json: ${JSON.stringify(id)} is not a song id`],
    };
  try {
    const result = songFromJson(
      await fetchJson(fetchText, `${base}songs/${id}.json`),
    );
    return result.ok
      ? checkId(id, result.song)
      : { song: null, errors: result.errors.map((error) => `${id}: ${error}`) };
  } catch (error) {
    return { song: null, errors: [`${id}: ${message(error)}`] };
  }
}

// Keep the first song of each id. Report every later one.
function dropDuplicates(entries: readonly Entry[]): LoadResult {
  const seen = new Set<string>();
  const result: LoadResult = { songs: [], errors: [] };
  for (const { song, errors } of entries) {
    result.errors.push(...errors);
    if (song === null) continue;
    if (seen.has(song.id)) result.errors.push(`duplicate song id "${song.id}"`);
    else result.songs.push(song);
    seen.add(song.id);
  }
  return result;
}

async function loadIds(fetchText: FetchText, base: string): Promise<unknown[]> {
  const ids = await fetchJson(fetchText, `${base}songs/index.json`);
  if (!Array.isArray(ids)) throw new Error("the list is not an array");
  return ids as unknown[];
}

// `base` is the base URL of the app with a final slash, for example "/klawe-melodie/".
export async function loadSongs(
  fetchText: FetchText,
  base: string,
): Promise<LoadResult> {
  let ids: unknown[];
  try {
    ids = await loadIds(fetchText, base);
  } catch (error) {
    return { songs: [], errors: [`index.json: ${message(error)}`] };
  }
  const entries = await Promise.all(
    ids.map((id) => loadOne(fetchText, base, id)),
  );
  return dropDuplicates(entries);
}
