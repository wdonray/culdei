import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/*
 * Screen-reader journey audit (#137). Each assertion pins a defect found
 * in the Jan 1, 2027 audit so it cannot regress silently. Axe runs on
 * every route and on the error, dialog, and dark states, not just the
 * happy-path home page.
 */

async function fillGolden(page: import("@playwright/test").Page) {
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("3,500");
  await page.getByLabel("Cash available").fill("50,000");
}

const ROUTES = [
  "/",
  "/places",
  "/places/hamburg-nj",
  "/guides",
  "/guides/monthly-budget-versus-cash-needed",
  "/guides/what-owning-cost-includes",
  "/guides/reading-a-place-page",
  "/methodology",
  "/corrections",
  "/privacy",
  "/terms",
  "/disclaimer",
  "/version",
  "/analytics",
] as const;

test("every route is axe clean with one h1, a title, and lang", async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const route of ROUTES) {
    await page.goto(route);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page).toHaveTitle(/.+/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const accessibility = await new AxeBuilder({ page }).analyze();
    expect(accessibility.violations, route).toEqual([]);
  }
});

test("404 page has its own h1 and title, not the home page's", async ({
  page,
}) => {
  const response = await page.goto("/places/nowhere-zz");
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "We do not recognize that place",
    }),
  ).toBeVisible();
  await expect(page).toHaveTitle("We do not recognize that place | Culdei");
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("dark mode (system and explicit) is axe clean on result and dialog", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  // Automatic dark must carry the same cash-chart tokens as explicit
  // dark; the marker was near-black on the dark card before the audit.
  const marker = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue("--color-cash-marker")
      .trim(),
  );
  expect(marker).toBe("#f4efe6");
  await fillGolden(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(page.locator("#verdict")).toBeVisible();
  let accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
  await page
    .getByRole("button", { name: "Adjust estimate", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("320px reflow has no sideways scroll on home, place, and result", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  for (const route of [
    "/",
    "/places",
    "/places/hamburg-nj",
    "/guides",
    "/privacy",
    "/corrections",
    "/methodology",
  ]) {
    await page.goto(route);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, route).toBeLessThanOrEqual(0);
  }
  await page.goto("/");
  const cta = page.getByRole("button", { name: "See the result", exact: true });
  const clipped = await cta.evaluate(
    (el) =>
      el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight,
  );
  expect(clipped).toBe(false);
  await fillGolden(page);
  await cta.click();
  await expect(page.locator("#verdict")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("forced-colors mode keeps focus and content visible at 320px", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.setViewportSize({ width: 320, height: 844 });
  for (const route of ["/", "/places", "/places/hamburg-nj"]) {
    await page.goto(route);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, route).toBeLessThanOrEqual(0);
    await expect(page.locator("h1")).toBeVisible();
    const accessibility = await new AxeBuilder({ page }).analyze();
    expect(accessibility.violations, route).toEqual([]);
  }
  await page.goto("/");
  // Keyboard focus must remain visible when the OS overrides colors:
  // the focused control needs a non-none outline or shadow.
  await page.keyboard.press("Tab");
  const focusVisible = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return false;
    const style = getComputedStyle(el);
    return (
      (style.outlineStyle !== "none" && style.outlineWidth !== "0px") ||
      style.boxShadow !== "none"
    );
  });
  expect(focusVisible).toBe(true);
  await fillGolden(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(page.locator("#verdict")).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("required fields say so; HOA and utilities are optional", async ({
  page,
}) => {
  await page.goto("/");
  for (const label of ["Place", "Monthly budget", "Cash available"]) {
    await expect(page.getByLabel(label)).toHaveAttribute(
      "aria-required",
      "true",
    );
  }
  await fillGolden(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Adjust estimate", exact: true })
    .click();
  await expect(page.getByLabel(/Mortgage rate/)).toHaveAttribute(
    "aria-required",
    "true",
  );
  // Blank utilities means "use our estimate", so it is optional.
  await expect(page.getByLabel(/Utilities estimate/)).not.toHaveAttribute(
    "aria-required",
    "true",
  );
  await expect(page.getByLabel(/HOA fees/)).not.toHaveAttribute(
    "aria-required",
    "true",
  );
});

test("validation error is described once and focus lands on the field", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Cash available").fill("50,000");
  await page.getByRole("button", { name: /See the result/ }).click();
  const budget = page.getByLabel("Monthly budget");
  await expect(budget).toBeFocused();
  await expect(budget).toHaveAttribute("aria-invalid", "true");
  await expect(budget).toHaveAttribute(
    "aria-describedby",
    "budget-description budget-message",
  );
  // The message is read through aria-describedby on focus; a live
  // region on top of that announced it twice.
  await expect(page.locator("#budget-message")).not.toHaveAttribute(
    "aria-live",
  );
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("dialog traps background with inert and focuses its first error", async ({
  page,
}) => {
  await page.goto("/");
  await fillGolden(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  const opener = page.getByRole("button", {
    name: "Adjust estimate",
    exact: true,
  });
  await opener.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator(".shell")).toHaveAttribute("inert", "");
  await page.getByLabel(/Mortgage rate/).fill("99");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByLabel(/Mortgage rate/)).toBeFocused();
  await expect(page.getByLabel(/Mortgage rate/)).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(page.locator(".shell")).not.toHaveAttribute("inert", "");
});

test("external links warn that they open in a new tab", async ({ page }) => {
  await page.goto("/");
  await fillGolden(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(page.locator("#verdict")).toBeVisible();
  const external = page.locator('a[target="_blank"]');
  const count = await external.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    await expect(external.nth(i)).toContainText("(opens in new tab)");
  }
});

test("breakdown table matches the chart total when utilities are included", async ({
  page,
}) => {
  await page.goto("/");
  await fillGolden(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await page.getByLabel("Include utilities in the total").check();
  const totalBar = page.locator(".total-bar");
  await expect(totalBar).toContainText("$4,012");
  await page
    .getByRole("group", { name: "Breakdown view" })
    .getByRole("button", { name: "Table" })
    .click();
  const table = page.locator("#breakdown table.data-table");
  await expect(
    table.getByRole("rowheader", { name: "Utilities (estimate)" }),
  ).toBeVisible();
  const totalRow = table.getByRole("row", { name: /Total monthly cost/ });
  await expect(totalRow).toContainText("$4,012");
});

test("nearby show-more controls the list it expands", async ({ page }) => {
  await page.goto("/");
  await fillGolden(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await page.getByRole("tab", { name: "Nearby places" }).click();
  const more = page.locator(".nearby-more");
  if ((await more.count()) === 0) test.skip();
  // One expansion button at a time, exact count and radius label.
  await expect(more).toHaveCount(1);
  await expect(more).toHaveText(
    "Show 2 more places within 50 straight-line miles",
  );
  await expect(more).toHaveAttribute("aria-controls", "nearby-list");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  const less = page.locator(".nearby-less");
  await expect(less).toHaveAttribute("aria-controls", "nearby-list");
  await expect(less).toHaveAttribute("aria-expanded", "true");
  await less.click();
  await expect(page.locator(".nearby-more")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
});

test("appearance radiogroup supports Home and End", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "Automatic" }).focus();
  await page.keyboard.press("End");
  await expect(page.getByRole("radio", { name: "Dark" })).toBeFocused();
  await expect(page.getByRole("radio", { name: "Dark" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Home");
  await expect(page.getByRole("radio", { name: "Automatic" })).toBeFocused();
});

test("place answer does not nest live regions", async ({ page }) => {
  await page.goto("/places/hamburg-nj");
  await expect(page.locator(".place-answer")).not.toHaveAttribute("aria-live");
  await page.getByLabel("Monthly budget").fill("3,500");
  await page.getByLabel("Cash available").fill("50,000");
  await page.getByRole("button", { name: "See my answer" }).click();
  await expect(page.locator("#place-answer-heading")).toBeFocused();
});
