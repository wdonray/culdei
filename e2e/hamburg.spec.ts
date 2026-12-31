import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("Hamburg sample verdict is visible and accessible", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: "See if a place fits your monthly budget and cash.",
    }),
  ).toBeVisible();
  await expect(page.getByText("Stretch", { exact: true })).toBeVisible();
  await expect(page.getByText("Hamburg, NJ")).toBeVisible();
  await expect(page.getByText("Nearby lower-cost areas")).toBeVisible();
  await expect(page.getByLabel("Monthly budget")).toHaveValue("3,500");

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("invalid budget shows one-line error without losing result", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Monthly budget").fill("abc");
  await page.getByRole("button", { name: "Check fit" }).click();
  await expect(page.getByText("Enter at least $100 per month.")).toBeVisible();
  await expect(page.getByText("Hamburg, NJ")).toBeVisible();
});

test("unknown place and API failure are handled plainly", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Place").fill("Nowhere, ZZ");
  await page.getByRole("button", { name: "Check fit" }).click();
  await expect(
    page.getByText("Try Hamburg, NJ or 07419 for this slice."),
  ).toBeVisible();

  await page.route("**/api/calculate", (route) =>
    route.fulfill({ status: 500, body: "failed" }),
  );
  await page.getByLabel("Place").fill("Hamburg, NJ");
  await page.getByRole("button", { name: "Check fit" }).click();
  await expect(
    page.getByText("We could not update the result. Try again."),
  ).toBeVisible();
});

test("appearance toggle persists and budget stays local", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Appearance").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");
  await page.getByLabel("Monthly budget").fill("4000");
  await page.getByRole("button", { name: "Check fit" }).click();
  await expect(
    page.getByText("Result updated. Budget and cash stay on this device."),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Monthly budget")).toHaveValue("4000");
  await expect(page.getByLabel("Appearance")).toHaveValue("dark");
});
