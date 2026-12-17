export const BADGE_MAX = 0.6;
export const BADGE_MARGIN = 0.08;
export const BADGE_FILL = 0.85;

export interface BarMarks {
  badgeVisible: boolean;
  badgeSize: number;
  badgeZ: number;
  labelVisible: boolean;
  labelZ: number;
}

export function badgeSize(width: number): number {
  return Math.min(BADGE_MAX, width * BADGE_FILL);
}

export function layoutMarks(
  length: number,
  width: number,
  finger: boolean,
): BarMarks {
  const size = badgeSize(width);
  const space = size + 2 * BADGE_MARGIN;
  const badgeVisible = finger && length >= space;
  const taken = badgeVisible ? space : 0;
  return {
    badgeVisible,
    badgeSize: size,
    badgeZ: length / 2 - BADGE_MARGIN - size / 2,
    labelVisible: length - taken >= width,
    labelZ: 0 - taken / 2,
  };
}
