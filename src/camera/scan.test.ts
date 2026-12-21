import { expect, it } from "vitest";
import { tagFrame } from "../../test/tag-frame";
import { detector } from "../tracking/detection";
import { replay } from "../tracking/replay";
import {
  alignment,
  readSession,
  recorder,
  type Output,
} from "../tracking/session";
import { scanKeyboard } from "./scan";

function scan(size: number, shift: number) {
  const { width, height, pixels } = tagFrame(size, shift);
  const data = new Uint8Array(width * height * 4).fill(235);
  for (const p of pixels) data.fill(18, p * 4, p * 4 + 3);
  return scanKeyboard({ width, height, data });
}

for (const size of [20, 25]) {
  it(`tracks ${String(size)} mm tags in mirrored preview coordinates and replays each scan`, () => {
    let t = 0;
    const log = recorder(
      {
        build: "test",
        model: "test",
        mirrored: true,
        imageSize: [1280, 720],
        offsetMs: 0,
        tagOffset: { dx: 2, dy: 0, dz: 0, yaw: 0 },
      },
      () => t,
    );
    log.start();
    for (const shift of [0, ...Array<number>(12).fill(10)]) {
      const result = scan(size, shift);
      expect(result.tags.map((tag) => tag.id).sort()).toEqual([0, 1]);
      const left = result.tags.find((tag) => tag.id === 0);
      expect(left?.corners[0]?.x).toBeLessThan(0.2);
      log.add({ kind: "keyboard", result, tagSize: size, t, blocked: true });
      t += 500;
    }
    log.add({ kind: "resetOffset", t });
    log.add({ kind: "reset", t });
    const session = readSession(JSON.stringify(log.session()));
    function run() {
      const update = detector(alignment(session));
      const outputs: Output[] = [];
      replay(
        session,
        (e) => outputs.push(update(e)),
        () => undefined,
      ).advance(t);
      return outputs;
    }
    const outputs = run();
    expect(outputs).toEqual(run());
    expect(outputs[0]).toMatchObject({
      registered: true,
      poseSource: "aruco",
      tagSize: size,
      tagOffset: session.tagOffset,
    });
    expect(outputs[1]?.camera?.center.x).toBeLessThan(
      Number(outputs[0]?.camera?.center.x) - 1,
    );
    expect(outputs[12]?.reprojection?.px).toBeLessThan(5);
    expect(outputs[12]?.camera?.center.x).toBeLessThan(
      Number(outputs[0]?.camera?.center.x) - 4,
    );
    expect(outputs[13]?.tagOffset).toBeUndefined();
    expect(outputs[14]?.tagOffset).toBeUndefined();
  });
}
