import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

async function fillGolden(page: import("@playwright/test").Page) {
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("3,500");
  await page.getByLabel("Cash available").fill("50,000");
}

test("Hamburg place page is gated, labeled, and private in metadata", async ({
  page,
}) => {
  await page.goto("/places/hamburg-nj");
  await expect(
    page.getByRole("heading", { name: "Can I afford Hamburg, NJ?" }),
  ).toBeVisible();
  await expect(page.getByText(/stays out of search results/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /modeled (median )?price/i }),
  ).toBeVisible();
  await expect(page.getByText(/Example cost:/)).toBeVisible();
  await expect(page.getByText(/Example uses \$50,000 cash/)).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: "Check a place" }),
  ).toBeVisible();
  await expect(page.getByText("Nearby places by monthly cost")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Browse homes on Homes.com" }),
  ).toHaveAttribute("href", "https://www.homes.com/");
  await expect(
    page.getByRole("link", { name: "Realtor.com home page" }),
  ).toHaveAttribute("href", "https://www.realtor.com/");
  await expect(
    page.getByText(/a Move Network home page\. Culdei is not affiliated/),
  ).toBeVisible();
  await expect(page.getByText("Income margin of error: high")).toHaveCount(0);
  await expect(page.getByText(/mi from Hamburg/).first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copy place summary" }),
  ).toBeVisible();
  await expect(page.getByText(/Save \$/).first()).toBeVisible();
  // Embedded check answers on the place page itself. Budget and cash
  // start empty (#187); entering the golden numbers repeats the
  // headline monthly cost.
  const headlineMonthly = await page
    .locator(".place-lede strong")
    .first()
    .innerText();
  await expect(page.getByLabel("Monthly budget")).toHaveValue("");
  await expect(page.getByLabel("Monthly budget")).toHaveAttribute(
    "placeholder",
    "Example: 3,500",
  );
  await expect(page.getByLabel("Cash available")).toHaveValue("");
  await expect(page.getByLabel("Cash available")).toHaveAttribute(
    "placeholder",
    "Example: 50,000",
  );
  await page.getByLabel("Monthly budget").fill("3,500");
  await page.getByLabel("Cash available").fill("50,000");
  await page.getByRole("button", { name: "See my answer" }).click();
  await expect(page.locator(".place-answer")).toContainText("budget");
  await expect(page.locator(".place-answer")).toContainText(headlineMonthly);
  await expect(
    page.getByRole("link", { name: /See the full breakdown/ }),
  ).toBeVisible();

  await expect(page).toHaveTitle("Can I afford Hamburg, NJ? | Culdei");
  const canonical = page.locator('link[rel="canonical"]');
  await expect(canonical).toHaveAttribute(
    "href",
    "https://culdei.com/places/hamburg-nj",
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, follow",
  );
  const metaText = await page.evaluate(() =>
    [...document.querySelectorAll("meta")]
      .map((meta) => meta.getAttribute("content") ?? "")
      .join(" "),
  );
  expect(metaText).not.toContain("3,500");
  expect(metaText).not.toContain("50,000");
  expect(metaText).toContain("Hamburg, NJ");

  const noSidewaysScroll = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(noSidewaysScroll).toBe(true);
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});

test("unknown place and guide return a helpful 404", async ({ page }) => {
  const placeResponse = await page.goto("/places/nowhere-zz");
  expect(placeResponse?.status()).toBe(404);
  await expect(page.getByText("We do not recognize that place")).toBeVisible();
  await expect(page.getByRole("link", { name: "Browse places" })).toBeVisible();

  const guideResponse = await page.goto("/guides/nope");
  expect(guideResponse?.status()).toBe(404);
  await expect(page.getByText("We do not recognize that guide")).toBeVisible();
});

test("trust and guide pages render with canonical metadata and axe clean", async ({
  page,
}) => {
  for (const [path, heading] of [
    ["/methodology", "How Culdei estimates cost"],
    ["/corrections", "What changed, and when"],
    ["/privacy", "Your money numbers stay yours"],
    ["/terms", "Terms of use"],
    ["/disclaimer", "Estimates, not offers"],
    ["/guides", "Understand the monthly cost and cash needed"],
    [
      "/guides/monthly-budget-versus-cash-needed",
      "Monthly budget versus cash needed to buy",
    ],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://culdei.com${path}`,
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      path.startsWith("/guides") ? "noindex, follow" : "index, follow",
    );
  }
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
  await expect(page.getByText("Try it with your numbers.")).toBeVisible();
  // Trust pill tabs and guide cards carry their design meta.
  await page.goto("/methodology");
  await expect(page.locator(".trust-tab.is-active")).toHaveText(/Methodology/);
  // Trust tabs form balanced rows; no single tab orphans onto its own row.
  const tabRows = await page.locator(".trust-tab").evaluateAll((tabs) => {
    const rows = new Map<number, number>();
    for (const tab of tabs) {
      const top = Math.round(tab.getBoundingClientRect().top);
      rows.set(top, (rows.get(top) ?? 0) + 1);
    }
    return [...rows.values()];
  });
  expect(tabRows.reduce((sum, count) => sum + count, 0)).toBe(5);
  expect(Math.min(...tabRows)).toBeGreaterThanOrEqual(2);
  expect(Math.max(...tabRows) - Math.min(...tabRows)).toBeLessThanOrEqual(1);
  await page.goto("/guides");
  await expect(page.getByText("2 min read")).toHaveCount(3);
});

