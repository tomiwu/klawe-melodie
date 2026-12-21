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
    roughness: 0.28,
    clearcoat: 0.22,
    envMapIntensity: 0.3,
  });
  expect(ebonyMaterial()).toMatchObject({
    roughness: 0.42,
    metalness: 0.02,
    clearcoat: 0.14,
    clearcoatRoughness: 0.35,
    envMapIntensity: 0.14,
  });
});

it("makes a satin chassis, metallic trim, dark keybed and red felt", () => {
  expect(chassisMaterial().color.getHexString()).toBe("15171d");
  expect(trimMaterial()).toMatchObject({ metalness: 0.45, roughness: 0.3 });
  expect(keybedMaterial().color.getHexString()).toBe("0a0b0e");
  expect(feltMaterial().color.getHexString()).toBe("8f1822");
});
