import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { CalculateResponse, NearbyPlace } from "#shared/contracts";
import ContentPageView from "~/components/ContentPageView.vue";
import ResultState from "~/components/ResultState.vue";
import VerdictResult from "~/components/VerdictResult.vue";
import { findGuide, findTrustPage } from "~/data/site";

function fixture(
  overrides: Partial<CalculateResponse> = {},
): CalculateResponse {
  return {
    place: {
      id: "hamburg-nj",
      name: "Hamburg",
      state: "NJ",
      zip: "07419",
      modeledPriceCents: 36_300_000,
      priceRangeLowCents: null,
      priceRangeHighCents: null,
      dataMode: "sample",
      sourceLabel:
        "Culdei sample seed. Real ACS and FHFA data is not displayed yet",
      sourceDate: "December 2026",
      qualityLabel: "Wider range than other places.",
    },
    dataMode: "sample",
    attribution: [],
    verdictBand: "stretch",
    verdictLabel: "Stretch",
    monthlyBudgetCents: 350_000,
    lenderMonthlyCents: 300_000,
    owningMonthlyCents: 373_000,
    utilitiesCents: 28_500,
    owningWithUtilitiesCents: 401_500,
    monthlyDeltaCents: 23_000,
    cashCents: 2_000_000,
    minimumCashCents: 3_510_800,
    cashGapCents: 1_510_800,
    priceCents: 36_300_000,
    priceSource: "modeled",
    downPaymentCents: 2_000_000,
    loanCents: 34_300_000,
    closingCents: 400_000,
    bufferCents: 300_000,
    reserveCents: 810_800,
    breakdown: {
      principalAndInterestCents: 210_000,
      taxCents: 71_275,
      insuranceCents: 12_917,
      pmiCents: 5_808,
      hoaCents: null,
      maintenanceCents: 45_375,
    },
    assumptions: {
      rateBps: 721,
      termMonths: 360,
      maintenanceBps: 150,
      closingBps: 250,
      pmiBps: 50,
      utilitiesSource: "sample-seed",
      registry: [],
      sourceLabel:
        "Culdei sample seed. Real ACS and FHFA data is not displayed yet",
      sourceDate: "December 2026",
    },
    nearby: [],
    nearbyRadiusMiles: 50,
    farther: [],
    fartherRadiusMiles: null,
    nearbyMinSavingCents: 5_000,
    ...overrides,
  };
}

describe("ResultState", () => {
  it("marks loading busy and error as an alert, with a working action", async () => {
    const loading = mount(ResultState, {
      props: { kind: "loading", title: "Checking", message: "One moment." },
    });
    expect(loading.attributes("aria-busy")).toBe("true");
    expect(loading.find(".skeleton").attributes("aria-hidden")).toBe("true");

    const error = mount(ResultState, {
      props: {
        kind: "error",
        title: "We could not load place data",
        message: "Try again.",
        actionLabel: "Try again",
      },
    });
    expect(error.attributes("role")).toBe("alert");
    await error.get("button").trigger("click");
    expect(error.emitted("action")).toHaveLength(1);
  });

  it("keeps every state in the same reserved frame", () => {
    for (const kind of ["empty", "loading", "error", "stale"] as const) {
      const wrapper = mount(ResultState, {
        props: { kind, title: "A title", message: "A message." },
      });
      expect(wrapper.attributes("data-kind")).toBe(kind);
      expect(wrapper.find(".state-tag").exists()).toBe(true);
      expect(wrapper.find(".state-title").exists()).toBe(true);
      expect(wrapper.find(".state-message").exists()).toBe(true);
      expect(wrapper.find(".state-visual").exists()).toBe(true);
      expect(wrapper.find(".state-action-row").exists()).toBe(true);
    }
  });

  it("renders empty and stale states without an action by default", () => {
    for (const kind of ["empty", "stale"] as const) {
      const wrapper = mount(ResultState, {
        props: { kind, title: "Start with a place", message: "Enter a ZIP." },
      });
      expect(wrapper.find("button").exists()).toBe(false);
      expect(wrapper.attributes("aria-busy")).toBeUndefined();
    }
  });
});

