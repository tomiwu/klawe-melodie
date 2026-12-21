import {
  EqualDepth,
  Material,
  Mesh,
  MeshBasicMaterial,
  NoBlending,
  Sprite,
  type Object3D,
} from "three";

function surface(mesh: Mesh, original: Material, mask: Material) {
  const depth = mesh.clone(false);
  depth.name = "";
  depth.matrixAutoUpdate = false;
  depth.matrix.identity();
  depth.castShadow = false;
  depth.receiveShadow = false;
  depth.material = mask;
  depth.renderOrder = 1;
  mesh.add(depth);

  const order = mesh.renderOrder;
  const color = original.clone();
  color.transparent = true;
  color.depthWrite = false;
  color.depthFunc = EqualDepth;
  return (percent: number) => {
    depth.visible = percent < 100;
    color.opacity = (original.opacity * percent) / 100;
    mesh.material = depth.visible ? color : original;
    mesh.renderOrder = depth.visible ? 2 : order;
  };
}

export function handOpacity() {
  const mask = new MeshBasicMaterial({
    transparent: true,
    blending: NoBlending,
    colorWrite: false,
    depthWrite: true,
  });
  const updates: ((percent: number) => void)[] = [];
  let value = 100;
  function register(update: (percent: number) => void) {
    update(value);
    updates.push(update);
  }
  function add(root: Object3D) {
    const parts: Mesh[] = [];
    const own: ((percent: number) => void)[] = [];
    let fade = 1;
    const enlist = (update: (percent: number) => void) => {
      const scaled = (percent: number) => {
        update(percent * fade);
      };
      own.push(scaled);
      register(scaled);
    };
    root.traverse((node) => {
      if (node instanceof Mesh) parts.push(node as Mesh);
      if (node instanceof Sprite) {
        const order = node.renderOrder;
        enlist((percent) => {
          node.renderOrder = percent < 100 ? 3 : order;
        });
      }
    });
    for (const mesh of parts) {
      if (!(mesh.material instanceof Material)) continue;
      enlist(surface(mesh, mesh.material, mask));
    }
    return (next: number) => {
      const clamped = Math.min(1, Math.max(0, next));
      if (clamped === fade) return;
      fade = clamped;
      for (const update of own) update(value);
    };
  }
  function set(percent: number) {
    if (percent === value) return;
    value = percent;
    for (const update of updates) update(value);
  }
  return { add, set };
}
