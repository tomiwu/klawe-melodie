import { readFile } from "node:fs/promises";
import { loadSongs } from "../../src/songs/load";
import type { Song } from "../../src/songs/types";

// The songs of the app, read from `public/songs` with the app loader.
// Tests use this instead of the browser fetch.
const PUBLIC = new URL("../../public/", import.meta.url);

const result = await loadSongs(
  (url) => readFile(new URL(url, PUBLIC), "utf8"),
  "",
);
if (result.errors.length > 0) throw new Error(result.errors.join("; "));

export const SONGS: readonly Song[] = result.songs;

export function songById(id: string): Song {
  const song = SONGS.find((item) => item.id === id);
  if (song === undefined) throw new Error(`unknown song ${id}`);
  return song;
}
