import { buildNotes, type Step } from "./build";
import type { NoteFinger, Song } from "./types";
import { validateSong } from "./validate";

type ParseResult = { ok: true; song: Song } | { ok: false; errors: string[] };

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

function isFingerEntry(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value["hand"] === "string" &&
    typeof value["finger"] === "number"
  );
}

function fingeringShapeErrors(file: Record<string, unknown>): string[] {
  const list = file["fingering"];
  if (!("fingering" in file)) return [];
  if (!Array.isArray(list)) return ['field "fingering" is not a list'];
  return list.flatMap((entry: unknown, index) =>
    isFingerEntry(entry)
      ? []
      : [`fingering ${n(index)} is not { "hand", "finger" }`],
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
  const fingering = fingeringShapeErrors(file);
  if (!("steps" in file))
    return [...errors, 'field "steps" is missing', ...fingering];
  return [...errors, ...stepErrors(file["steps"]), ...fingering];
}

function toSong(file: Record<string, unknown>): Song {
  const fingering = file["fingering"] as NoteFinger[] | undefined;
  return {
    ...(fingering === undefined
      ? {}
      : {
          fingering: fingering.map(({ hand, finger }) => ({ hand, finger })),
        }),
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
