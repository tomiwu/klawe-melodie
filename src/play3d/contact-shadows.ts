import { Vector4, type ShaderLibShader } from "three";
import type { Joint, Side } from "../camera/types";

type Pad = Joint & { side: Side };

const shade = `
uniform vec4 pads[10];
uniform int padCount;
varying vec3 keyPosition;

vec3 keyFinish(vec3 light) {
  float z = keyPosition.z;
  float falloff = smoothstep(-2.95, -1.35, z);
  float rear = 0.55 + 0.45 * falloff;
  float ebony = smoothstep(0.05, 0.17, keyPosition.y);
  float windowLight = exp(-pow(abs(z + 1.48 + keyPosition.x * 0.03), 2.0) * 2.5);
  vec3 sheen = vec3(0.013, 0.015, 0.018) * windowLight * ebony;
  return (light + sheen) * rear;
}

float contactLight() {
  float occlusion = 0.0;
  for (int i = 0; i < padCount; i++) {
    vec3 offset = keyPosition - pads[i].xyz;
    float gap = max(0.0, -offset.y);
    float radius = 0.28 + gap * 0.58;
    vec2 delta = offset.xz / radius;
    float receiver = 1.0 - smoothstep(0.08, 0.6, offset.y);
    float weight = receiver * pads[i].w;
    occlusion += weight * exp(-dot(delta,delta)) * 2.4 / (1.0 + 7.0 * gap);
    delta = (offset.xz - vec2(0.03, 0.82)) / vec2(0.56, 1.18);
    occlusion += weight * exp(-dot(delta,delta)) * 0.59 / (1.0 + 2.0 * gap);
  }
  return exp(-occlusion);
}
`;

export function contactShadows() {
  const pads = Array.from({ length: 10 }, () => new Vector4());
  const count = { value: 0 };
  function compile(shader: ShaderLibShader) {
    shader.uniforms["pads"] = { value: pads };
    shader.uniforms["padCount"] = count;
    shader.vertexShader =
      `varying vec3 keyPosition;\n${shader.vertexShader}`.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        keyPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = (shade + shader.fragmentShader).replace(
      "#include <opaque_fragment>",
      `outgoingLight = keyFinish(outgoingLight);
        outgoingLight *= contactLight();
        #include <opaque_fragment>`,
    );
  }
  function update(
    points: Pad[],
    visibility: Record<Side, number>,
    opacity: number,
  ) {
    count.value = Math.min(points.length, pads.length);
    points.forEach(({ x, y, z, side }, i) => {
      pads[i]?.set(x, y, z, (visibility[side] * opacity) / 100);
    });
  }
  return { compile, update };
}
