import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { CalculateResponse } from "#shared/contracts";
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
      sourceLabel: "ACS 2020-2024 plus FHFA modeled estimate",
      sourceDate: "December 2026",
      qualityLabel: "Wider range than other places.",
    },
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
      sourceLabel: "ACS 2020-2024 plus FHFA modeled estimate",
      sourceDate: "December 2026",
    },
    nearby: [],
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
    expect(tabs).toHaveLength(6);
    expect(wrapper.get(".trust-tab.is-active").attributes("aria-current")).toBe(
      "page",
    );
    expect(wrapper.text()).toContain("Updated with each data release");
  });

  it("renders the guide Try it callout with corrected privacy wording", () => {
    const wrapper = mount(ContentPageView, {
      props: {
        page: findGuide("monthly-budget-versus-cash-to-close")!,
        kind: "guide",
      },
    });
    expect(wrapper.find(".trust-tabs").exists()).toBe(false);
    expect(wrapper.get(".try-callout").text()).toContain(
      "Try it with your numbers.",
    );
    expect(wrapper.get(".try-callout").text()).toContain(
      "not stored or logged on the server",
    );
  });
});

describe("VerdictResult chart and table parity", () => {
  it("shows the same breakdown and cash numbers as tables", async () => {
    const wrapper = mount(VerdictResult, { props: { result: fixture() } });
    // Unhappy path: no nearby places, HOA missing, cash gap present.
    expect(wrapper.text()).toContain(
      "No nearby sample place costs less with these numbers.",
    );
    expect(wrapper.text()).toContain("Add HOA fees if this home has them.");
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
    expect(tables[1]!.text()).toContain("Share");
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
});
