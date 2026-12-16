import { BoxGeometry, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { WHITE_PITCHES } from "../hand/layout";
import { colourOf, isBlackKey } from "../notes/colours";
import { BLACK_PAD_HEIGHT_RATIO } from "../render/layout";
import { HIT_Z } from "./timing";

export const HIT_LINE_DEPTH = 0.1;
export const HIT_LINE_HEIGHT = 0.12;
export const HIT_LINE_LIFT = 0.3;
export const PAD_MARGIN = 0.06;
export const WHITE_PAD_WIDTH = 0.82;
export const BLACK_PAD_WIDTH = 0.48;
export const PAD_LIFT = 0.01;

const DARK_PAD = "#212121";
const HIT_LINE_COLOUR = "#ffffff";

export interface PadSpan {
  near: number;
  far: number;
}

export function padSpan(row: number, black: boolean): PadSpan {
  const full = row - 2 * PAD_MARGIN;
  const depth = black ? full * BLACK_PAD_HEIGHT_RATIO : full;
  return { near: PAD_MARGIN, far: PAD_MARGIN + depth };
}

export function padColour(pitch: number): string {
  return isBlackKey(pitch) ? DARK_PAD : colourOf(pitch);
}

export interface KeyTop {
  centreZ: number;
  topY: number;
}

export interface Track {
  hitLine: Mesh;
  pad: (pitch: number, key: KeyTop) => Mesh;
}

export function createTrack(keyBackZ: number): Track {
  const row = HIT_Z - keyBackZ;
  const materials = new Map<string, MeshBasicMaterial>();
  const material = (colour: string): MeshBasicMaterial => {
    const known = materials.get(colour);
    if (known) return known;
    const created = new MeshBasicMaterial({ color: colour });
    materials.set(colour, created);
    return created;
  };
  const geometries = new Map<boolean, PlaneGeometry>();
  const geometry = (black: boolean): PlaneGeometry => {
    const known = geometries.get(black);
    if (known) return known;
    const span = padSpan(row, black);
    const created = new PlaneGeometry(
      black ? BLACK_PAD_WIDTH : WHITE_PAD_WIDTH,
      span.far - span.near,
    );
    geometries.set(black, created);
    return created;
  };

  const hitLine = new Mesh(
    new BoxGeometry(WHITE_PITCHES.length, HIT_LINE_HEIGHT, HIT_LINE_DEPTH),
    material(HIT_LINE_COLOUR),
  );
  hitLine.position.set(
    WHITE_PITCHES.length / 2,
    HIT_LINE_LIFT + HIT_LINE_HEIGHT / 2,
    HIT_Z + HIT_LINE_DEPTH / 2,
  );

  const pad = (pitch: number, key: KeyTop): Mesh => {
    const black = isBlackKey(pitch);
    const span = padSpan(row, black);
    const mesh = new Mesh(geometry(black), material(padColour(pitch)));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(
      0,
      key.topY + PAD_LIFT,
      HIT_Z - (span.near + span.far) / 2 - key.centreZ,
    );
    return mesh;
  };

  return { hitLine, pad };
}
