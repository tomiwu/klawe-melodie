import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { SkinnedMesh, Vector3 } from "three";
import { fixtureFrame } from "../camera/fixture";
import { detector } from "../tracking/detection";
import { bind } from "./rig";
import { vertex } from "./contact";

async function load(name: string) {
  const data = new Uint8Array(readFileSync(`public/hands/${name}.glb`));
  return (await new GLTFLoader().parseAsync(data.buffer, "")).scene;
}

test("the realistic skin keeps every rendered tip on its held contact", async () => {
  for (const name of ["left", "right"]) {
    const scene = await load(name);
    const rig = bind(scene);
    const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as
      SkinnedMesh | undefined;
    if (!(mesh instanceof SkinnedMesh)) throw new Error("No skin");
    expect(mesh.geometry.getAttribute("color").count).toBe(
      mesh.geometry.getAttribute("position").count,
    );
    const nails = [] as string[];
    scene.traverse((o) => {
      if (o.name === "nail") nails.push(o.parent?.name ?? "");
    });
    expect(nails).toHaveLength(5);
    expect(nails.every((n) => n.endsWith("phalanx-distal"))).toBe(true);
    const count = mesh.geometry.getAttribute("position").count;
    const run = detector({ mirrored: false, offsetMs: 0 });
    rig.apply(
      run({
        kind: "camera",
        seq: 1,
        receivedMs: 0,
        frame: fixtureFrame(0, 3000),
        estimatedTime: false,
      }),
    );
    const pitches =
      name === "left" ? [69, 67, 65, 64, 62] : [77, 79, 81, 83, 84];
    for (const [i, pitch] of pitches.entries()) {
      const output = run({
        kind: "midi",
        seq: 2 + i,
        receivedMs: 2 + i,
        event: { t: 2 + i, data: [144, pitch, 90] },
      });
      const pad = rig.apply(output)[i];
      const contact = output.held.at(-1)?.contact;
      if (!pad || !contact) throw new Error("No contact");
      const rendered = new Vector3(pad.x, pad.y, pad.z);
      const surface = Array.from({ length: count }, (_, k) => vertex(mesh, k));
      expect(
        Math.min(...surface.map((p) => p.distanceTo(rendered))),
      ).toBeLessThan(1e-6);
      expect(
        rendered.distanceTo(new Vector3(contact.x, contact.y, contact.z)),
      ).toBeLessThan(0.02);
      run({
        kind: "midi",
        seq: 20 + i,
        receivedMs: 20 + i,
        event: { t: 20 + i, data: [144, pitch, 0] },
      });
    }
  }
});
