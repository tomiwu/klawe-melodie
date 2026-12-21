import {
  BufferGeometry,
  DataTexture,
  DoubleSide,
  FloatType,
  Matrix3,
  Mesh,
  NearestFilter,
  RGBAFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Texture,
} from "three";
import { PLANE_MM } from "../camera/point-filter";
import type { Camera } from "../world/camera";
import { pitchMm, toStage } from "../world/keys";
import type { PointCloud } from "../world/point-cloud";
import {
  GRID_STEP,
  fillDepthGrid,
  focalLength,
  gridGeometry,
  isPixelCloud,
  turnMatrix,
} from "./rgb-mesh-grid";
import { fragmentShader, vertexShader } from "./rgb-mesh-shader";

export const EDGE_JUMP = 0.04;
export const SHADE = 0.35;

export interface MeshRequest {
  camera?: Camera;
  cloud?: PointCloud;
  visible: boolean;
  filter: boolean;
  keep?: Uint8Array;
}

function depthTexture(width: number, height: number) {
  const data = new Float32Array(width * height * 4);
  const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  return { texture, data };
}

function createUniforms(color: Texture, depth: Texture) {
  return {
    uDepth: { value: depth },
    uColor: { value: color },
    uSize: { value: new Vector2(1, 1) },
    uCamera: { value: new Vector2(1, 1) },
    uCenter: { value: new Vector3() },
    uForward: { value: new Vector3(0, 0, 1) },
    uTurn: { value: new Matrix3() },
    uStep: { value: GRID_STEP },
    uFocal: { value: 1 },
    uSide: { value: 1 },
    uJump: { value: EDGE_JUMP },
    uPlane: { value: PLANE_MM },
    uFilter: { value: 0 },
    uShade: { value: SHADE },
  };
}

function aimUniforms(
  uniforms: ReturnType<typeof createUniforms>,
  camera: Camera,
) {
  const turn = turnMatrix(camera);
  const { center } = camera;
  uniforms.uCamera.value.set(camera.width, camera.height);
  uniforms.uCenter.value.set(center.x, center.y, center.z);
  uniforms.uTurn.value.copy(turn);
  uniforms.uForward.value.set(0, 0, 1).applyMatrix3(turn);
  uniforms.uFocal.value = focalLength(camera);
  uniforms.uSide.value = camera.mirrored ? 1 : -1;
}

export function rgbMeshLayer(color: Texture) {
  const placeholder = depthTexture(1, 1);
  const uniforms = createUniforms(color, placeholder.texture);
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    side: DoubleSide,
    toneMapped: false,
  });
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.position.copy(toStage({ x: 0, y: 0, z: 0 }));
  mesh.scale.setScalar(1 / pitchMm);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 3;
  let grid = placeholder;
  let size = "";
  let shown: { camera: Camera; cloud: PointCloud; filter: boolean } | undefined;

  function release() {
    shown = undefined;
    mesh.visible = false;
    if (!size) return;
    mesh.geometry.dispose();
    mesh.geometry = new BufferGeometry();
    grid.texture.dispose();
    grid = placeholder;
    uniforms.uDepth.value = placeholder.texture;
    size = "";
  }

  function resize(width: number, height: number) {
    const key = `${String(width)}x${String(height)}`;
    if (key === size) return;
    release();
    size = key;
    grid = depthTexture(width, height);
    uniforms.uDepth.value = grid.texture;
    uniforms.uSize.value.set(width, height);
    mesh.geometry = gridGeometry(width, height);
  }

  function upload(camera: Camera, cloud: PointCloud, request: MeshRequest) {
    if (!isPixelCloud(cloud)) return false;
    resize(cloud.width, cloud.height);
    aimUniforms(uniforms, camera);
    uniforms.uFilter.value = request.filter ? 1 : 0;
    fillDepthGrid(grid.data, camera, cloud, request.keep);
    grid.texture.needsUpdate = true;
    return true;
  }

  function update(request: MeshRequest) {
    const { camera, cloud, visible, filter } = request;
    if (!visible || !camera || !cloud) {
      release();
      return;
    }
    const same =
      shown?.cloud === cloud &&
      shown.camera === camera &&
      shown.filter === filter;
    if (!same) mesh.visible = upload(camera, cloud, request);
    shown = { camera, cloud, filter };
  }

  function dispose() {
    release();
    placeholder.texture.dispose();
    material.dispose();
    color.dispose();
    mesh.removeFromParent();
  }

  return { mesh, material, uniforms, update, dispose };
}
