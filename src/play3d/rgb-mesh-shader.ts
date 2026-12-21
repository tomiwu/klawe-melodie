export const vertexShader = `
uniform sampler2D uDepth;
uniform vec2 uSize;
uniform vec2 uCamera;
uniform vec3 uCenter;
uniform vec3 uForward;
uniform mat3 uTurn;
uniform float uStep;
uniform float uFocal;
uniform float uSide;
uniform float uJump;
uniform float uPlane;
uniform float uFilter;

varying vec2 vUv;
varying vec3 vView;
varying float vValid;

const vec2 CROSS[4] = vec2[4](vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0));
const vec2 RING[8] = vec2[8](
  vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0),
  vec2(1.0, 1.0), vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(-1.0, -1.0)
);

float depthAt(vec2 texel) {
  vec2 clamped = clamp(texel, vec2(0.0), uSize - 1.0);
  vec2 sampleAt = texelFetch(uDepth, ivec2(clamped), 0).rg;
  return sampleAt.g > 0.5 ? sampleAt.r : 0.0;
}

float gap(float depth, float other) {
  return other > 0.0 ? abs(other - depth) / min(other, depth) : 0.0;
}

float jumpAt(vec2 texel, float depth) {
  float worst = 0.0;
  for (int k = 0; k < 4; k++) {
    worst = max(worst, gap(depth, depthAt(texel + uStep * CROSS[k])));
  }
  return worst;
}

float smoothAt(vec2 texel, float depth) {
  float total = depth;
  float weight = 1.0;
  for (int k = 0; k < 8; k++) {
    float other = depthAt(texel + uStep * RING[k]);
    float close = other > 0.0 && gap(depth, other) < uJump ? 1.0 : 0.0;
    total += other * close;
    weight += close;
  }
  return total / weight;
}

vec3 worldAt(vec2 texel, float depth) {
  vec2 pixel = (texel + 0.5) * uCamera / uSize;
  vec3 local = vec3(uSide * (pixel.x - 0.5 * uCamera.x), 0.5 * uCamera.y - pixel.y, uFocal);
  vec3 direction = normalize(uTurn * local);
  return uCenter + direction * depth / dot(uForward, direction);
}

void main() {
  vec2 texel = position.xy;
  float depth = depthAt(texel);
  vec3 world = worldAt(texel, smoothAt(texel, depth));
  float cut = uFilter * step(world.y, uPlane);
  float steep = step(uJump, jumpAt(texel, depth));
  float present = step(0.0001, depth);
  vValid = present * (1.0 - steep) * (1.0 - cut);
  vUv = vec2((texel.x + 0.5) / uSize.x, 1.0 - (texel.y + 0.5) / uSize.y);
  vec4 view = modelViewMatrix * vec4(world, 1.0);
  vView = view.xyz;
  gl_Position = present > 0.5 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const fragmentShader = `
uniform sampler2D uColor;
uniform float uShade;

varying vec2 vUv;
varying vec3 vView;
varying float vValid;

void main() {
  if (vValid < 0.999) discard;
  vec3 normal = normalize(cross(dFdx(vView), dFdy(vView)));
  float facing = abs(dot(normal, normalize(-vView)));
  vec3 color = texture2D(uColor, vUv).rgb * mix(1.0 - uShade, 1.0, facing);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;
