import { MeshPhysicalMaterial, MeshStandardMaterial } from "three";

export function ivoryMaterial(): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: "#f7f5f0",
    roughness: 0.22,
    clearcoat: 0.35,
    clearcoatRoughness: 0.18,
    envMapIntensity: 0.55,
  });
}

export function ebonyMaterial(): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: "#111216",
    roughness: 0.22,
    metalness: 0.04,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
    envMapIntensity: 0.45,
  });
}

export function chassisMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: "#1d1f24",
    roughness: 0.38,
    metalness: 0.08,
  });
}

export function trimMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: "#2c3038",
    roughness: 0.3,
    metalness: 0.45,
  });
}

export function keybedMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: "#0a0b0e", roughness: 0.95 });
}

export function feltMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: "#8b1a24", roughness: 0.95 });
}
