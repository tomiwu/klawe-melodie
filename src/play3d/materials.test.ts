import { expect, it } from "vitest";
import {
  chassisMaterial,
  ebonyMaterial,
  feltMaterial,
  ivoryMaterial,
  keybedMaterial,
  trimMaterial,
} from "./materials";

it("makes warm ivory and glossy ebony", () => {
  expect(ivoryMaterial()).toMatchObject({
    roughness: 0.22,
    clearcoat: 0.35,
    envMapIntensity: 0.55,
  });
  expect(ebonyMaterial()).toMatchObject({
    roughness: 0.22,
    metalness: 0.04,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
    envMapIntensity: 0.45,
  });
});

it("makes a satin chassis, metallic trim, dark keybed and red felt", () => {
  expect(chassisMaterial().color.getHexString()).toBe("1d1f24");
  expect(trimMaterial()).toMatchObject({ metalness: 0.45, roughness: 0.3 });
  expect(keybedMaterial().color.getHexString()).toBe("0a0b0e");
  expect(feltMaterial().color.getHexString()).toBe("8b1a24");
});
