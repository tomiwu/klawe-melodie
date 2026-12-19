import { MeshPhysicalMaterial, MeshStandardMaterial } from "three";

export function ivoryMaterial(): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: "#f7f4ec",
    roughness: 0.28,
    clearcoat: 0.22,
    clearcoatRoughness: 0.25,
    envMapIntensity: 0.3,
  });
}

export function ebonyMaterial(): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: "#121318",
    roughness: 0.42,
    metalness: 0.02,
    clearcoat: 0.14,
    clearcoatRoughness: 0.35,
    envMapIntensity: 0.14,
  });
}

export function chassisMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: "#15171d",
    roughness: 0.36,
    metalness: 0.06,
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
  return new MeshStandardMaterial({ color: "#8f1822", roughness: 0.92 });
}
