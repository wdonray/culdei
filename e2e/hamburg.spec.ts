import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator } from "@playwright/test";

// The page smooth-scrolls (CSS scroll-behavior plus explicit smooth
// scrolls on submit/tab reveal). Measuring geometry mid-animation is
// the CI flake class behind #120: local runs settle fast, contended
// CI runners do not. Wait for scrollY to hold still across frames
// instead of sleeping a guessed duration.
async function waitForScrollSettled(page: import("@playwright/test").Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = window.scrollY;
        let stableFrames = 0;
        let frames = 0;
        const tick = () => {
          frames += 1;
          if (window.scrollY === last) {
            stableFrames += 1;
            if (stableFrames >= 10) return resolve();
          } else {
            last = window.scrollY;
            stableFrames = 0;
          }
          if (frames >= 900) return resolve();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

async function revealResult(page: import("@playwright/test").Page) {
  await page.goto("/");
  // Empty start (#187): blank fields, placeholder examples only.
  await expect(page.getByLabel("Place", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Place", { exact: true })).toHaveAttribute(
    "placeholder",
    "Example: Phoenix, AZ",
  );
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
  await expect(page.getByText("No preview yet")).toBeAttached();
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("3,500");
  await page.getByLabel("Cash available").fill("50,000");
  await expect(page.getByText("2 · Your result")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeHidden();
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();
  await waitForScrollSettled(page);
}

async function documentY(locator: Locator): Promise<number> {
  return locator.evaluate(
    (el) => el.getBoundingClientRect().top + window.scrollY,
  );
}

test("Hamburg sample verdict is visible and accessible", async ({ page }) => {
  await revealResult(page);
  await expect(
    page.getByRole("heading", {
      name: "Can you actually afford to live there?",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();
  await expect(page.getByText(/Hamburg, NJ · 07419/)).toBeVisible();
  await expect(page.getByText("Monthly fit")).toBeVisible();
  await expect(page.getByText("Cash readiness")).toBeVisible();
  await expect(page.getByText("Paid through the lender")).toBeVisible();
  await expect(page.getByText("Other costs of owning")).toBeVisible();
  await expect(page.getByText("Total monthly cost")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Monthly cost" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Cash needed" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Nearby places" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Move context" })).toBeVisible();
  // Both verdict axes stay visible above the tabs.
  await expect(page.getByText("Monthly fit").first()).toBeVisible();
  await expect(page.getByText("Cash readiness")).toBeVisible();
  await expect(page.getByLabel("Monthly budget")).toHaveValue("3,500");
  await expect(page.getByLabel("Cash available")).toHaveValue("50,000");
  await expect(page.getByText(/Not stored or logged/)).toBeVisible();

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
  await revealResult(page);
  await page.evaluate(() => document.fonts.ready);
  const cta = page.getByRole("button", {
    name: /result for Hamburg/,
  });
  const before = await documentY(cta);
  await page.getByLabel("Monthly budget").fill("abc");
  await page
    .getByRole("button", { name: "Update the result for Hamburg" })
    .click();
  await expect(page.getByText("Use numbers only, like 3,500.")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "A stretch monthly. Cash is ready." }),
  ).toBeVisible();
  expect(await documentY(cta)).toBe(before);
});

test("unknown place and API failure are handled plainly", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Nowhere, ZZ");
  await expect(page.getByText("No preview yet")).toBeAttached();
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(page.getByText("That place is not covered yet.")).toBeVisible();
  await expect(page.getByLabel("Place", { exact: true })).toBeFocused();

  await page.route("**/api/calculate", (route) =>
    route.fulfill({ status: 500, body: "failed" }),
  );
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("3,500");
  await page.getByLabel("Cash available").fill("50,000");
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(
    page.getByText("We could not calculate your cost. Try again."),
  ).toBeVisible();
});

test("assumptions drawer overlays, cancels, and recalculates on Done", async ({
  page,
}) => {
  await revealResult(page);
  const opener = page.getByRole("button", {
    name: "Adjust estimate",
    exact: true,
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
  await expect(page.getByText(/Result ready below/)).toBeVisible();
});

test("appearance segmented toggle persists and budget stays local", async ({
  page,
}) => {
  await revealResult(page);
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-appearance", "dark");
  await page.getByLabel("Monthly budget").fill("4000");
  await page
    .getByRole("button", { name: "Update the result for Hamburg" })
    .click();
  await expect(page.getByText(/Result ready below/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Monthly budget")).toHaveValue("4,000");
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
  await revealResult(page);
  await expect(page.getByLabel("Monthly budget")).toHaveValue("3,500");
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-appearance",
    "sepia",
  );
});

test("assumptions drawer is a fixed modal fully inside the viewport", async ({
  page,
}) => {
  await revealResult(page);
  const opener = page.getByRole("button", {
    name: "Adjust estimate",
    exact: true,
  });
  await opener.scrollIntoViewIfNeeded();
  await opener.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Adjust estimate", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Mortgage rate estimate")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Done" })).toBeVisible();

  const viewport = page.viewportSize()!;
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
  // On phones the sheet docks full width at the bottom of the viewport.
  if (viewport.width <= 640) {
    expect(box.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(box.y + box.height).toBeGreaterThanOrEqual(viewport.height - 1);
  }
  const overlayPosition = await dialog.evaluate(
    (el) => getComputedStyle(el.parentElement!).position,
  );
  expect(overlayPosition).toBe("fixed");

  // Focus is trapped: Tab from the last control wraps to the first,
  // Shift+Tab from the first wraps back to the last.
  await page.getByRole("button", { name: "Done" }).focus();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Cancel and close adjust estimate" }),
  ).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("button", { name: "Done" })).toBeFocused();

  // Escape closes and returns focus to the opener.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test("tap targets, input radius, and stacked cash bar meet spec", async ({
  page,
}) => {
  await revealResult(page);
  for (const name of ["Automatic", "Light", "Dark"]) {
    const box = (await page.getByRole("radio", { name }).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  const radius = await page
    .getByLabel("Monthly budget")
    .evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
  expect(radius).toBe("8px");

  await page.getByRole("tab", { name: "Move context" }).click();
  const moveLink = page.getByRole("link", {
    name: "Official New Jersey tax information",
  });
  await moveLink.scrollIntoViewIfNeeded();
  const linkBox = (await moveLink.boundingBox())!;
  expect(linkBox.height).toBeGreaterThanOrEqual(44);
  const linkLeading = await moveLink.evaluate(
    (el) => getComputedStyle(el).lineHeight,
  );
  expect(linkLeading).toBe("22px");

  await page.getByRole("tab", { name: "Cash needed" }).click();
  const geometry = await page.evaluate(() => {
    const width = (selector: string): number =>
      Number.parseFloat(
        document.querySelector<HTMLElement>(selector)!.style.width,
      );
    const segments = [
      ...document.querySelectorAll<HTMLElement>("[data-cash-segment]"),
    ].map((el) => Number.parseFloat(el.style.width));
    const marker = document.querySelector<HTMLElement>("[data-cash-marker]")!;
    return {
      spare: width("[data-cash-spare]"),
      segments,

      marker: Number.parseFloat(marker.style.left),
    };
  });
  // One stacked bar on the you-have scale: needed segments plus the
  // pale spare segment fill the track, marker at total needed.
  expect(geometry.segments).toHaveLength(4);
  const neededWidth = geometry.segments.reduce((sum, w) => sum + w, 0);
  expect(neededWidth).toBeCloseTo(70.2166, 3);
  expect(neededWidth + geometry.spare).toBeCloseTo(100, 5);
  expect(geometry.marker).toBeCloseTo(neededWidth, 5);
  await expect(page.getByText("Total needed").first()).toBeVisible();
  await expect(page.getByText("31%")).toBeVisible();
});

test("result tabs stick without a bottom summary sandwich", async ({
  page,
}) => {
  await revealResult(page);
  await expect(page.getByTestId("sticky-summary")).toHaveCount(0);
  const tabs = page.getByRole("tablist", { name: "Result details" });
  await tabs.scrollIntoViewIfNeeded();
  // Scroll past the tab bar's document position, not a fixed delta:
  // copy above the tabs changes height between slices.
  await page.evaluate(() => {
    const bar = document.querySelector(".result-tabs")!;
    const y = bar.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: y + 600, behavior: "instant" });
  });
  await waitForScrollSettled(page);
  await expect(tabs).toBeInViewport();
  const box = (await tabs.boundingBox())!;
  expect(box.y).toBeLessThanOrEqual(1);
  expect(box.height).toBeLessThanOrEqual(72);
});

test("result spans the full page container on desktop", async ({ page }) => {
  await revealResult(page);
  const widths = await page.evaluate(() => {
    const verdict = document.querySelector<HTMLElement>("#verdict")!;
    const style = getComputedStyle(verdict);
    const contentWidth =
      verdict.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    const width = (selector: string) =>
      document.querySelector<HTMLElement>(selector)!.getBoundingClientRect()
        .width;
    return {
      contentWidth,
      tiles: width(".summary-tiles"),
      tabs: width(".result-tabs"),
      panel: width("#panel-breakdown"),
      below: width(".result-below"),
      viewport: window.innerWidth,
    };
  });
  // Regression guard (Dec 31, 2026): tabs capped the result at 800px
  // inside the 1200px container, leaving a dead right rail.
  if (widths.viewport > 900) {
    expect(widths.contentWidth).toBeGreaterThan(1000);
    for (const actual of [
      widths.tiles,
      widths.tabs,
      widths.panel,
      widths.below,
    ]) {
      expect(Math.abs(actual - widths.contentWidth)).toBeLessThanOrEqual(1);
    }
  }
  // Band marker amount must clear the card below by a spacing step,
  // and the selected tab is a filled pill with no underline.
  const clearance = await page.evaluate(() => {
    const marker = document.querySelector<HTMLElement>(".summary-tiles")!;
    const card = document.querySelector<HTMLElement>(".result-tabs")!;
    const selected = document.querySelector<HTMLElement>(
      ".result-tabs button.is-selected",
    )!;
    return {
      gap:
        card.getBoundingClientRect().top -
        marker.getBoundingClientRect().bottom,
      underline: getComputedStyle(selected).textDecorationLine,
    };
  });
  expect(clearance.gap).toBeGreaterThanOrEqual(12);
  expect(clearance.underline).toBe("none");
});

test("never lost: CTA scrolls to focused result and dirty state is clear", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("datalist")).toHaveCount(0);
  await expect(page.getByText("1 · Check a place")).toBeVisible();
  await expect(page.getByText("2 · Your result")).toBeVisible();
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("3,500");
  await page.getByLabel("Cash available").fill("50,000");
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  const heading = page.getByRole("heading", {
    name: "A stretch monthly. Cash is ready.",
  });
  await expect(heading).toBeFocused();
  await expect(page.getByText(/Result ready below/)).toBeVisible();
  await expect(page.getByText("2 · Your result")).toBeVisible();
  await expect(page.locator(".result-ready-dot")).toBeVisible();
  const verdictCue = await page.locator("#verdict").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      boxShadow: style.boxShadow,
      backgroundColor: style.backgroundColor,
    };
  });
  expect(verdictCue.boxShadow).toBe("none");
  expect(verdictCue.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  await page.getByRole("link", { name: "Change numbers" }).click();
  await page.getByLabel("Monthly budget").fill("4000");
  await expect(
    page.getByRole("button", { name: "Update the result for Hamburg" }),
  ).toBeVisible();
  await expect(page.getByText(/Your numbers changed/).first()).toBeVisible();
  await expect(page.getByText("2 · Previous result")).toBeVisible();
  await page.getByRole("tab", { name: "Cash needed" }).click();
  await expect(page.locator("#panel-cash-needed")).toBeVisible();
  await expect(page.locator("#panel-breakdown")).toBeHidden();
});

