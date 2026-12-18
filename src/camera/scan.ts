import { detectTags } from "./aruco";
import { detectKeyboard } from "./detect";
import type { Image } from "./stickers";

export function scanKeyboard(image: Image) {
  const { width, height, data } = image;
  const gray = new Uint8Array(width * height);
  let i = 0;
  for (let row = 0; row < gray.length; row += width) {
    for (let x = width - 1; x >= 0; x--, i += 4) {
      gray[row + x] =
        (77 * Number(data[i]) +
          150 * Number(data[i + 1]) +
          29 * Number(data[i + 2])) >>
        8;
    }
  }
  return { ...detectKeyboard(image), tags: detectTags(gray, width, height) };
}
