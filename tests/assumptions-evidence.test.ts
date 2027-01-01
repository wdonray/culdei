import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACS_BINS,
  binsFromCounts,
  interpolatedMedian,
  pmiBpsForLtvBps,
  pmiMonthlyCents,
  resolveAssumptionFallback,
} from "../server/utils/assumptions-evidence";
import { calculatePlace } from "../server/utils/calculation";
import { findPlace, PLACES } from "../server/utils/places";
import { DEFAULT_REQUEST } from "#shared/contracts";

interface Snapshot {
  status: string;
  origins: { table: string; url: string; sha256: string }[];
  decisions: { input: string; verdict: string; blocked: string }[];
  hamburg: {
    resolved: {
      tax: { cents: number; level: string };
      insurance: { cents: number; level: string };
      utilitiesBasketMonthlyCents: number;
    };
    sampleImpact: {
      displayedOwningMonthlyCents: number;
      displayedLenderMonthlyCents: number;
      displayedMinimumCashCents: number;
      sampleLoanCents: number;
      sampleLtvBps: number;
      deltasMonthlyCents: Record<string, number>;
    };
  };
  seedLabelAudit: {
    placeId: string;
    seedAnnualTaxCents: number;
    seedEqualsAcsMedian: boolean;
  }[];
  candidates: {
    count: number;
    taxPassingGate: number;
    insurancePassingGate: number;
  };
}

const snapshot = JSON.parse(
  readFileSync(join(process.cwd(), "data/assumptions-evidence.json"), "utf8"),
) as Snapshot;

describe("assumption fallback order", () => {
  it("lets the user override win, including explicit zero", () => {
    expect(
      resolveAssumptionFallback([
        { level: "place", valueCents: 30_000 },
        { level: "user-override", valueCents: 0 },
      ]),
    ).toEqual({ cents: 0, level: "user-override" });
  });

  it("walks place, county, state, national, built-in in order", () => {
    const chain = (levels: string[]) =>
      resolveAssumptionFallback(
        levels.map((level) => ({
          level: level as never,
          valueCents: 10_000,
        })),
      )?.level;
    expect(chain(["national", "county", "place"])).toBe("place");
    expect(chain(["national", "state", "county"])).toBe("county");
    expect(chain(["built-in-default", "national", "state"])).toBe("state");
    expect(chain(["built-in-default", "national"])).toBe("national");
    expect(chain(["built-in-default"])).toBe("built-in-default");
  });

  it("skips MOE-gate failures and invalid values, fails only at the end", () => {
    expect(
      resolveAssumptionFallback([
        {
          level: "place",
          valueCents: 80_000,
          relativeMoeBps: 6_000,
          gateMaxBps: 3_000,
        },
        {
          level: "county",
          valueCents: 113_027,
          relativeMoeBps: 730,
          gateMaxBps: 3_000,
        },
      ]),
    ).toEqual({ cents: 113_027, level: "county" });
    expect(
      resolveAssumptionFallback([
        { level: "place", valueCents: -1 },
        { level: "county", valueCents: 1.5 },
        { level: "state", valueCents: null },
      ]),
    ).toBeNull();
  });
});

describe("interpolated median from ACS bins", () => {
  it("interpolates inside the median bin", () => {
    const median = interpolatedMedian(
      binsFromCounts(ACS_BINS.electricityMonthly, [10, 40, 30, 10, 5, 5]),
    );
    // Half of 100 is 50; cumulative reaches 50 at the top of the
    // $50-$99 bin, so the median is $100.
    expect(median?.cents).toBe(10_000);
    expect(median?.topCensored).toBe(false);
  });

  it("returns the floor and flags a top-censored median", () => {
    const median = interpolatedMedian(
      binsFromCounts(ACS_BINS.waterSewerYearly, [0, 5, 10, 10, 20, 60]),
    );
    expect(median?.cents).toBe(100_000);
    expect(median?.topCensored).toBe(true);
  });

  it("rejects an empty distribution", () => {
    expect(
      interpolatedMedian(binsFromCounts(ACS_BINS.gasMonthly, [])),
    ).toBeNull();
  });
});