test("never lost: nearby tab shows three places first", async ({ page }) => {
  await revealResult(page);
  await page.getByRole("tab", { name: "Nearby places" }).click();
  // Criteria subhead names threshold, actual radius, and ordering.
  await expect(
    page.getByText(
      /At least \$50 less a month, within 50 straight-line miles of Hamburg, lowest monthly cost first/,
    ),
  ).toBeVisible();
  await expect(page.locator("#nearby-list .nearby-card:visible")).toHaveCount(
    3,
  );
  const firstThree = await page
    .locator("#nearby-list .nearby-card:visible .town")
    .allTextContents();
  await page
    .getByRole("button", {
      name: "Show 2 more places within 50 straight-line miles",
    })
    .click();
  await expect(page.locator("#nearby-list .nearby-card:visible")).toHaveCount(
    5,
  );
  // Originals never move when reserves append.
  const expanded = await page
    .locator("#nearby-list .nearby-card:visible .town")
    .allTextContents();
  expect(expanded.slice(0, 3)).toEqual(firstThree);
  // Sample seeds ship no farther tier, so no farther button follows.
  await expect(page.locator(".nearby-more")).toHaveCount(0);
  await page.getByRole("button", { name: "Show fewer places" }).click();
  await expect(page.locator("#nearby-list .nearby-card:visible")).toHaveCount(
    3,
  );
});

