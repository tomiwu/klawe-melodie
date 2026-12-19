import { ShaderLib, Vector4, type ShaderLibShader } from "three";
import { expect, it } from "vitest";
import { contactShadows } from "./contact-shadows";

it.each(["physical", "standard", "basic"] as const)(
  "follows the pads on %s key surfaces and clears shadows on loss",
  (kind) => {
    const shadows = contactShadows();
    const shader: ShaderLibShader = { ...ShaderLib[kind], uniforms: {} };
    shadows.compile(shader);
    expect(shader.vertexShader).toContain("keyPosition = (modelMatrix");
    expect(shader.fragmentShader).toContain("outgoingLight *= contactLight()");
    const visibility = { L: 0.5, R: 1 };
    shadows.update(
      [
        { side: "L", x: 1, y: 0.2, z: 1.5 },
        { side: "R", x: 9, y: 0, z: 2 },
      ],
      visibility,
      80,
    );
    expect(shader.uniforms["padCount"]).toEqual({ value: 2 });
    expect(shader.uniforms["pads"]?.value).toContainEqual(
      new Vector4(1, 0.2, 1.5, 0.4),
    );
    expect(shader.uniforms["pads"]?.value).toContainEqual(
      new Vector4(9, 0, 2, 0.8),
    );
    shadows.update([], visibility, 80);
    expect(shader.uniforms["padCount"]).toEqual({ value: 0 });
  },
);
