import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NearbyPlace } from "#shared/contracts";
import AppearanceSegmented from "~/components/AppearanceSegmented.vue";
import AssumptionDrawer from "~/components/AssumptionDrawer.vue";
import MoneyField from "~/components/MoneyField.vue";
import NearbyCard from "~/components/NearbyCard.vue";
import PlaceField from "~/components/PlaceField.vue";
import { parseMoneyInput, parseRateInput } from "~/composables/format";

/**
 * Frontend failure matrix (#138). Each case pins behavior a user
 * can hit on a bad day: stale suggestions, keyboard wrap, money
 * typed with European grouping, drawer errors that must clear,
 * driver attribution, appearance wrap, analytics opt-outs.
 */

const place = (id: string, name: string) => ({
  id,
  name,
  state: "NJ",
  zip: "",
  modeledPriceCents: 30_000_000,
  priceRangeLowCents: null,
  priceRangeHighCents: null,
  dataMode: "sample" as const,
  sourceLabel: "Sample",
  sourceDate: "December 2026",
  qualityLabel: "",
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("PlaceField suggestions (#138)", () => {
  it("ArrowUp from no active option selects the last, not second-last", async () => {
    vi.stubGlobal(
      "$fetch",
      vi.fn(async () => ({
        places: [place("a", "Alpha"), place("b", "Beta"), place("c", "Cedar")],
      })),
    );
    vi.useFakeTimers();
    const wrapper = mount(PlaceField, {
      props: { modelValue: "", error: "" },
      attachTo: document.body,
    });
    const input = wrapper.get("#place");
    await input.setValue("Ce");
    await vi.advanceTimersByTimeAsync(300);
    expect(wrapper.findAll('[role="option"]')).toHaveLength(3);
    await input.trigger("keydown", { key: "ArrowUp" });
    expect(input.attributes("aria-activedescendant")).toBe("place-option-2");
    await input.trigger("keydown", { key: "ArrowDown" });
    expect(input.attributes("aria-activedescendant")).toBe("place-option-0");
    wrapper.unmount();
  });

  it("editing text clears stale suggestions before the next fetch", async () => {
    vi.stubGlobal(
      "$fetch",
      vi.fn(async () => ({ places: [place("a", "Alpha")] })),
    );
    vi.useFakeTimers();
    const wrapper = mount(PlaceField, {
      props: { modelValue: "", error: "" },
      attachTo: document.body,
    });
    const input = wrapper.get("#place");
    await input.setValue("Al");
    await vi.advanceTimersByTimeAsync(300);
    expect(wrapper.find('[role="listbox"]').exists()).toBe(true);
    await input.setValue("Alp");
    // Debounce window: old list must not reopen for the new text.
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false);
    await input.trigger("keydown", { key: "ArrowDown" });
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it("failed suggestion fetch closes silently and keeps typed text", async () => {
    vi.stubGlobal(
      "$fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    vi.useFakeTimers();
    const wrapper = mount(PlaceField, {
      props: { modelValue: "Hamburg", error: "" },
      attachTo: document.body,
    });
    await wrapper.get("#place").setValue("Hambur");
    await vi.advanceTimersByTimeAsync(300);
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain("offline");
    wrapper.unmount();
  });
});

describe("money and rate parsing (#138)", () => {
  it("rejects comma grouping that is not thousands", () => {
    expect(parseMoneyInput("3,500")).toBe(350_000);
    expect(parseMoneyInput("$3,500.00")).toBe(350_000);
    expect(parseMoneyInput("3,50")).toBeNull();
    expect(parseMoneyInput("1,2,3")).toBeNull();
    expect(parseMoneyInput("3 500")).toBeNull();
    expect(parseRateInput("7.21%")).toBe(721);
    expect(parseRateInput("7 .21")).toBeNull();
  });
});

describe("AssumptionDrawer errors (#138)", () => {
  it("fixing a field clears its error without pressing Done", async () => {
    const wrapper = mount(AssumptionDrawer, {
      props: {
        rate: "7.21",
        utilities: "",
        hoa: "",
        price: "",
        modeledPriceLabel: "$363,000",
      },
      attachTo: document.body,
      global: { components: { MoneyField }, stubs: { Teleport: true } },
    });
    await wrapper.get(".assumptions-button").trigger("click");
    await wrapper.get("#utilities").setValue("9,999");
    const done = wrapper
      .findAll("button")
      .find((button) => button.text() === "Done")!;
    await done.trigger("click");
    expect(wrapper.text()).toContain("Enter utilities up to $5,000");
    await wrapper.get("#utilities").setValue("300");
    expect(wrapper.text()).not.toContain("Enter utilities up to $5,000");
    wrapper.unmount();
  });

  it("unmount while open removes inert and restores scroll", async () => {
    document.body.innerHTML = '<div class="shell"></div>';
    const wrapper = mount(AssumptionDrawer, {
      props: {
        rate: "7.21",
        utilities: "",
        hoa: "",
        price: "",
        modeledPriceLabel: "$363,000",
      },
      attachTo: document.body,
      global: { components: { MoneyField }, stubs: { Teleport: true } },
    });
    await wrapper.get(".assumptions-button").trigger("click");
    expect(document.querySelector(".shell")?.hasAttribute("inert")).toBe(true);
    wrapper.unmount();
    expect(document.querySelector(".shell")?.hasAttribute("inert")).toBe(false);
    expect(document.body.style.overflow).toBe("");
  });
});

describe("NearbyCard (#138)", () => {
  const nearby = (overrides: Partial<NearbyPlace> = {}): NearbyPlace => ({
    place: place("x", "Franklin"),
    monthlyOwningCents: 300_000,
    monthlyDeltaCents: -20_000,
    distanceMiles: 9.95,
    verdictBand: "fits-comfortably",
    crossState: false,
    drivers: {
      priceCents: -5_000,
      taxCents: -12_000,
      insuranceCents: 900,
      pmiCents: 0,
      maintenanceCents: -1_000,
    },
    ...overrides,
  });

  it("names the two largest real savings, distance, and budget edge", () => {
    const wrapper = mount(NearbyCard, {
      props: {
        nearby: nearby(),
        originName: "Hamburg",
        monthlyBudgetCents: 300_000,
      },
    });
    expect(wrapper.text()).toContain(
      "Mostly lower property tax and home price.",
    );
    expect(wrapper.text()).toContain("10 straight-line mi from Hamburg");
    expect(wrapper.text()).toContain("Within budget");
  });

  it("falls back plainly when no single driver is lower", () => {
    const wrapper = mount(NearbyCard, {
      props: {
        nearby: nearby({
          distanceMiles: 0.04,
          drivers: {
            priceCents: 100,
            taxCents: 100,
            insuranceCents: 100,
            pmiCents: 100,
            maintenanceCents: 100,
          },
        }),
        originName: "Hamburg",
        monthlyBudgetCents: 100_000,
      },
    });
    expect(wrapper.text()).toContain("Lower monthly cost overall.");
    expect(wrapper.text()).toContain("0 straight-line mi from Hamburg");
    expect(wrapper.text()).toContain("Still over budget");
  });
});

describe("AppearanceSegmented (#138)", () => {
  it("arrow keys wrap and only the selected radio is tabbable", async () => {
    const wrapper = mount(AppearanceSegmented, {
      props: { modelValue: "dark" },
      attachTo: document.body,
    });
    const radios = wrapper.findAll('[role="radio"]');
    expect(radios.map((r) => r.attributes("tabindex"))).toEqual([
      "-1",
      "-1",
      "0",
    ]);
    await radios[2]!.trigger("keydown", { key: "ArrowRight" });
    expect(wrapper.emitted("update:modelValue")?.[0]).toEqual(["automatic"]);
    await wrapper.setProps({ modelValue: "automatic" });
    await wrapper
      .findAll('[role="radio"]')[0]!
      .trigger("keydown", { key: "ArrowLeft" });
    expect(wrapper.emitted("update:modelValue")?.[1]).toEqual(["dark"]);
    wrapper.unmount();
  });
});

describe("analytics opt-out wiring (#138)", () => {
  it("DNT sends nothing even with an endpoint configured", async () => {
    vi.resetModules();
    const beacon = vi.fn(() => true);
    Object.defineProperty(navigator, "doNotTrack", {
      value: "1",
      configurable: true,
    });
    Object.defineProperty(navigator, "sendBeacon", {
      value: beacon,
      configurable: true,
    });
    vi.stubGlobal("useRuntimeConfig", () => ({
      public: {
        analyticsEnabled: true,
        analyticsEndpoint: "https://example.invalid/collect",
      },
    }));
    const { track } = await import("~/composables/useAnalytics");
    track("page_view", { route: "home" });
    expect(beacon).not.toHaveBeenCalled();
    Object.defineProperty(navigator, "doNotTrack", {
      value: null,
      configurable: true,
    });
  });
});
