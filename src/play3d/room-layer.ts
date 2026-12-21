import { Group } from "three";
import { pitchMm, toStage } from "../world/keys";
import type { PointSamples } from "../world/point-completion";
import { buildChassis } from "../world/room-chassis";
import { buildDesk } from "../world/room-desk";
import { disposeTree } from "../world/room-mesh";
import { cloudLayer } from "./cloud";

export interface RoomBuild {
  group: Group;
  border: PointSamples | undefined;
}

export function buildFastRoom(
  background?: PointSamples,
  border?: PointSamples,
): RoomBuild {
  const group = new Group();
  group.name = "room-fast";
  group.add(buildDesk(background), buildChassis(background));
  return { group, border };
}

export function roomLayer() {
  const group = new Group();
  const millimetres = new Group();
  const points = cloudLayer();
  millimetres.position.copy(toStage({ x: 0, y: 0, z: 0 }));
  millimetres.scale.setScalar(1 / pitchMm);
  group.add(millimetres, points.points);
  group.visible = false;
  let content: Group | undefined;
  function update(build: RoomBuild | undefined) {
    if (content) {
      millimetres.remove(content);
      disposeTree(content);
    }
    content = build?.group;
    if (content) millimetres.add(content);
    points.update(build?.border, build !== undefined);
  }
  return { group, update, active: () => content !== undefined };
}
