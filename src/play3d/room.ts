import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
} from "three";
import { centreX, keyLength, width } from "./keyboard";

export const DESK_TOP_Y = -1.76;
export const DESK_THICKNESS = 0.7;
export const FLOOR_Y = -16;
const DESK_MARGIN = 9;
const DESK_DEPTH = keyLength + 14;
const DESK_CENTRE_Z = 3.2;
const FLOOR_SIZE = 600;

function desk(): Mesh {
  const mesh = new Mesh(
    new BoxGeometry(width + DESK_MARGIN * 2, DESK_THICKNESS, DESK_DEPTH),
    new MeshStandardMaterial({ color: "#2b1a0f", roughness: 0.62 }),
  );
  mesh.position.set(centreX, DESK_TOP_Y - DESK_THICKNESS / 2, DESK_CENTRE_Z);
  mesh.receiveShadow = true;
  return mesh;
}

function floor(): Mesh {
  const mesh = new Mesh(
    new PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE),
    new MeshStandardMaterial({ color: "#08090d", roughness: 1 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(centreX, FLOOR_Y, 0);
  mesh.receiveShadow = true;
  return mesh;
}

export function buildRoom(): Group {
  const room = new Group();
  room.add(desk(), floor());
  room.visible = false;
  return room;
}
