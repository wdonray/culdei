import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_REQUEST,
  isCalculateRequest,
  type CalculateResponse,
} from "#shared/contracts";
import { modelledTierPrices } from "#shared/price-tiers";
import { calculatePlace, verdictFor } from "../server/utils/calculation";
import type { PlaceRecord } from "../server/utils/places";

vi.mock("~/composables/useAnalytics", () => ({ track: vi.fn() }));
import VerdictResult from "~/components/VerdictResult.vue";

// Hamburg real record from the pool evidence tuple (#187).
const pool = JSON.parse(
  readFileSync(join(process.cwd(), "data/pool-evidence.json"), "utf8"),
) as { places: (string | number | null)[][] };
const hamburgTuple = pool.places.find((row) => row[1] === "hamburg-nj")!;
const hamburg: PlaceRecord = {
  id: "hamburg-nj",
  name: "Hamburg",
  state: "NJ",
  zip: "07419",
  geography: "place",
  modeledPriceCents: hamburgTuple[11] as number,
  priceTiers: {
    lowerCents: hamburgTuple[19] as number,
    higherCents: hamburgTuple[20] as number,
    band: hamburgTuple[21] as "indexable",
  },
  priceRangeLowCents: 30_673_900,
  priceRangeHighCents: 36_556_600,
  dataMode: "real",
  annualTaxCents: hamburgTuple[13] as number,
  annualInsuranceCents: hamburgTuple[15] as number,
  closingBps: 250,
  distanceMiles: 0,
  monthlyUtilitiesCents: hamburgTuple[17] as number,
  relativeMoeBps: hamburgTuple[8] as number,
  sourceLabel: "ACS 2020-2024 5-year estimates and FHFA county HPI",
  sourceDate: "2027-01-01",
  qualityLabel: "Modeled estimate.",
};

describe("price tiers (#187)", () => {
  it("typical golden is unchanged", () => {
    const result = calculatePlace(hamburg, { ...DEFAULT_REQUEST }, []);
    expect(result.priceTier).toBe("typical");
    expect(result.priceCents).toBe(33_615_303);
    expect(result.owningMonthlyCents).toBe(348_349);
    expect(result.lenderMonthlyCents).toBe(306_330);
    expect(result.minimumCashCents).toBe(3_324_871);
    expect(result.utilitiesCents).toBe(40_872);
  });

  it("lower and higher tiers recompute from modeled quartiles", () => {
    const lower = calculatePlace(
      hamburg,
      { ...DEFAULT_REQUEST, priceTier: "lower" },
      [],
    );
    const higher = calculatePlace(
      hamburg,
      { ...DEFAULT_REQUEST, priceTier: "higher" },
      [],
    );
    expect(lower.priceTier).toBe("lower");
    expect(lower.priceCents).toBe(26_016_258);
    expect(lower.owningMonthlyCents).toBeLessThan(348_349);
    expect(lower.minimumCashCents).toBeLessThan(3_324_871);
    expect(higher.priceTier).toBe("higher");
    expect(higher.priceCents).toBe(45_342_963);
    expect(higher.owningMonthlyCents).toBeGreaterThan(348_349);
    expect(higher.minimumCashCents).toBeGreaterThan(3_324_871);
    // Exact tier goldens, pinned Jan 2, 2027.
    expect(lower.owningMonthlyCents).toBe(258_361);
    expect(lower.minimumCashCents).toBe(2_686_282);
    expect(higher.owningMonthlyCents).toBe(490_352);
    expect(higher.minimumCashCents).toBe(4_310_404);
    // Provenance names the tier and the nearby typical basis.
    const registry = lower.assumptions.registry.find(
      (entry) => entry.key === "home-price",
    );
    expect(registry?.valueCents).toBe(26_016_258);
    expect(registry?.sourceLabel).toContain("Lower-priced homes");
    expect(registry?.sourceLabel).toContain("typical modeled prices");
  });

  it("verdict bands follow the tier amounts at exact boundaries", () => {
    for (const tier of ["lower", "typical", "higher"] as const) {
      const result = calculatePlace(
        hamburg,
        { ...DEFAULT_REQUEST, priceTier: tier },
        [],
      );
      for (const budget of [200_000, 300_000, 350_000, 450_000, 600_000]) {
        const atBudget = calculatePlace(
          hamburg,
          {
            ...DEFAULT_REQUEST,
            priceTier: tier,
            monthlyBudgetCents: budget,
          },
          [],
        );
        expect(atBudget.verdictBand).toBe(
          verdictFor(
            result.owningMonthlyCents,
            budget,
            DEFAULT_REQUEST.cashCents,
            result.minimumCashCents,
          ),
        );
      }
    }
  });

  it("unavailable tiers fall back to typical, never a guess", () => {
    const suppressed: PlaceRecord = { ...hamburg, priceTiers: null };
    const result = calculatePlace(
      suppressed,
      { ...DEFAULT_REQUEST, priceTier: "higher" },
      [],
    );
    expect(result.priceTier).toBe("typical");
    expect(result.priceCents).toBe(33_615_303);
    expect(result.owningMonthlyCents).toBe(348_349);
  });

  it("tier and your price are mutually exclusive in the contract", () => {
    expect(isCalculateRequest({ ...DEFAULT_REQUEST, priceTier: "lower" })).toBe(
      true,
    );
    expect(
      isCalculateRequest({
        ...DEFAULT_REQUEST,
        priceCents: 40_000_000,
        priceTier: "lower",
      }),
    ).toBe(false);
    expect(
      isCalculateRequest({
        ...DEFAULT_REQUEST,
        priceCents: 40_000_000,
        priceTier: "typical",
      }),
    ).toBe(true);
    expect(
      isCalculateRequest({ ...DEFAULT_REQUEST, priceTier: "luxury" }),
    ).toBe(false);
  });

  it("modelledTierPrices gates both-or-none", () => {
    const median = { estimateDollars: 280_900, moeDollars: 24_577 };
    expect(
      modelledTierPrices(
        { estimateDollars: 217_400, moeDollars: 14_438 },
        median,
        { estimateDollars: 378_900, moeDollars: 32_209 },
        11_967,
      ),
    ).toEqual({
      lowerCents: 26_016_258,
      higherCents: 45_342_963,
      band: "indexable",
    });
    expect(
      modelledTierPrices(
        { estimateDollars: 217_400, moeDollars: 90_000 },
        median,
        { estimateDollars: 378_900, moeDollars: 32_209 },
        11_967,
      ),
    ).toBeNull();
  });

  it("pool coverage matches the research record", () => {
    const available = pool.places.filter((row) => row[21] !== null);
    expect(pool.places.length).toBe(7_579);
    expect(available.length).toBe(6_715);
    for (const row of available) {
      expect(row[19] as number).toBeLessThan(row[11] as number);
      expect(row[20] as number).toBeGreaterThan(row[11] as number);
    }
  });
});