describe("PMI LTV matrix boundaries", () => {
  it("is zero at and below 80% LTV and steps at each boundary", () => {
    expect(pmiBpsForLtvBps(7_999)).toBe(0);
    expect(pmiBpsForLtvBps(8_000)).toBe(0);
    expect(pmiBpsForLtvBps(8_001)).toBe(25);
    expect(pmiBpsForLtvBps(8_500)).toBe(25);
    expect(pmiBpsForLtvBps(8_501)).toBe(40);
    expect(pmiBpsForLtvBps(9_000)).toBe(40);
    expect(pmiBpsForLtvBps(9_001)).toBe(60);
    expect(pmiBpsForLtvBps(9_500)).toBe(60);
    expect(pmiBpsForLtvBps(9_501)).toBe(85);
    expect(pmiBpsForLtvBps(9_700)).toBe(85);
    expect(pmiBpsForLtvBps(10_000)).toBe(85);
  });

  it("matches the snapshot Hamburg PMI table", () => {
    expect(pmiMonthlyCents(35_211_000, 9_700)).toBe(24_941);
    expect(pmiMonthlyCents(29_040_000, 8_000)).toBe(0);
  });
});

describe("assumptions evidence snapshot (non-displayed)", () => {
  it("records hashed ACS origins and a verdict per input", () => {
    expect(snapshot.status).toBe("non-displayed-evidence");
    expect(snapshot.origins.map((origin) => origin.table)).toEqual([
      "B25103",
      "B25141",
      "B25132",
      "B25133",
      "B25134",
      "B25135",
    ]);
    for (const origin of snapshot.origins) {
      expect(origin.url).toContain("www2.census.gov");
      expect(origin.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(snapshot.decisions.map((decision) => decision.input)).toEqual([
      "property-tax",
      "home-insurance",
      "closing-costs",
      "mortgage-rate",
      "utilities",
      "pmi",
    ]);
    const rate = snapshot.decisions.find(
      (decision) => decision.input === "mortgage-rate",
    );
    expect(rate?.verdict).toBe("blocked-storage");
  });

  it("resolves Hamburg tax at place and insurance at county", () => {
    expect(snapshot.hamburg.resolved.tax).toEqual({
      cents: 855_300,
      level: "place",
    });
    expect(snapshot.hamburg.resolved.insurance.level).toBe("county");
    expect(snapshot.hamburg.resolved.insurance.cents).toBe(113_027);
    expect(snapshot.hamburg.resolved.utilitiesBasketMonthlyCents).toBe(40_872);
    expect(snapshot.candidates.count).toBe(45);
    expect(snapshot.candidates.taxPassingGate).toBe(45);
    expect(snapshot.candidates.insurancePassingGate).toBe(44);
  });

  it("keeps the displayed Hamburg sample byte-identical", () => {
    const result = calculatePlace(findPlace("hamburg-nj")!, DEFAULT_REQUEST);
    expect(result.owningMonthlyCents).toBe(372_746);
    expect(result.lenderMonthlyCents).toBe(327_371);
    expect(result.minimumCashCents).toBe(3_510_830);
    // Snapshot mirrors of the runtime sample cannot drift silently.
    expect(snapshot.hamburg.sampleImpact.displayedOwningMonthlyCents).toBe(
      result.owningMonthlyCents,
    );
    expect(snapshot.hamburg.sampleImpact.sampleLoanCents).toBe(
      result.loanCents,
    );
    expect(snapshot.hamburg.sampleImpact.sampleLtvBps).toBe(9_290);
    expect(
      snapshot.hamburg.sampleImpact.deltasMonthlyCents.owningTotalIfWired,
    ).toBe(-688);
  });

  it("audits seed labels against ACS medians", () => {
    for (const row of snapshot.seedLabelAudit) {
      const place = PLACES.find((item) => item.id === row.placeId)!;
      expect(row.seedAnnualTaxCents).toBe(place.annualTaxCents);
      // No seed may claim ACS provenance it does not have.
      expect(place.sourceLabel).not.toContain("ACS 2020-2024 plus FHFA");
      expect(place.sourceLabel).toContain("sample seed");
    }
    const hamburg = snapshot.seedLabelAudit.find(
      (row) => row.placeId === "hamburg-nj",
    );
    expect(hamburg?.seedEqualsAcsMedian).toBe(true);
    expect(
      snapshot.seedLabelAudit.filter((row) => row.seedEqualsAcsMedian),
    ).toHaveLength(1);
  });
});
