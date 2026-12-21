import { board, keyAt, pitchMm, toStage } from "../world/keys";

export const keys = board();
export const width = keys.filter((key) => !key.black).length;
export const centreX = toStage({ x: 0, y: 0, z: 0 }).x;
export const keyLength = keyAt(60).depth / pitchMm;
export const whiteWidth = keyAt(60).width / pitchMm;
export const blackWidth = keyAt(61).width / pitchMm;
export const blackRise = (keyAt(61).top[0]?.y ?? 0) / pitchMm;

export function stageX(midi: number): number {
  return centreX + keyAt(midi).x / pitchMm;
}