test("sitemap excludes the sample place and robots shields the API", async ({
  request,
}) => {
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.ok()).toBe(true);
  const sitemapText = await sitemap.text();
  expect(sitemapText).toContain("https://culdei.com/methodology");
  expect(sitemapText).toContain("https://culdei.com/guides");
  expect(sitemapText).not.toContain("/places/");

  const robots = await request.get("/robots.txt");
  expect(robots.ok()).toBe(true);
  const robotsText = await robots.text();
  expect(robotsText).toContain("Disallow: /api/");
  expect(robotsText).toContain("Sitemap: https://culdei.com/sitemap.xml");
});

test("chart and table views carry the same numbers", async ({ page }) => {
  await page.goto("/");
  await fillGolden(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  const breakdown = page.locator("#breakdown");
  await breakdown.getByRole("button", { name: "Table" }).click();
  await expect(breakdown.locator("table.data-table")).toBeVisible();
  await expect(breakdown.getByText("Principal and interest")).toBeVisible();
  await expect(
    breakdown.getByRole("rowheader", { name: "Total monthly cost" }),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Cash needed" }).click();
  await page
    .getByRole("group", { name: "Cash view" })
    .getByRole("button", { name: "Table" })
    .click();
  const cashTable = page.locator("table.data-table").nth(1);
  await expect(cashTable).toBeVisible();
  await expect(
    cashTable.getByRole("rowheader", { name: "Down payment" }),
  ).toBeVisible();
  await expect(
    cashTable.getByRole("rowheader", { name: "You have" }),
  ).toBeVisible();
});

test("skip link, print, and reduced motion behave", async ({ page }) => {
  await page.goto("/methodology");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to main content" }),
  ).toBeFocused();

  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".site-header")).toBeHidden();
  await expect(page.locator(".site-footer")).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "How Culdei estimates cost" }),
  ).toBeVisible();

  await page.emulateMedia({ media: "screen", reducedMotion: "reduce" });
  const transition = await page.evaluate(() => {
    const el = document.querySelector(".primary-link");
    return el ? getComputedStyle(el).transitionDuration : "";
  });
  expect(["0s", "0.00001s", "1e-05s"]).toContain(transition);
});

test("public pages cache and private calculation does not", async ({
  request,
}) => {
  const place = await request.get("/places/hamburg-nj");
  expect(place.headers()["cache-control"] ?? "").toContain("public");

  for (const path of ["/", "/privacy", "/methodology", "/terms"]) {
    const page = await request.get(path);
    expect(page.headers()["cache-control"] ?? "").toContain("public");
    expect(page.headers()["cache-control"] ?? "").toContain(
      "stale-while-revalidate",
    );
  }

  const calculate = await request.post("/api/calculate", {
    data: {
      placeId: "hamburg-nj",
      monthlyBudgetCents: 350_000,
      cashCents: 5_000_000,
      rateBps: 721,
      utilitiesCents: 28_500,
      hoaCents: null,
    },
  });
  expect(calculate.ok()).toBe(true);
  expect(calculate.headers()["cache-control"] ?? "").toContain("no-store");

  // Error responses from the private route are never cached either.
  const invalid = await request.post("/api/calculate", {
    data: { placeId: "hamburg-nj" },
  });
  expect(invalid.status()).toBe(400);
  expect(invalid.headers()["cache-control"] ?? "").toContain("private");
  expect(invalid.headers()["cache-control"] ?? "").toContain("no-store");
});

test("slow calculation shows pending state and keeps entries", async ({
  page,
}) => {
  await page.goto("/");
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/calculate", async (route) => {
    await held;
    await route.continue();
  });
  await fillGolden(page);
  const cta = page.getByRole("button", {
    name: "See the result",
    exact: true,
  });
  await cta.click();
  await expect(
    page.getByRole("button", { name: /Calculating your cost/ }),
  ).toHaveAttribute("aria-busy", "true");
  release();
  await expect(page.locator("#verdict-heading")).toBeVisible();
  await expect(page.locator("#budget")).not.toHaveValue("");
});