test("never lost: tabs control one panel with keyboard and hash", async ({
  page,
}) => {
  await revealResult(page);
  const monthly = page.getByRole("tab", { name: "Monthly cost" });
  const cash = page.getByRole("tab", { name: "Cash needed" });
  const nearby = page.getByRole("tab", { name: "Nearby places" });
  await expect(monthly).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panel-breakdown")).toBeVisible();
  await expect(page.locator("#panel-cash-needed")).toBeHidden();

  await cash.click();
  await expect(cash).toHaveAttribute("aria-selected", "true");
  await expect(monthly).toHaveAttribute("aria-selected", "false");
  await expect(page.locator("#panel-cash-needed")).toBeVisible();
  await expect(page.locator("#panel-breakdown")).toBeHidden();
  await expect(page).toHaveURL(/#cash-needed$/);

  // APG automatic activation: arrows move and select, Home/End jump.
  await cash.focus();
  await page.keyboard.press("ArrowRight");
  await expect(nearby).toBeFocused();
  await expect(nearby).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panel-places")).toBeVisible();
  await page.keyboard.press("Home");
  await expect(monthly).toBeFocused();
  await expect(page.locator("#panel-breakdown")).toBeVisible();

  // Arrow browsing replaced the hash, so Back returns to the
  // no-hash entry and the default Monthly panel.
  await page.goBack();
  await expect(monthly).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panel-breakdown")).toBeVisible();

  const noSidewaysScroll = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(noSidewaysScroll).toBe(true);
});

test("never lost: hash deep link opens the cash panel", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "culdei-inputs",
      JSON.stringify({ place: "Hamburg, NJ", budget: "3,500", cash: "50,000" }),
    );
  });
  await page.goto("/#cash-needed");
  await expect(page.getByRole("tab", { name: "Cash needed" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator("#panel-cash-needed")).toBeVisible();
});

