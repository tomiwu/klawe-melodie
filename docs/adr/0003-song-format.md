# ADR 0003: Song format and colours

Date: 14 December 2026. Status: accepted. Song loading changed by ADR 0004 (JSON files).

## Decision

- One TypeScript module per song in `src/songs/`. Each exports a `Song`:

```ts
export interface SongNote {
  readonly pitch: number; // MIDI note number, 60 = middle C
  readonly start: number; // start in beats from the song start
  readonly length: number; // length in beats
}
export interface Song {
  readonly id: string; // kebab-case, ASCII, for example "cicha-noc"
  readonly title: string; // Polish title, for example "Cicha noc"
  readonly bpm: number; // tempo in quarter-note beats per minute at 100 % speed
  readonly beatsPerBar: number;
  readonly notes: readonly SongNote[]; // sorted by start, no overlap (one melody line)
}
```

- `src/songs/index.ts` lists all songs in menu order.
- All songs are in C major, range 60 to 84 (PRD D8).
- Colours live in one module `src/notes/colours.ts` (PRD section 4.2). Black keys: #37474F (PRD D9).
- A test checks every song: notes sorted, no overlap, range 60 to 84, length > 0, bpm 40 to 200, id unique.
- Melodies are traditional and in the public domain. The transcriptions are our own.

## Consequences

- No parser and no file loading. Types catch data errors at build time.
- A later song import (MIDI file or MusicXML) can produce the same `Song` type.
