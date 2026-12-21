import type { Page } from "@playwright/test";

export async function blockWebgl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const original: unknown = Reflect.get(
      HTMLCanvasElement.prototype,
      "getContext",
    );
    if (typeof original !== "function") return;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      writable: true,
      value: function (
        this: HTMLCanvasElement,
        type: string,
        ...rest: unknown[]
      ): unknown {
        if (/webgl/.test(type)) return null;
        return Reflect.apply(original, this, [type, ...rest]);
      },
    });
  });
}