test("result tabs print every panel", async ({ page }) => {
  await revealResult(page);
  await page.emulateMedia({ media: "print" });
  for (const id of [
    "#panel-breakdown",
    "#panel-cash-needed",
    "#panel-places",
    "#panel-sources",
  ]) {
    await expect(page.locator(id)).toBeVisible();
  }
  await expect(page.getByText(/education only/)).toBeVisible();
});

test("tab click reveals panel only when it is out of view", async ({
  page,
}) => {
  await revealResult(page);
  const tabs = page.getByRole("tablist", { name: "Result details" });
  // No border under the tabs, at rest or stuck.
  const border = await tabs.evaluate(
    (el) => getComputedStyle(el).borderBottomWidth,
  );
  expect(border).toBe("0px");

  // With the panel already meaningfully visible, clicking a tab
  // swaps the panel without yanking the page.
  // Re-aim on every poll: a late font/layout settle in CI can move
  // the bar after a single scroll, and waiting for an exact offset
  // that nothing will restore times out instead of converging.
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const tabsEl = document.querySelector(".result-tabs")!;
          const y = tabsEl.getBoundingClientRect().top + window.scrollY - 200;
          window.scrollTo({ top: y, behavior: "instant" });
          return Math.abs(tabsEl.getBoundingClientRect().top - 200);
        }),
      { timeout: 5000 },
    )
    .toBeLessThanOrEqual(2);
  const beforeY = await page.evaluate(() => window.scrollY);
  await page.getByRole("tab", { name: "Cash needed" }).click();
  await expect(page.locator("#panel-cash-needed")).toBeVisible();
  await waitForScrollSettled(page);
  const afterY = await page.evaluate(() => window.scrollY);
  expect(Math.abs(afterY - beforeY)).toBeLessThanOrEqual(2);

  // Deep in a long panel with the bar stuck, clicking another tab
  // smooth-scrolls back so the revealed panel top is in view.
  await page.getByRole("tab", { name: "Monthly cost" }).click();
  await expect(page.locator("#panel-breakdown")).toBeVisible();
  await page.evaluate(() => window.scrollBy({ top: 900, behavior: "instant" }));
  await waitForScrollSettled(page);
  await page.getByRole("tab", { name: "Nearby places" }).click();
  await expect(page.locator("#panel-places")).toBeVisible();
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const bar = document.querySelector(".result-tabs")!;
          const panel = document.querySelector("#panel-places")!;
          return {
            barTop: Math.round(bar.getBoundingClientRect().top),
            panelDelta: Math.round(
              Math.abs(
                panel.getBoundingClientRect().top -
                  bar.getBoundingClientRect().height,
              ),
            ),
            stuck: bar.classList.contains("is-stuck"),
          };
        }),
      { timeout: 5000 },
    )
    .toMatchObject({ barTop: 0, panelDelta: 0, stuck: true });
  const landed = await page.evaluate(() => {
    const bar = document.querySelector(".result-tabs")!;
    const panel = document.querySelector("#panel-places")!;
    return {
      panelTop: panel.getBoundingClientRect().top,
      barHeight: bar.getBoundingClientRect().height,
      shadow: getComputedStyle(bar).boxShadow,
    };
  });
  expect(Math.abs(landed.panelTop - landed.barHeight)).toBeLessThanOrEqual(2);
  expect(landed.shadow).not.toBe("none");

  // Keyboard arrows activate without smooth-scrolling the page.
  await page
    .getByRole("tab", { name: "Nearby places" })
    .evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
  await waitForScrollSettled(page);
  const yBeforeArrows = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Cash needed" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await waitForScrollSettled(page);
  const yAfterArrows = await page.evaluate(() => window.scrollY);
  expect(Math.abs(yAfterArrows - yBeforeArrows)).toBeLessThanOrEqual(2);
});

