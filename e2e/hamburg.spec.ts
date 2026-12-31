import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator } from "@playwright/test";

async function documentY(locator: Locator): Promise<number> {
  return locator.evaluate(
    (el) => el.getBoundingClientRect().top + window.scrollY,
  );
}

test("Hamburg sample verdict is visible and accessible", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: "Can you actually afford to live there?",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "A stretch, not out of reach." }),
  ).toBeVisible();
  await expect(page.getByText(/Hamburg, NJ · 07419/)).toBeVisible();
  await expect(page.getByText("Monthly fit")).toBeVisible();
  await expect(page.getByText("Cash readiness")).toBeVisible();
  await expect(page.getByText("Paid through the lender")).toBeVisible();
  await expect(page.getByText("Other costs of owning")).toBeVisible();
  await expect(page.getByText("Total monthly cost")).toBeVisible();
  await expect(page.getByText("Cash needed before you move in")).toBeVisible();
  await expect(page.getByText("Nearby places that cost less")).toBeVisible();
  await expect(page.getByText("Move context")).toBeVisible();
  await expect(page.getByLabel("Monthly budget")).toHaveValue("3,500");
  await expect(page.getByLabel("Cash available")).toHaveValue("50,000");
  await expect(
    page.getByText(/sent to Culdei only to calculate/),
  ).toBeVisible();

  const rootSize = await page.evaluate(
    () => getComputedStyle(document.documentElement).fontSize,
  );
  expect(rootSize).toBe("16px");

  const noSidewaysScroll = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(noSidewaysScroll).toBe(true);

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("invalid budget shows one-line error without layout shift or losing result", async ({
  page,
}) => {
  await page.goto("/");
  const cta = page.getByRole("button", {
    name: "See the result for Hamburg",
  });
  const before = await documentY(cta);
  await page.getByLabel("Monthly budget").fill("abc");
  await cta.click();
  await expect(page.getByText("Enter at least $100 per month.")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "A stretch, not out of reach." }),
  ).toBeVisible();
  expect(await documentY(cta)).toBe(before);
});

test("unknown place and API failure are handled plainly", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Nowhere, ZZ");
  await page
    .getByRole("button", { name: "See the result for Nowhere" })
    .click();
  await expect(
    page.getByText("Try Hamburg, NJ or 07419 for this slice."),
  ).toBeVisible();

  await page.route("**/api/calculate", (route) =>
    route.fulfill({ status: 500, body: "failed" }),
  );
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page
    .getByRole("button", { name: "See the result for Hamburg" })
    .click();
  await expect(
    page.getByText("We could not update the result. Try again."),
  ).toBeVisible();
});

test("assumptions drawer overlays, cancels, and recalculates on Done", async ({
  page,
}) => {
  await page.goto("/");
  const opener = page.getByRole("button", {
    name: "Assumptions you can edit",
  });
  await opener.scrollIntoViewIfNeeded();
  const before = await documentY(opener);
  await opener.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await documentY(opener)).toBe(before);
  await page.getByLabel("Mortgage rate estimate").fill("6.00");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await opener.click();
  await expect(page.getByLabel("Mortgage rate estimate")).toHaveValue("7.21");
  await page.getByLabel("Mortgage rate estimate").fill("6.00");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText(/Result updated/)).toBeVisible();
});

test("appearance segmented toggle persists and budget stays local", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");
  await page.getByLabel("Monthly budget").fill("4000");
  await page
    .getByRole("button", { name: "See the result for Hamburg" })
    .click();
  await expect(page.getByText(/Result updated/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Monthly budget")).toHaveValue("4000");
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");
  await expect(page.getByRole("radio", { name: "Dark" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
});

test("tampered localStorage is rejected", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "culdei-inputs",
      JSON.stringify({ place: 42, budget: "x", cash: null }),
    );
    localStorage.setItem("culdei-appearance", "sepia");
  });
  await page.goto("/");
  await expect(page.getByLabel("Monthly budget")).toHaveValue("3,500");
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-appearance",
    "sepia",
  );
});
