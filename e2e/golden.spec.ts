import { expect, test } from "@playwright/test";

// Golden integration (#140): sample mode is pinned in
// playwright.config.ts, so displayed Hamburg numbers are exact.
test("displayed Hamburg sample golden and form spacing", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("3,500");
  await page.getByLabel("Cash available").fill("50,000");
  await page.getByRole("button", { name: "See the result" }).click();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();
  await expect(page.locator(".summary-tile strong").first()).toHaveText(
    "$3,727/mo",
  );
  await expect(page.locator(".summary-tile").nth(1)).toContainText(
    "$35,108 needed",
  );
  await expect(page.getByText("Result ready below.")).toBeVisible();
  await expect(
    page.getByText(/Sample data\. Matches your result/),
  ).toBeAttached();

  // Donray spacing feedback: privacy grouped with inputs, clear
  // separated from the CTA, one-line status reserve.
  const geometry = await page.evaluate(() => {
    const rect = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect();
    const cash = rect("#cash");
    const privacy = rect(".privacy-row");
    const clear = rect(".clear-saved-button");
    const cta = rect(".primary-button");
    const status = rect(".status-line");
    const card = rect(".tool-card");
    return {
      inputToPrivacy: privacy.top - cash.bottom,
      clearToCta: cta.top - clear.bottom,
      statusHeight: status.height,
      statusToCardBottom: card.bottom - status.bottom,
      ctaTop: cta.top + window.scrollY,
    };
  });
  // Reserved 21px message line + 6px margin + 8px group gap.
  expect(geometry.inputToPrivacy).toBeGreaterThanOrEqual(33);
  expect(geometry.inputToPrivacy).toBeLessThanOrEqual(37);
  expect(geometry.clearToCta).toBeGreaterThanOrEqual(
    (page.viewportSize()?.width ?? 0) <= 640 ? 8 : 18,
  );
  expect(geometry.statusHeight).toBeLessThanOrEqual(22);
  expect(geometry.statusToCardBottom).toBeLessThanOrEqual(28);

  // Clearing saved numbers must not change the reserved privacy
  // row height (clear slot is reserved whether present or not).
  const privacyHeight = await page.evaluate(
    () =>
      document.querySelector(".privacy-row")!.getBoundingClientRect().height,
  );
  await page
    .getByRole("button", { name: "Clear saved numbers" })
    .first()
    .click();
  const privacyHeightAfter = await page.evaluate(
    () =>
      document.querySelector(".privacy-row")!.getBoundingClientRect().height,
  );
  expect(Math.abs(privacyHeightAfter - privacyHeight)).toBeLessThanOrEqual(1);
});

test("print shows panels and nearby rows, hides controls, forces light", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("culdei-appearance", "dark");
  });
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("3,500");
  await page.getByLabel("Cash available").fill("50,000");
  await page.getByRole("button", { name: "See the result" }).click();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();
  await page.emulateMedia({ media: "print" });
  for (const id of [
    "#panel-breakdown",
    "#panel-cash-needed",
    "#panel-places",
    "#panel-sources",
  ]) {
    await expect(page.locator(id)).toBeVisible();
  }
  // Collapsed nearby rows print; expansion controls do not.
  await expect(page.locator(".nearby-card.is-collapsed").first()).toBeVisible();
  await expect(page.locator(".nearby-more")).toBeHidden();
  await expect(page.locator(".summary-tiles")).toBeHidden();
  await expect(page.locator(".utilities-toggle")).toBeHidden();
  const ink = await page.evaluate(() => getComputedStyle(document.body).color);
  expect(ink).toBe("rgb(23, 32, 28)");
});