test("headline verdict leads, evidence tiles follow", async ({ page }) => {
  await revealResult(page);
  await page
    .getByRole("button", { name: "See the result for Hamburg" })
    .click();
  const heading = page.getByRole("heading", {
    name: "A stretch monthly. Cash is ready.",
  });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(page.getByText("Why this result")).toBeVisible();
  const order = await page.evaluate(() => {
    const top = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect().top +
      window.scrollY;
    return {
      headline: top("#verdict-heading"),
      why: top(".why-label"),
      tiles: top(".summary-tiles"),
      tabs: top(".result-tabs"),
      tileBackground: getComputedStyle(document.querySelector(".summary-tile")!)
        .backgroundColor,
    };
  });
  expect(order.headline).toBeLessThan(order.why);
  expect(order.why).toBeLessThan(order.tiles);
  expect(order.tiles).toBeLessThan(order.tabs);
  // Evidence strip, not white answer cards.
  expect(order.tileBackground).toBe("rgba(0, 0, 0, 0)");
});

test("cleared inputs pause preview and keep copy truthful", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("No preview yet")).toBeAttached();
  await expect(page.getByText("No preview yet")).toBeAttached();
  await expect(
    page.getByText("Finish the form to see your preview."),
  ).toBeAttached();
  await expect(page.getByText("Not yet", { exact: true })).toHaveCount(0);
  await expect(page.getByText("$3,727/mo")).toHaveCount(0);
  await expect(
    page.getByText("Enter your place, budget, and cash."),
  ).toBeVisible();
  await expect(
    page.getByText("Enter your numbers above, then press the button."),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(page.getByText("Check the highlighted fields.")).toBeVisible();
  await expect(page.getByLabel("Place", { exact: true })).toBeFocused();
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("4000");
  await page.getByLabel("Cash available").fill("50000");
  await expect(
    page.getByText("Your numbers are ready. See the result."),
  ).toBeVisible();
  await expect(
    page.getByText("Press the button to see your result."),
  ).toBeVisible();
  await expect(page.getByText("Ready to preview")).toBeAttached();
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(page.getByText("Your preview", { exact: true })).toBeAttached();
  await expect(page.locator("#verdict-heading")).toBeVisible();
  await page.getByLabel("Monthly budget").fill("");
  await expect(
    page.getByText("Numbers changed", { exact: true }),
  ).toBeAttached();
  await expect(
    page.getByRole("button", { name: "Update the result for Hamburg" }),
  ).toBeVisible();
  await expect(page.getByText("2 · Previous result")).toBeVisible();
});