describe("ContentPageView", () => {
  it("renders trust sections, bullets, and the tool call to action", () => {
    const wrapper = mount(ContentPageView, {
      props: { page: findTrustPage("methodology") },
    });
    expect(wrapper.get("h1").text()).toBe("How Culdei estimates cost");
    expect(wrapper.text()).toContain("What Culdei never does");
    expect(wrapper.text()).toContain("Homes.com homepage");
    expect(wrapper.find('a[href="/"]').exists()).toBe(true);
    // Trust pill tabs mark the current page, meta facts render as chips.
    const tabs = wrapper.findAll(".trust-tab");
    expect(tabs).toHaveLength(5);
    expect(wrapper.get(".trust-tab.is-active").attributes("aria-current")).toBe(
      "page",
    );
    expect(wrapper.text()).toContain("Updated with each data release");
  });

  it("renders the guide Try it callout without repeating privacy copy", () => {
    const wrapper = mount(ContentPageView, {
      props: {
        page: findGuide("monthly-budget-versus-cash-to-close")!,
        kind: "guide",
      },
    });
    expect(wrapper.find(".trust-tabs").exists()).toBe(false);
    expect(wrapper.text()).toContain("Try it with your numbers.");
    expect(wrapper.text()).not.toContain("Not stored");
  });
});

describe("VerdictResult chart and table parity", () => {
  it("shows the same breakdown and cash numbers as tables", async () => {
    const wrapper = mount(VerdictResult, { props: { result: fixture() } });
    // Unhappy path: no nearby places, HOA missing, cash gap present.
    expect(wrapper.text()).toContain(
      "No place within 50 straight-line miles costs at least $50 less a month.",
    );
    expect(wrapper.text()).toContain(
      "HOA not included. Add it in assumptions.",
    );
    expect(wrapper.text()).toContain("Gap");

    const tableButtons = wrapper
      .findAll("button")
      .filter((button) => button.text() === "Table");
    expect(tableButtons).toHaveLength(2);
    for (const button of tableButtons) await button.trigger("click");

    const tables = wrapper.findAll("table.data-table");
    expect(tables).toHaveLength(2);
    expect(tables[0]!.text()).toContain("Principal and interest");
    expect(tables[0]!.text()).toContain("$2,100");
    expect(tables[0]!.text()).toContain("Total monthly cost");
    expect(tables[1]!.text()).toContain("Down payment");
    expect(tables[1]!.text()).toContain("Share of cash needed");
    expect(tables[1]!.text()).toContain("Total needed");
    expect(tables[1]!.text()).toContain("You have");
    expect(tables[1]!.text()).toContain("Gap");
    expect(tables[1]!.text()).toContain("$15,108");
    // Chart geometry leaves the tree in table view.
    expect(wrapper.find(".cash-chart").exists()).toBe(false);
    for (const button of tableButtons) {
      expect(button.attributes("aria-pressed")).toBe("true");
    }
  });

  it("omits PMI and gap rows when they do not apply", () => {
    const result = fixture({
      cashCents: 5_000_000,
      cashGapCents: 0,
      breakdown: {
        principalAndInterestCents: 210_000,
        taxCents: 71_275,
        insuranceCents: 12_917,
        pmiCents: 0,
        hoaCents: 25_000,
        maintenanceCents: 45_375,
      },
    });
    const wrapper = mount(VerdictResult, { props: { result } });
    expect(wrapper.text()).not.toContain("Mortgage insurance (PMI)");
    expect(wrapper.text()).toContain("Homeowners association (HOA) fees");
    expect(wrapper.text()).toContain("Cash covers it");
  });

  it("real mode provenance carries median qualifier and modeled range", () => {
    const base = fixture();
    const result = fixture({
      dataMode: "real",
      priceCents: 33_615_300,
      place: {
        ...base.place,
        modeledPriceCents: 33_615_300,
        priceRangeLowCents: 30_673_900,
        priceRangeHighCents: 36_556_600,
        dataMode: "real",
      },
    });
    const wrapper = mount(VerdictResult, { props: { result } });
    expect(wrapper.text()).toContain(
      "Median-priced owner home, all sizes and types: $336,153 modeled, not a listing. Modeled range $306,739 to $365,566.",
    );
  });
});

