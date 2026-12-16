export interface SongNote {
  readonly pitch: number;
  readonly start: number;
  readonly length: number;
}

export interface Song {
  readonly id: string;
  readonly title: string;
  readonly bpm: number;
  readonly beatsPerBar: number;
  readonly notes: readonly SongNote[];
}
