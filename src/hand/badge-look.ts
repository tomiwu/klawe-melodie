import { pl } from "../i18n/pl";
import type { Hand } from "../songs/types";

export interface BadgeLook {
  fill: string;
  text: string;
  fontShare: number;
}

const FILLS: Record<Hand, string> = {
  L: "#80deea",
  R: "#fff59d",
};

const PLAIN_FILL = "#ffffff";
const SINGLE_FONT = 1.4;
const DOUBLE_FONT = 1;

export function badgeLook(finger: number, hand: Hand | null): BadgeLook {
  if (hand === null)
    return { fill: PLAIN_FILL, text: String(finger), fontShare: SINGLE_FONT };
  return {
    fill: FILLS[hand],
    text: `${pl.hands[hand]}${String(finger)}`,
    fontShare: DOUBLE_FONT,
  };
}