test("clarity labels, sanity hint, and your price (#187)", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Place", { exact: true }).fill("Hamburg, NJ");
  await page.getByLabel("Monthly budget").fill("30,000");
  // Non-blocking hint names the yearly equivalent; submit proceeds.
  await expect(page.getByText(/\$360,000\/year\. Extra zero\?/)).toBeVisible();
  await page.getByLabel("Cash available").fill("170,000");
  await page
    .getByRole("button", { name: "See the result", exact: true })
    .click();
  await expect(page.getByText(/Sample modeled price:/)).toBeVisible();
  await expect(page.getByText(/not a listing/).first()).toBeVisible();
  // Cash composition and equity line.
  await page.getByRole("tab", { name: /Cash needed/ }).click();
  await expect(
    page.getByRole("heading", { name: "Cash needed to buy" }),
  ).toBeVisible();
  await expect(
    page.getByText(/Minimum to buy: 3% down \+ closing costs/),
  ).toBeVisible();
  await expect(page.getByText(/At purchase you would borrow/)).toBeVisible();
  await expect(page.getByText(/own \d+% \(down payment/)).toBeVisible();
  // Editable price switches provenance; reset restores modeled.
  const opener = page.getByRole("button", { name: "Adjust estimate" });
  await opener.scrollIntoViewIfNeeded();
  await opener.click();
  await page.getByLabel("Home price").fill("610,000");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(/Your price: \$610,000/)).toBeVisible();
  await page.getByRole("tab", { name: /Nearby/ }).click();
  await expect(
    page.getByText(/Nearby places use modeled prices, not your price/),
  ).toBeVisible();
  await expect(
    page.getByText(/within 50 straight-line miles of\s+Hamburg/),
  ).toBeVisible();
  await expect(page.getByText(/mi from Hamburg/).first()).toBeVisible();
  await opener.scrollIntoViewIfNeeded();
  await opener.click();
  await page.getByRole("button", { name: "Use modeled price" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(/Sample modeled price:/)).toBeVisible();
});

test("nearby expansion label wraps at 390px with no sideways scroll (#134)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await revealResult(page);
  await page.getByRole("tab", { name: "Nearby places" }).click();
  await waitForScrollSettled(page);
  const more = page.locator(".nearby-more");
  await expect(more).toBeVisible();
  const geometry = await more.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    height: el.getBoundingClientRect().height,
    pageScrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
  expect(geometry.height).toBeGreaterThanOrEqual(44);
  expect(geometry.pageScrollWidth).toBeLessThanOrEqual(geometry.innerWidth);
  // Keyboard expansion keeps focus on the successor button.
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".nearby-less")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".nearby-more")).toBeFocused();
});