test("API failure keeps the last result in reserved geometry", async ({
  page,
}) => {
  await page.goto("/");
  await fillGolden(page);
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  const verdict = page.locator("#verdict");
  const beforeBox = (await verdict.boundingBox())!;
  const beforeY = await verdict.evaluate(
    (el) => el.getBoundingClientRect().top + window.scrollY,
  );
  await page.route("**/api/calculate", (route) =>
    route.fulfill({ status: 500, body: "failed" }),
  );
  await page
    .getByRole("button", { name: "See the result for Hamburg" })
    .click();
  await expect(
    page.getByText("We could not calculate your cost. Try again."),
  ).toBeVisible();
  const afterBox = (await verdict.boundingBox())!;
  const afterY = await verdict.evaluate(
    (el) => el.getBoundingClientRect().top + window.scrollY,
  );
  expect(Math.abs(afterBox.height - beforeBox.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(afterY - beforeY)).toBeLessThanOrEqual(1);
});

test("390 menu opens without wrapping the header", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/places/hamburg-nj");
  const menu = page.getByRole("button", { name: /Menu/ });
  await expect(menu).toBeVisible();
  await expect(page.locator("#site-nav")).toBeHidden();
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.locator("#site-nav").getByRole("link", { name: "Guides" }),
  ).toBeVisible();
  const noSidewaysScroll = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(noSidewaysScroll).toBe(true);
});

test("shell marks current section on child routes and menu closes on navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/places/hamburg-nj");
  await expect(page.locator('#site-nav a[href="/places"]')).toHaveAttribute(
    "aria-current",
    "page",
  );
  const menu = page.getByRole("button", { name: /Menu/ });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("link", { name: "culdei home" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#site-nav")).toBeHidden();
});

test("places index searches and browses coverage, not Hamburg only", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator('#site-nav a[href="/places"]')).toHaveAttribute(
    "href",
    "/places",
  );
  await page.goto("/places");
  await expect(
    page.getByRole("heading", { name: "Find a place to check" }),
  ).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex, follow",
  );
  // Local e2e serves labeled sample data: counts must say six.
  await expect(page.getByText(/Today that is 6 places/)).toBeVisible();
  // Search row geometry (Donray, Jan 1, 2027): button aligns with
  // the input on desktop; at 390px it stacks full width below.
  const inputBox = (await page
    .getByLabel("Place", { exact: true })
    .boundingBox())!;
  const ctaBox = (await page
    .getByRole("button", { name: "Check this place" })
    .boundingBox())!;
  if ((page.viewportSize()?.width ?? 0) > 640) {
    expect(Math.abs(ctaBox.y - inputBox.y)).toBeLessThanOrEqual(1);
    expect(
      Math.abs(ctaBox.y + ctaBox.height - (inputBox.y + inputBox.height)),
    ).toBeLessThanOrEqual(1);
  } else {
    expect(ctaBox.y).toBeGreaterThan(inputBox.y + inputBox.height);
    expect(Math.abs(ctaBox.width - inputBox.width)).toBeLessThanOrEqual(1);
  }
  await expect(page.getByText("Sample data.", { exact: false })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Browse by state" }),
  ).toBeVisible();
  await page.getByRole("link", { name: /New Jersey.*Browse/ }).click();
  await expect(page).toHaveURL(/\/places\?state=NJ/);
  await expect(page.getByRole("heading", { name: /New Jersey/ })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Hamburg.*Check/ }),
  ).toBeVisible();
  await page.goto("/places");
  await expect(
    page.getByRole("heading", { name: "Featured place pages" }),
  ).toHaveCount(0);

  await page.getByLabel("Place", { exact: true }).fill("70506");
  await page.getByRole("button", { name: "Check this place" }).click();
  await expect(page.getByText("That ZIP is not covered yet.")).toBeVisible();
  await expect(page.getByText("Browse covered places below.")).toBeVisible();

  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByRole("button", { name: "Check this place" }).click();
  await expect(page).toHaveURL(/\?place=Hamburg%2C%20NJ/);
  await expect(page.getByLabel("Place", { exact: true })).toHaveValue(
    "Hamburg, NJ",
  );
  await expect(page.getByLabel("Monthly budget")).toHaveValue("");
  await expect(page.getByLabel("Cash available")).toHaveValue("");
  await expect(
    page.getByText("Hamburg, NJ is ready. Enter your budget and cash."),
  ).toBeVisible();

  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
});
