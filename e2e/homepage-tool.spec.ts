import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Homepage tool audit (#133): validation bounds, place
 * disambiguation, location permission, saved-input reset, and
 * unhappy storage/API paths. Empty start stays: nothing is
 * prefilled and no verdict shows before submit.
 */

async function fillMoney(
  page: import("@playwright/test").Page,
  budget = "3,500",
  cash = "50,000",
) {
  await page.getByLabel("Monthly budget").fill(budget);
  await page.getByLabel("Cash available").fill(cash);
}

test("money bounds and malformed entries error in reserved space", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const cta = page.getByRole("button", { name: "See the result", exact: true });
  const documentY = () =>
    cta.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const before = await documentY();

  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await fillMoney(page, "60,000", "2,000,000");
  await cta.click();
  await expect(page.getByText("At most $50,000 a month.")).toBeVisible();
  await expect(page.getByText("At most $1,000,000.")).toBeVisible();
  await expect(page.getByLabel("Monthly budget")).toBeFocused();
  expect(Math.abs((await documentY()) - before)).toBeLessThanOrEqual(1);

  // Malformed is not "empty": the message says what to fix.
  await page.getByLabel("Monthly budget").fill("3.5k");
  await cta.click();
  await expect(page.getByText("Use numbers only, like 3,500.")).toBeVisible();

  // Pasted money formats on blur.
  await page.getByLabel("Monthly budget").fill("$3,500.00");
  await page.getByLabel("Cash available").fill("50,000");
  await page.getByLabel("Cash available").blur();
  await expect(page.getByLabel("Monthly budget")).toHaveValue("3,500");
});

test("uncovered place and ZIP+4 handling", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("99999-1234");
  await fillMoney(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(page.getByText("That ZIP is not covered yet.")).toBeVisible();
  await expect(page.getByLabel("Place", { exact: true })).toBeFocused();

  await page.getByLabel("Place", { exact: true }).fill("07419-1234");
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();
});

test("ambiguous place names disambiguate by keyboard", async ({ page }) => {
  await page.route("**/api/places*", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        places: [
          {
            id: "springfield-il",
            name: "Springfield",
            state: "IL",
            zip: "62701",
          },
          {
            id: "springfield-mo",
            name: "Springfield",
            state: "MO",
            zip: "65806",
          },
        ],
      }),
    }),
  );
  await page.goto("/");
  const place = page.getByLabel("Place", { exact: true });
  await place.fill("Springfield");
  const listbox = page.getByRole("listbox", { name: "Covered places" });
  await expect(listbox).toBeVisible();
  await expect(place).toHaveAttribute("role", "combobox");
  await expect(place).toHaveAttribute("aria-expanded", "true");
  await expect(place).toHaveAttribute("aria-controls", "place-listbox");
  const options = page.getByRole("option");
  await expect(options).toHaveCount(2);

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);

  await place.press("ArrowDown");
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(place).toHaveAttribute(
    "aria-activedescendant",
    "place-option-0",
  );
  await place.press("End");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await place.press("Enter");
  await expect(place).toHaveValue("Springfield, MO");
  await expect(place).toHaveAttribute("aria-expanded", "false");
  await expect(listbox).toBeHidden();

  // Escape closes without choosing.
  await place.fill("Springfield");
  await expect(listbox).toBeVisible();
  await place.press("Escape");
  await expect(listbox).toBeHidden();
  await expect(place).toHaveValue("Springfield");

  // Submitting the ambiguous name opens the choice, never guesses.
  await fillMoney(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(page.getByText("Choose which Springfield.")).toBeVisible();
  await expect(listbox).toBeVisible();
  await options.nth(0).click();
  await expect(place).toHaveValue("Springfield, IL");
});

test("location is requested only on button press and never saved", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { locationCalls: number };
    w.locationCalls = 0;
    Object.defineProperty(navigator, "geolocation", {
      value: {
        getCurrentPosition: (success: PositionCallback) => {
          w.locationCalls++;
          success({
            coords: { latitude: 41.152345, longitude: -74.577777 },
          } as GeolocationPosition);
        },
      },
    });
  });
  await page.goto("/");
  expect(
    await page.evaluate(
      () => (window as unknown as { locationCalls: number }).locationCalls,
    ),
  ).toBe(0);

  await page.getByRole("button", { name: "Use my location" }).click();
  await expect(page.getByLabel("Place", { exact: true })).toHaveValue(
    "Hamburg, NJ",
  );
  await expect(
    page.getByText("Nearest covered place: Hamburg, NJ."),
  ).toBeVisible();

  await fillMoney(page);
  await page.getByRole("button", { name: /See the result/ }).click();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();
  const saved = await page.evaluate(() =>
    localStorage.getItem("culdei-inputs"),
  );
  expect(saved).toContain("Hamburg, NJ");
  expect(saved).not.toContain("41.15");
  expect(saved).not.toContain("lat");
});