describe("VerdictResult price tier selector", () => {
  const fixture = (
    overrides: Partial<CalculateResponse> = {},
  ): CalculateResponse =>
    ({
      place: {
        id: "hamburg-nj",
        name: "Hamburg",
        state: "NJ",
        zip: "07419",
        geography: "place",
        modeledPriceCents: 33_615_303,
        priceTiers: {
          lowerCents: 26_016_258,
          higherCents: 45_342_963,
          band: "indexable",
        },
        priceRangeLowCents: 30_673_900,
        priceRangeHighCents: 36_556_600,
        dataMode: "real",
        sourceLabel: "ACS",
        sourceDate: "2027-01-01",
        qualityLabel: "Modeled estimate.",
      },
      dataMode: "real",
      attribution: ["Source: U.S. Census Bureau."],
      freshness: { updatedAt: "2027-01-01", vintages: [] },
      verdictBand: "fits-but-tight",
      verdictLabel: "Fits, but tight",
      monthlyBudgetCents: 350_000,
      lenderMonthlyCents: 306_330,
      owningMonthlyCents: 348_349,
      utilitiesCents: 40_872,
      owningWithUtilitiesCents: 389_221,
      monthlyDeltaCents: -1_651,
      cashCents: 5_000_000,
      minimumCashCents: 3_324_871,
      cashGapCents: 0,
      priceCents: 33_615_303,
      priceSource: "modeled",
      priceTier: "typical",
      downPaymentCents: 4_000_000,
      loanCents: 29_615_303,
      closingCents: 840_383,
      bufferCents: 500_000,
      reserveCents: 918_990,
      breakdown: {
        principalAndInterestCents: 210_000,
        taxCents: 71_275,
        insuranceCents: 9_427,
        pmiCents: 0,
        hoaCents: null,
        maintenanceCents: 42_019,
      },
      assumptions: {
        rateBps: 721,
        termMonths: 360,
        maintenanceBps: 150,
        closingBps: 250,
        pmiBps: 0,
        utilitiesSource: "place-seed",
        registry: [],
        sourceLabel: "ACS",
        sourceDate: "2027-01-01",
      },
      nearby: [],
      nearbyRadiusMiles: 50,
      farther: [],
      fartherRadiusMiles: null,
      nearbyMinSavingCents: 5_000,
      ...overrides,
    }) as CalculateResponse;

  it("renders three segments and emits tier changes", async () => {
    const wrapper = mount(VerdictResult, { props: { result: fixture() } });
    const radios = wrapper.findAll('[role="radio"]');
    expect(radios.map((radio) => radio.text())).toEqual([
      "Lower",
      "Typical",
      "Higher",
    ]);
    expect(radios[1]?.attributes("aria-checked")).toBe("true");
    expect(wrapper.text()).toContain("Home price level");
    expect(wrapper.text()).toContain("not size or bedrooms");
    await radios[0]?.trigger("click");
    expect(wrapper.emitted("tierChange")).toEqual([["lower"]]);
  });

  it("names the tier basis in the price line and share text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const wrapper = mount(VerdictResult, {
      props: {
        result: fixture({ priceTier: "lower", priceCents: 26_016_258 }),
      },
    });
    expect(wrapper.text()).toContain(
      "Lower-priced homes: modeled lower quartile",
    );
    const copy = wrapper
      .findAll("button")
      .find((button) => button.text().includes("Copy summary"));
    await copy?.trigger("click");
    expect(writeText.mock.calls[0]?.[0]).toContain(
      "Lower-priced homes modeled price: $260,163",
    );
  });

  it("hides the selector for sample data and names your-price status", () => {
    const sample = mount(VerdictResult, {
      props: { result: fixture({ dataMode: "sample" }) },
    });
    expect(sample.findAll('[role="radio"]')).toHaveLength(0);
    const yours = mount(VerdictResult, {
      props: { result: fixture({ priceSource: "yours" }) },
    });
    expect(yours.findAll('[role="radio"]')).toHaveLength(0);
    expect(yours.text()).toContain("Using your price.");
  });
});
