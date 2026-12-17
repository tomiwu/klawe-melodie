import type { FingeringMethod } from "../settings";
import { WHITE_PITCHES } from "./layout";
import { planHand, type HandStep } from "./positions";
import type { NoteFinger, Song } from "../songs/types";
import { planTwoHands } from "./two-hands";

function overrideStep(pitch: number, entry: NoteFinger): HandStep {
  const white = WHITE_PITCHES.indexOf(pitch);
  const reach = entry.finger - 1;
  const thumb =
    white === -1 ? -1 : white + (entry.hand === "L" ? reach : -reach);
  return {
    position: white === -1 ? pitch : thumb,
    finger: entry.finger,
    hand: entry.hand,
    thumb: WHITE_PITCHES[thumb] ?? pitch,
  };
}

function overridePlan(song: Song): HandStep[] | null {
  const { fingering } = song;
  if (fingering === undefined) return null;
  return song.notes.map((note, index) =>
    overrideStep(note.pitch, fingering[index] ?? { hand: "R", finger: 1 }),
  );
}

const PLANNERS: Record<
  Exclude<FingeringMethod, "none">,
  (pitches: readonly number[]) => HandStep[]
> = {
  oneHand: planHand,
  twoHands: planTwoHands,
};

export function planFingering(
  song: Song,
  method: FingeringMethod,
): HandStep[] | null {
  if (method === "none") return null;
  return (
    overridePlan(song) ?? PLANNERS[method](song.notes.map((note) => note.pitch))
  );
}
