export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Side = "L" | "R";
export interface Joint extends Point {
  readonly z: number;
}

export interface TrackedHand {
  readonly side: Side;
  readonly score: number;
  readonly tips: readonly Point[];
  readonly image?: readonly Joint[];
  readonly world?: readonly Joint[];
}

export interface HandFrame {
  readonly atMs: number;
  readonly hands: readonly TrackedHand[];
}

export interface Range {
  readonly low: number;
  readonly high: number;
}
