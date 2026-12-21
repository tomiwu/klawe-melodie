export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Side = "L" | "R";
export interface Joint extends Point {
  readonly z: number;
}

export interface PoseCue {
  readonly joints: readonly Joint[];
  readonly weight: number;
}

export interface HandCue {
  readonly pose?: PoseCue;
  readonly velocity?: readonly Point[];
  readonly tipHeightMm?: readonly (number | undefined)[];
}

export interface HandIdentity {
  readonly side: Side;
  readonly playerId?: string;
  readonly handId?: string;
}

export function handKey({ playerId = "", handId, side }: HandIdentity) {
  return JSON.stringify([playerId, handId ?? side]);
}

export interface TrackedHand extends HandIdentity {
  readonly score: number;
  readonly tips: readonly Point[];
  readonly image?: readonly Joint[];
  readonly world?: readonly Joint[];
  readonly cue?: HandCue;
}

export interface HandFrame {
  readonly atMs: number;
  readonly hands: readonly TrackedHand[];
}

export interface Range {
  readonly low: number;
  readonly high: number;
}

export function identityOf({
  playerId,
  handId,
}: Pick<HandIdentity, "playerId" | "handId">): Pick<
  HandIdentity,
  "playerId" | "handId"
> {
  return Object.fromEntries(
    Object.entries({ playerId, handId }).filter(([, v]) => v !== undefined),
  );
}
