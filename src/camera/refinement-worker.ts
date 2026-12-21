import { prepareModels } from "../hands3d/mano-profile";
import { sceneRefinement } from "../world/refinement";
import type { Work } from "./refinement-queue";

const refine = sceneRefinement();

self.onmessage = ({ data }: MessageEvent<Work>) => {
  if ("models" in data) {
    self.postMessage(prepareModels(data));
    return;
  }
  const result = refine(data);
  const { scene, background, hands } = result;
  const buffers: ArrayBufferLike[] = [
    scene.positionsMm.buffer,
    scene.rgb.buffer,
  ];
  if (background)
    buffers.push(background.positionsMm.buffer, background.rgb.buffer);
  for (const hand of hands)
    buffers.push(hand.positionsMm.buffer, hand.rgb.buffer, hand.indices.buffer);
  self.postMessage(result, {
    transfer: buffers.filter((b) => b instanceof ArrayBuffer),
  });
};
