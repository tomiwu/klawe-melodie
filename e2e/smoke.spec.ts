import { expect, test } from "@playwright/test";

// PRD 4.2 colours as the browser reports them.
const EXPECTED = [
  { midi: "60", rgb: "rgb(229, 57, 53)" },
  { midi: "62", rgb: "rgb(251, 140, 0)" },
  { midi: "64", rgb: "rgb(253, 216, 53)" },
  { midi: "65", rgb: "rgb(67, 160, 71)" },
  { midi: "67", rgb: "rgb(41, 182, 246)" },
  { midi: "69", rgb: "rgb(57, 73, 171)" },
  { midi: "71", rgb: "rgb(142, 36, 170)" },
];

test("shows the heading and seven coloured squares", async ({ page }) => {
  await page.goto("./");
  await expect(page).toHaveTitle("Klawe Melodie");
  await expect(
    page.getByRole("heading", { name: "Klawe Melodie" }),
  ).toBeVisible();
  const squares = page.locator(".square");
  await expect(squares).toHaveCount(7);
  for (const [index, expected] of EXPECTED.entries()) {
    const square = squares.nth(index);
    await expect(square).toHaveAttribute("data-midi", expected.midi);
    await expect(square).toHaveCSS("background-color", expected.rgb);
  }
});
