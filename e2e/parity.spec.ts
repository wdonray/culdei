import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/* MVP parity (#232-#234): version page, honest analytics, refresh prompt. */

test("/version shows the current version and release history", async ({
  page,
}) => {
  const response = await page.goto("/version");
  expect(response?.status()).toBe(200);
  await expect(page.locator("h1")).toHaveText(/^Culdei v\d+\.\d+\.\d+$/);
  await expect(
    page.getByRole("heading", { name: "Release history" }),
  ).toBeVisible();
  await expect(page.getByText("Current", { exact: true })).toBeVisible();
  const robots = await page
    .locator('meta[name="robots"]')
    .getAttribute("content");
  expect(robots).toContain("noindex");
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("/analytics is honest when totals are unavailable", async ({ page }) => {
  await page.goto("/analytics");
  await expect(page.locator("h1")).toHaveText(
    "What Culdei counts, in the open",
  );
  await expect(page.getByText("No counts to show yet")).toBeVisible();
  await expect(page.getByText(/Unique visitors are not counted/)).toBeVisible();
  await expect(
    page.getByText(/Do Not Track and Global Privacy Control are honored/),
  ).toBeVisible();
  const robots = await page
    .locator('meta[name="robots"]')
    .getAttribute("content");
  expect(robots).toContain("noindex");
  // Range switching keeps the honest state and pressed state truthful.
  const week = page.getByRole("button", { name: "Last 7 days" });
  await week.click();
  await expect(week).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("No counts to show yet")).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("/api/version is no-store and /api/analytics-summary is aggregate-only", async ({
  request,
}) => {
  const version = await request.get("/api/version");
  expect(version.status()).toBe(200);
  expect(version.headers()["cache-control"]).toContain("no-store");
  const versionBody = (await version.json()) as { version?: string };
  expect(versionBody.version).toMatch(/^\d+\.\d+\.\d+$/);

  const summary = await request.get("/api/analytics-summary");
  expect(summary.status()).toBe(200);
  const summaryBody = (await summary.json()) as {
    status?: string;
    ranges?: Record<string, unknown>;
  };
  expect(["unavailable", "collecting"]).toContain(summaryBody.status);
  if (summaryBody.status === "unavailable") {
    expect(Object.values(summaryBody.ranges ?? {})).toEqual([null, null, null]);
  }
});

test("refresh prompt offers, never forces, and Later preserves inputs", async ({
  page,
}) => {
  await page.route("**/api/version", (route) =>
    route.fulfill({
      contentType: "application/json",
      headers: { "cache-control": "private, no-store" },
      body: JSON.stringify({ version: "99.0.0", releaseDate: "2027-01-03" }),
    }),
  );
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("3,500");
  const prompt = page.getByRole("status").filter({
    hasText: "A new version of Culdei is available.",
  });
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole("button", { name: "Refresh" })).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
  await prompt.getByRole("button", { name: "Later" }).click();
  await expect(prompt).toBeHidden();
  await expect(page.getByLabel("Place", { exact: true })).toHaveValue(
    "Hamburg, NJ",
  );
  await expect(page.getByLabel("Monthly budget")).toHaveValue("3,500");
});

test("no prompt when the deployed version matches", async ({ page }) => {
  await page.goto("/");
  await page.waitForTimeout(750);
  await expect(
    page.getByText("A new version of Culdei is available."),
  ).toHaveCount(0);
});

test("footer links reach version and analytics", async ({ page }) => {
  await page.goto("/");
  await page
    .locator(".footer-links")
    .getByRole("link", { name: "Version" })
    .click();
  await expect(page).toHaveURL(/\/version$/);
  await page
    .locator(".footer-links")
    .getByRole("link", { name: "Analytics" })
    .click();
  await expect(page).toHaveURL(/\/analytics$/);
});

test("/sentry-test button is armed only with confirm and throws named error", async ({
  page,
}) => {
  await page.goto("/sentry-test");
  await expect(
    page.getByRole("button", { name: "Throw test error" }),
  ).toHaveCount(0);
  await page.goto("/sentry-test?confirm=1");
  const button = page.getByRole("button", { name: "Throw test error" });
  await expect(button).toBeVisible();
  const errorPromise = page.waitForEvent("pageerror");
  await button.click();
  const error = await errorPromise;
  expect(error.message).toContain("CuldeiSentryTestError");
});
