import { cichaNoc } from "./cicha-noc";
import { dzisiajWBetlejem } from "./dzisiaj-w-betlejem";
import { gdySlicznaPanna } from "./gdy-sliczna-panna";
import { lulajzeJezuniu } from "./lulajze-jezuniu";
import { przybiezeliDoBetlejem } from "./przybiezeli-do-betlejem";
import type { Song } from "./types";
import { validateSong } from "./validate";
import { wsrodNocnejCiszy } from "./wsrod-nocnej-ciszy";

// All songs in menu order.
export const SONGS: readonly Song[] = [
  wsrodNocnejCiszy,
  cichaNoc,
  lulajzeJezuniu,
  dzisiajWBetlejem,
  przybiezeliDoBetlejem,
  gdySlicznaPanna,
];

// Errors of every song, plus duplicate ids. An empty list means all is well.
export function validateSongList(songs: readonly Song[]): string[] {
  const seen = new Set<string>();
  return songs.flatMap((song) => {
    const duplicate = seen.has(song.id)
      ? [`duplicate song id "${song.id}"`]
      : [];
    seen.add(song.id);
    return [
      ...duplicate,
      ...validateSong(song).map((error) => `${song.id}: ${error}`),
    ];
  });
}
