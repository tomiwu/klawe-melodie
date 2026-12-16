import { buildNotes, type Step } from "./build";
import type { Song } from "./types";
import { validateSong } from "./validate";

// Turn the value of a song JSON file into a Song (ADR 0004).
// The file has `id`, `title`, `bpm`, `beatsPerBar` and `steps`.
// A step is [pitch, length]. The pitch -1 is a rest.
export type ParseResult =
  { ok: true; song: Song } | { ok: false; errors: string[] };

const n = String;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStep(value: unknown): value is Step {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number"
  );
}

function fieldError(
  file: Record<string, unknown>,
  name: string,
  type: "string" | "number",
): string[] {
  if (!(name in file)) return [`field "${name}" is missing`];
  return typeof file[name] === type ? [] : [`field "${name}" is not a ${type}`];
}

function stepErrors(steps: unknown): string[] {
  if (!Array.isArray(steps)) return ['field "steps" is not a list'];
  return steps.flatMap((step: unknown, index) =>
    isStep(step) ? [] : [`step ${n(index)} is not [pitch, length]`],
  );
}

function shapeErrors(file: Record<string, unknown>): string[] {
  const errors = [
    ...fieldError(file, "id", "string"),
    ...fieldError(file, "title", "string"),
    ...fieldError(file, "bpm", "number"),
    ...fieldError(file, "beatsPerBar", "number"),
  ];
  if (!("steps" in file)) return [...errors, 'field "steps" is missing'];
  return [...errors, ...stepErrors(file["steps"])];
}

function toSong(file: Record<string, unknown>): Song {
  return {
    id: file["id"] as string,
    title: file["title"] as string,
    bpm: file["bpm"] as number,
    beatsPerBar: file["beatsPerBar"] as number,
    notes: buildNotes(file["steps"] as Step[]),
  };
}

export function songFromJson(value: unknown): ParseResult {
  if (!isRecord(value))
    return { ok: false, errors: ["the song is not an object"] };
  const shape = shapeErrors(value);
  if (shape.length > 0) return { ok: false, errors: shape };
  const song = toSong(value);
  const errors = song.title.trim() === "" ? ["title is empty"] : [];
  errors.push(...validateSong(song));
  return errors.length === 0 ? { ok: true, song } : { ok: false, errors };
}
