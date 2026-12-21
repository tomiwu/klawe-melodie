import { DataTexture, Vector3 } from "three";
import { expect, it, vi } from "vitest";
import { nominal, type Camera } from "../world/camera";
import { pitchMm } from "../world/keys";
import { pointCloud, type PixelCloud } from "../world/point-cloud";
import { EDGE_JUMP, rgbMeshLayer, type MeshRequest } from "./rgb-mesh";
import { fragmentShader, vertexShader } from "./rgb-mesh-shader";

const camera: Camera = {
  ...nominal(),
  angles: { x: 0.9, y: 0.1, z: 0 },
};

function cloudOf(width: number, height: number): PixelCloud {
  const size = width * height;
  const frame = {
    width,
    height,
    rgba: new Uint8ClampedArray(size * 4).fill(200),
    inverse: Float32Array.from({ length: size }, (_, i) => 600 + i),
  };
  const rect = { left: 0, top: 0, width, height };
  const cloud = pointCloud(
    camera,
    frame,
    undefined,
    {
      rect,
      depthOf: (value) => value,
    },
    () => true,
  );
  if (!cloud) throw new Error("No cloud");
  return cloud;
}

function setup() {
  const color = new DataTexture(new Uint8Array(4), 1, 1);
  const layer = rgbMeshLayer(color);
  const show = (cloud: PixelCloud, patch: Partial<MeshRequest> = {}) => {
    layer.update({ camera, cloud, visible: true, filter: false, ...patch });
  };
  return { color, layer, show };
}

function depthOf(layer: ReturnType<typeof rgbMeshLayer>) {
  const texture = layer.uniforms.uDepth.value;
  if (!(texture instanceof DataTexture)) throw new Error("No depth texture");
  return texture;
}

it("starts hidden with the stage transform of the cloud", () => {
  const { layer } = setup();
  expect(layer.mesh.visible).toBe(false);
  expect(layer.mesh.frustumCulled).toBe(false);
  expect(layer.mesh.scale.x).toBeCloseTo(1 / pitchMm, 8);
});

it("builds an indexed grid and a depth texture from the cloud", () => {
  const { layer, show } = setup();
  show(cloudOf(6, 4));
  expect(layer.mesh.visible).toBe(true);
  expect(layer.mesh.geometry.getAttribute("position").count).toBe(3 * 2);
  expect(layer.mesh.geometry.index?.count).toBe(2 * 6);
  expect(depthOf(layer).image.width).toBe(6);
  expect(layer.uniforms.uSize.value).toMatchObject({ x: 6, y: 4 });
});

it("rebuilds shader positions to match the cloud points exactly", () => {
  const { layer, show } = setup();
  const cloud = cloudOf(5, 3);
  show(cloud);
  const { uniforms } = layer;
  const data = depthOf(layer).image.data as Float32Array;
  const size = uniforms.uSize.value;
  const cam = uniforms.uCamera.value;
  const turn = uniforms.uTurn.value.elements;
  const forward = uniforms.uForward.value;
  const center = uniforms.uCenter.value;
  for (let i = 0; i < 15; i++) {
    const px = ((i % 5) + 0.5) * (cam.x / size.x);
    const py = (Math.floor(i / 5) + 0.5) * (cam.y / size.y);
    const local = [
      uniforms.uSide.value * (px - cam.x / 2),
      cam.y / 2 - py,
      uniforms.uFocal.value,
    ];
    const direction = new Vector3(
      ...[0, 1, 2].map(
        (row) =>
          (turn[row] as number) * (local[0] as number) +
          (turn[row + 3] as number) * (local[1] as number) +
          (turn[row + 6] as number) * (local[2] as number),
      ),
    ).normalize();
    const t = (data[4 * i] as number) / forward.dot(direction);
    const world = center.clone().addScaledVector(direction, t);
    const offset = cloud.offsets[i] as number;
    expect(world.x).toBeCloseTo(cloud.positionsMm[offset] as number, 2);
    expect(world.y).toBeCloseTo(cloud.positionsMm[offset + 1] as number, 2);
    expect(world.z).toBeCloseTo(cloud.positionsMm[offset + 2] as number, 2);
  }
});

it("updates the filter uniform and reuses the textures for the same size", () => {
  const { layer, show } = setup();
  const first = cloudOf(4, 4);
  show(first);
  const texture = depthOf(layer);
  const geometry = layer.mesh.geometry;
  expect(layer.uniforms.uFilter.value).toBe(0);
  expect(layer.uniforms.uJump.value).toBe(EDGE_JUMP);
  show(cloudOf(4, 4), { filter: true });
  expect(layer.uniforms.uFilter.value).toBe(1);
  expect(depthOf(layer)).toBe(texture);
  expect(layer.mesh.geometry).toBe(geometry);
});

