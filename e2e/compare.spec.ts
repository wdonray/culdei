import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Compare places (#143): user order, no winner, amounts never in
// the URL, sample labels per column, stacked at 390px.
async function revealResult(page: Page) {
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("3,500");
  await page.getByLabel("Cash available").fill("50,000");
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();
}

test("compare from nearby keeps order, labels sample, hides amounts", async ({
  page,
}) => {
  await revealResult(page);
  const compare = page.locator("#compare-places");
  await expect(
    compare.getByRole("heading", { name: "Compare places" }),
  ).toBeVisible();
  await expect(
    compare.getByRole("heading", { name: "Hamburg, NJ" }),
  ).toBeVisible();
  await expect(compare.getByText("Sample data").first()).toBeVisible();

  await page.getByRole("tab", { name: "Nearby places" }).click();
  const allentownRow = page
    .locator(".nearby-card", { hasText: "Allentown, PA" })
    .first();
  const nearbyCost = await allentownRow.locator(".nearby-cost").innerText();
  await page
    .getByRole("button", { name: "Add Allentown, PA to comparison" })
    .click();

  const allentownCard = compare.locator(".compare-card", {
    hasText: "Allentown, PA",
  });
  await expect(allentownCard).toBeVisible();
  // Compare monthly equals the nearby/single-place figure.
  await expect(allentownCard).toContainText(
    nearbyCost.replace("/month", "/mo"),
  );
  await expect(allentownCard).toContainText("Sample data");
  await expect(allentownCard).toContainText("Typical modeled price");
  await expect(allentownCard).toContainText("Utilities, not in total");

  // User order: Hamburg first, Allentown second, nothing sorted.
  const headings = await compare.locator(".compare-card h3").allInnerTexts();
  expect(headings).toEqual(["Hamburg, NJ", "Allentown, PA"]);

  // No winner language anywhere in the comparison.
  const compareText = (await compare.innerText()).toLowerCase();
  for (const banned of ["cheapest", "best place", "ranked", "winner:"]) {
    expect(compareText).not.toContain(banned);
  }
  expect(compareText).toContain("no ranking and no winner");

  // Entered amounts never reach the URL.
  expect(page.url()).not.toContain("3500");
  expect(page.url()).not.toContain("50000");
  expect(page.url()).not.toContain("3,500");

  // Stored compare list holds places only.
  const stored = await page.evaluate(() =>
    localStorage.getItem("culdei-compare-places"),
  );
  expect(stored).toContain("allentown-pa");
  expect(stored).not.toContain("3500");
  expect(stored).not.toContain("50000");

  const axe = await new AxeBuilder({ page })
    .include("#compare-places")
    .analyze();
  expect(axe.violations).toEqual([]);
});

test("add third by keyboard, full state, remove, and clear", async ({
  page,
}) => {
  await revealResult(page);
  const compare = page.locator("#compare-places");
  const field = compare.getByLabel("Add a place");
  await field.fill("Allentown");
  await field.press("ArrowDown");
  await field.press("Enter");
  await compare.getByRole("button", { name: "Add place" }).click();
  await expect(
    compare.getByRole("heading", { name: "Allentown, PA" }),
  ).toBeVisible();

  await compare.getByLabel("Add a place").fill("Sussex, NJ");
  await compare.getByRole("button", { name: "Add place" }).click();
  await expect(
    compare.getByRole("heading", { name: "Sussex, NJ" }),
  ).toBeVisible();
  await expect(
    compare.getByText(/Comparing 3 places\. Change or remove/),
  ).toBeVisible();
  expect(await compare.locator(".compare-card h3").allInnerTexts()).toEqual([
    "Hamburg, NJ",
    "Allentown, PA",
    "Sussex, NJ",
  ]);

  // Duplicate and swap: change Sussex to Bethlehem, order kept.
  await compare
    .locator(".compare-card", { hasText: "Sussex, NJ" })
    .getByRole("button", { name: "Change place" })
    .click();
  await compare.getByLabel("Change place").fill("Bethlehem, PA");
  await compare.getByRole("button", { name: "Use this place" }).click();
  await expect(
    compare.getByRole("heading", { name: "Bethlehem, PA" }),
  ).toBeVisible();
  expect(await compare.locator(".compare-card h3").allInnerTexts()).toEqual([
    "Hamburg, NJ",
    "Allentown, PA",
    "Bethlehem, PA",
  ]);

  await compare
    .getByRole("button", {
      name: "Remove Bethlehem, PA from comparison",
    })
    .click();
  await expect(
    compare.getByRole("heading", { name: "Bethlehem, PA" }),
  ).toBeHidden();

  await compare.getByRole("button", { name: "Clear comparison" }).click();
  expect(await compare.locator(".compare-card h3").allInnerTexts()).toEqual([
    "Hamburg, NJ",
  ]);

  // Uncovered ZIP is honest, never a silent nearest guess.
  await compare.getByLabel("Add a place").fill("70506");
  await compare.getByRole("button", { name: "Add place" }).click();
  await expect(compare.getByText("That ZIP is not covered yet.")).toBeVisible();
});

test("compare stacks at 390px with no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await revealResult(page);
  const compare = page.locator("#compare-places");
  await compare.getByLabel("Add a place").fill("Allentown, PA");
  await compare.getByRole("button", { name: "Add place" }).click();
  await expect(
    compare.getByRole("heading", { name: "Allentown, PA" }),
  ).toBeVisible();
  const cards = compare.locator(".compare-card");
  const first = await cards.nth(0).boundingBox();
  const second = await cards.nth(1).boundingBox();
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  expect(second!.y).toBeGreaterThan(first!.y + first!.height - 1);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