function nearbyFixture(
  id: string,
  name: string,
  distanceMiles: number,
  monthlyDeltaCents: number,
): NearbyPlace {
  return {
    place: {
      id,
      name,
      state: "PA",
      zip: "",
      modeledPriceCents: 28_000_000,
      priceRangeLowCents: null,
      priceRangeHighCents: null,
      dataMode: "real",
      sourceLabel: "ACS 2020-2024",
      sourceDate: "2027-01-01",
      qualityLabel: "Modeled estimate.",
    },
    monthlyOwningCents: 373_000 + monthlyDeltaCents,
    monthlyDeltaCents,
    distanceMiles,
    verdictBand: "fits-but-tight",
    crossState: true,
    crossStateNote:
      "Different state. Property tax and closing costs can differ.",
    drivers: {
      priceCents: monthlyDeltaCents,
      taxCents: 0,
      insuranceCents: 0,
      pmiCents: 0,
      maintenanceCents: 0,
    },
  };
}

describe("VerdictResult nearby expansion (#128)", () => {
  const nearby = [1, 2, 3, 4, 5].map((n) =>
    nearbyFixture(`near-${n}`, `Near ${n}`, 10 + n, -10_000 * n),
  );
  const farther = [1, 2, 3].map((n) =>
    nearbyFixture(`far-${n}`, `Far ${n}`, 30 + n, -20_000 * n),
  );

  it("stages same-radius show more, then the farther tier", async () => {
    const wrapper = mount(VerdictResult, {
      props: {
        result: fixture({
          nearby,
          nearbyRadiusMiles: 25,
          farther,
          fartherRadiusMiles: 50,
        }),
      },
    });
    expect(wrapper.text()).toContain(
      "At least $50 less a month, within 25 straight-line miles of Hamburg, lowest monthly cost first.",
    );
    const visibleCards = () =>
      wrapper
        .findAll("#nearby-list .nearby-card")
        .filter((card) => !card.classes().includes("is-collapsed"));
    // First three only; reserves and farther rows render collapsed
    // for print. Originals keep their order through every stage.
    expect(wrapper.findAll("#nearby-list .nearby-card")).toHaveLength(5);
    expect(visibleCards()).toHaveLength(3);
    expect(wrapper.find(".farther-section").classes()).toContain(
      "is-collapsed",
    );

    const more = wrapper.get(".nearby-more");
    expect(more.text()).toBe(
      "Show 2 more places within 25 straight-line miles",
    );
    expect(more.attributes("aria-controls")).toBe("nearby-list");
    expect(wrapper.findAll(".nearby-more")).toHaveLength(1);
    await more.trigger("click");

    expect(visibleCards()).toHaveLength(5);
    expect(
      wrapper
        .findAll("#nearby-list .town")
        .map((town) => town.text().split(",")[0]),
    ).toEqual(["Near 1", "Near 2", "Near 3", "Near 4", "Near 5"]);
    const fartherButton = wrapper.get(".nearby-more");
    expect(fartherButton.text()).toBe(
      "Show 3 farther places within 50 straight-line miles",
    );
    expect(fartherButton.attributes("aria-controls")).toBe("farther-list");
    await fartherButton.trigger("click");

    expect(wrapper.find(".farther-section").classes()).not.toContain(
      "is-collapsed",
    );
    expect(wrapper.get("#farther-heading").text()).toBe(
      "Farther places that cost less",
    );
    expect(wrapper.text()).toContain(
      "more than 25 and within 50 straight-line miles of Hamburg",
    );
    expect(wrapper.find(".nearby-more").exists()).toBe(false);

    await wrapper.get(".nearby-less").trigger("click");
    expect(visibleCards()).toHaveLength(3);
    expect(wrapper.get(".nearby-more").text()).toBe(
      "Show 2 more places within 25 straight-line miles",
    );
  });

  it("offers the farther tier directly when no reserves exist", async () => {
    const wrapper = mount(VerdictResult, {
      props: {
        result: fixture({
          nearby: nearby.slice(0, 3),
          nearbyRadiusMiles: 25,
          farther: farther.slice(0, 1),
          fartherRadiusMiles: 50,
        }),
      },
    });
    const button = wrapper.get(".nearby-more");
    expect(button.text()).toBe(
      "Show 1 farther place within 50 straight-line miles",
    );
    await button.trigger("click");
    expect(wrapper.find(".farther-section").classes()).not.toContain(
      "is-collapsed",
    );
  });

  it("drops the word nearby from the heading at 75 miles", () => {
    const wrapper = mount(VerdictResult, {
      props: { result: fixture({ nearby, nearbyRadiusMiles: 75 }) },
    });
    expect(wrapper.get("#nearby-heading").text()).toBe("Places that cost less");
    expect(wrapper.get(".nearby-more").text()).toBe(
      "Show 2 more places within 75 straight-line miles",
    );
  });
});
