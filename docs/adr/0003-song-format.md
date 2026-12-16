# ADR 0003: Song format and colours

Date: 14 December 2026. Status: superseded by ADR 0004 (song loading).

## Context

The app needs a typed song format and one place for the colours.

## Decision

- A `Song` has `id` (kebab-case, ASCII), `title` (Polish), `bpm` (quarter-note beats per minute at 100 % speed), `beatsPerBar` and `notes`. A note has `pitch` (MIDI, 60 = middle C), `start` and `length` (both in beats). Notes are sorted by start and do not overlap.
- All songs are in C major, range 60 to 84 (PRD D8).
- Colours live in `src/notes/colours.ts` (PRD 4.2). Black keys: #37474F (PRD D9). The on-screen keyboard and the 3D hand view use the same values.
- A test checks every song: sorted, no overlap, range, length above 0, bpm 40 to 200, unique id.

## Consequence

- ADR 0004 replaces the rule that songs are TypeScript modules. All other rules stay.