it("flips the mirror sign with the camera", () => {
  const { layer, show } = setup();
  show(cloudOf(4, 4));
  expect(layer.uniforms.uSide.value).toBe(1);
  layer.update({
    camera: { ...camera, mirrored: false },
    cloud: cloudOf(4, 4),
    visible: true,
    filter: false,
  });
  expect(layer.uniforms.uSide.value).toBe(-1);
});

it("carries the filter mask into the keep flag", () => {
  const { layer, show } = setup();
  show(cloudOf(2, 2), { keep: Uint8Array.from([1, 0, 1, 1]), filter: true });
  const data = depthOf(layer).image.data as Float32Array;
  expect([data[1], data[5], data[9], data[13]]).toEqual([1, 0, 1, 1]);
});

it("skips the upload when the cloud, camera and filter stay the same", () => {
  const { layer, show } = setup();
  const cloud = cloudOf(4, 4);
  show(cloud);
  const texture = depthOf(layer);
  const version = texture.version;
  show(cloud);
  expect(texture.version).toBe(version);
  show(cloud, { filter: true });
  expect(texture.version).toBe(version + 1);
});

it("resizes the textures when the grid size changes", () => {
  const { layer, show } = setup();
  show(cloudOf(4, 4));
  const old = depthOf(layer);
  const dispose = vi.fn();
  old.addEventListener("dispose", dispose);
  show(cloudOf(6, 6));
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(depthOf(layer)).not.toBe(old);
  expect(depthOf(layer).image.width).toBe(6);
});

it("hides and frees the grid when not visible", () => {
  const { layer, show } = setup();
  show(cloudOf(4, 4));
  const geometry = layer.mesh.geometry;
  const geometryDispose = vi.fn();
  geometry.addEventListener("dispose", geometryDispose);
  const texture = depthOf(layer);
  const textureDispose = vi.fn();
  texture.addEventListener("dispose", textureDispose);
  layer.update({ visible: false, filter: false });
  expect(layer.mesh.visible).toBe(false);
  expect(geometryDispose).toHaveBeenCalledTimes(1);
  expect(textureDispose).toHaveBeenCalledTimes(1);
  expect(layer.mesh.geometry.getAttribute("position")).toBeUndefined();
  layer.update({ visible: false, filter: false });
  expect(geometryDispose).toHaveBeenCalledTimes(1);
  show(cloudOf(4, 4));
  expect(layer.mesh.visible).toBe(true);
});

it("hides when the camera or the cloud is missing", () => {
  const { layer, show } = setup();
  show(cloudOf(4, 4));
  layer.update({ cloud: cloudOf(4, 4), visible: true, filter: false });
  expect(layer.mesh.visible).toBe(false);
  show(cloudOf(4, 4));
  layer.update({ camera, visible: true, filter: false });
  expect(layer.mesh.visible).toBe(false);
});

it("stays hidden for a cloud without a pixel grid", () => {
  const { layer } = setup();
  layer.update({
    camera,
    cloud: {
      positionsMm: new Float32Array(3),
      rgb: new Uint8Array(3),
      heightAt: () => undefined,
    },
    visible: true,
    filter: false,
  });
  expect(layer.mesh.visible).toBe(false);
});

it("disposes the material, the color texture and the mesh", () => {
  const { layer, color, show } = setup();
  show(cloudOf(4, 4));
  const materialDispose = vi.fn();
  const colorDispose = vi.fn();
  layer.material.addEventListener("dispose", materialDispose);
  color.addEventListener("dispose", colorDispose);
  layer.dispose();
  expect(materialDispose).toHaveBeenCalledTimes(1);
  expect(colorDispose).toHaveBeenCalledTimes(1);
  expect(layer.mesh.visible).toBe(false);
});

it("ships shaders that cut edges, filter points and shade the surface", () => {
  expect(vertexShader).toContain("texelFetch(uDepth");
  expect(vertexShader).toContain("uFilter * step(world.y, uPlane)");
  expect(vertexShader).toContain("step(uJump, jumpAt");
  expect(fragmentShader).toContain("discard");
  expect(fragmentShader).toContain("dFdx(vView)");
  expect(fragmentShader).toContain("uColor");
  expect(`${vertexShader}${fragmentShader}`).not.toMatch(/\/\/|\/\*/);
});