test("location denial keeps typing as the next step", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", {
      value: {
        getCurrentPosition: (
          _success: PositionCallback,
          error: PositionErrorCallback,
        ) => error({ code: 1 } as GeolocationPositionError),
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Use my location" }).click();
  await expect(
    page.getByText("Location is off. Type your place instead."),
  ).toBeVisible();
  await expect(page.getByLabel("Place", { exact: true })).toHaveValue("");
});

test("clear saved numbers resets storage and screen", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await fillMoney(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Clear saved numbers" })
    .first()
    .click();
  await expect(page.getByLabel("Place", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Monthly budget")).toHaveValue("");
  await expect(page.getByLabel("Cash available")).toHaveValue("");
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeHidden();
  await expect(page.getByText("No preview yet")).toBeAttached();
  await expect(page.getByText("Saved numbers cleared.")).toBeVisible();
  await expect(page.getByLabel("Place", { exact: true })).toBeFocused();
  expect(
    await page.evaluate(() => localStorage.getItem("culdei-inputs")),
  ).toBeNull();
});

test("blocked storage still calculates and reports saving once", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "culdei-inputs") throw new Error("blocked");
      return original.call(this, key, value);
    };
  });
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await fillMoney(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();
  await expect(
    page.getByText("This browser could not save your numbers."),
  ).toBeVisible();
});

test("place check failure is not reported as uncovered", async ({ page }) => {
  await page.route("**/api/places*", (route) =>
    route.fulfill({ status: 500, body: "failed" }),
  );
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Phoenix, AZ");
  await fillMoney(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(
    page.getByText("We could not check that place. Try again."),
  ).toBeVisible();
});

test("restored uncovered place shows error without stealing focus", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "culdei-inputs",
      JSON.stringify({ place: "Nowhere, ZZ", budget: "3,500", cash: "50,000" }),
    );
  });
  await page.goto("/");
  await expect(page.getByText("That place is not covered yet.")).toBeVisible();
  const focusedId = await page.evaluate(() => document.activeElement?.id ?? "");
  expect(focusedId).not.toBe("place");
  // The privacy-row clear control works even without a result.
  await page.getByRole("button", { name: "Clear saved numbers" }).click();
  await expect(page.getByLabel("Place", { exact: true })).toHaveValue("");
});

test("keyboard flow reaches submit and focuses the verdict", async ({
  page,
}) => {
  await page.goto("/");
  const place = page.getByLabel("Place", { exact: true });
  await place.focus();
  await place.pressSequentially("Hamburg, NJ");
  await place.press("Escape");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Use my location" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Monthly budget")).toBeFocused();
  await page.keyboard.type("3500");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Cash available")).toBeFocused();
  await page.keyboard.type("50000");
  // Privacy link, then the CTA.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const cta = page.getByRole("button", { name: /See the result/ });
  await expect(cta).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();
  await expect(page.locator("#verdict-heading")).toBeFocused();
});

test("ZIP choice is alphabetical, attributed, and not preselected", async ({
  page,
}) => {
  await page.route("**/api/places*", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        places: [
          { id: "lafayette-la", name: "Lafayette", state: "LA", zip: "70506" },
          { id: "scott-la", name: "Scott", state: "LA", zip: "70506" },
        ],
        total: 2,
        resolution: "ambiguous",
        attribution:
          "ZIP matching uses Census 2020 ZCTA relationship files. ZCTAs approximate ZIP areas and are not USPS ZIPs. Derived matching is by Culdei and is not endorsed or certified by the Census Bureau.",
      }),
    }),
  );
  await page.goto("/");
  const place = page.getByLabel("Place", { exact: true });
  await place.fill("70506");
  const options = page.getByRole("option");
  await expect(options).toHaveCount(2);
  await expect(options.nth(0)).toContainText("Lafayette, LA");
  await expect(options.nth(1)).toContainText("Scott, LA");
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "false");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "false");
  await expect(page.getByText(/not USPS ZIPs/)).toBeVisible();
  await place.press("ArrowDown");
  await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
  await place.press("Enter");
  await expect(place).toHaveValue("Lafayette, LA");
});

test("favicon and manifest links ship on the homepage", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.locator('link[rel="icon"][href="/favicon.svg"]'),
  ).toHaveCount(1);
  await expect(
    page.locator('link[rel="icon"][href="/favicon.ico"]'),
  ).toHaveCount(1);
  await expect(
    page.locator('link[rel="apple-touch-icon"][href="/apple-touch-icon.png"]'),
  ).toHaveCount(1);
  await expect(
    page.locator('link[rel="manifest"][href="/site.webmanifest"]'),
  ).toHaveCount(1);
  const icon = await page.request.get("/favicon.svg");
  expect(icon.status()).toBe(200);
});
