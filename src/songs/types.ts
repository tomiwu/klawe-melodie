// Song data types (ADR 0003).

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
