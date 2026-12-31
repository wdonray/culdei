import { describe, expect, it } from "vitest";
import {
  chooseGeography,
  evaluateEligibility,
  modeledPriceCents,
  toDisplayPrice,
  type PlaceObservation,
} from "../server/utils/eligibility";

function observation(
  overrides: Partial<PlaceObservation> = {},
): PlaceObservation {
  return {
    placeId: "example-nj",
    geography: "place",
    acsMedianCents: 30_000_000,
    marginOfErrorCents: 1_500_000, // 5% relative MOE
    fhfaIndexAtAcs: 100,
    fhfaIndexCurrent: 110,
    validationMedianCents: null,
    ...overrides,
  };
}

describe("modelled price", () => {
  it("moves the ACS median by FHFA index growth in integer cents", () => {
    expect(modeledPriceCents(30_000_000, 100, 110)).toBe(33_000_000);
    expect(modeledPriceCents(30_000_000, 110, 110)).toBe(30_000_000);
  });

  it("rejects non-positive, fractional, and non-finite inputs", () => {
    expect(modeledPriceCents(0, 100, 110)).toBeNull();
    expect(modeledPriceCents(30_000_000.5, 100, 110)).toBeNull();
    expect(modeledPriceCents(30_000_000, 0, 110)).toBeNull();
    expect(modeledPriceCents(30_000_000, 100, Number.NaN)).toBeNull();
    expect(
      modeledPriceCents(30_000_000, 100, Number.POSITIVE_INFINITY),
    ).toBeNull();
  });

  it("is monotonic in the index across a deterministic sweep", () => {
    let previous = 0;
    for (let index = 50; index <= 250; index += 7) {
      const price = modeledPriceCents(30_000_000, 100, index)!;
      expect(price).toBeGreaterThan(previous);
      expect(Number.isInteger(price)).toBe(true);
      previous = price;
    }
  });
});

describe("eligibility gates", () => {
  it("marks a tight estimate indexable with a propagated range", () => {
    const result = evaluateEligibility(observation());
    expect(result.status).toBe("indexable");
    expect(result.modeledPriceCents).toBe(33_000_000);
    expect(result.relativeMoeBps).toBe(500);
    expect(result.rangeLowCents).toBe(33_000_000 - 1_650_000);
    expect(result.rangeHighCents).toBe(33_000_000 + 1_650_000);
  });

  it("downgrades wide MOE to tool-only and very wide to ineligible", () => {
    const wide = evaluateEligibility(
      observation({ marginOfErrorCents: 6_000_000 }), // 20%
    );
    expect(wide.status).toBe("tool-only");
    expect(wide.reasons).toContain("margin-of-error-wide");

    const tooWide = evaluateEligibility(
      observation({ marginOfErrorCents: 12_000_000 }), // 40%
    );
    expect(tooWide.status).toBe("ineligible");
    expect(tooWide.modeledPriceCents).toBeNull();
    expect(toDisplayPrice(tooWide)).toBeNull();
  });

  it("treats missing MOE as unknown, never as zero uncertainty", () => {
    const result = evaluateEligibility(
      observation({ marginOfErrorCents: null }),
    );
    expect(result.status).toBe("tool-only");
    expect(result.relativeMoeBps).toBeNull();
    expect(result.rangeLowCents).toBeNull();
    expect(toDisplayPrice(result)?.uncertaintyLabel).toContain(
      "Range not yet published",
    );
  });

  it("rejects implausible index movement and bad estimates", () => {
    expect(
      evaluateEligibility(observation({ fhfaIndexCurrent: 400 })).status,
    ).toBe("ineligible");
    expect(
      evaluateEligibility(observation({ fhfaIndexCurrent: 40 })).reasons,
    ).toContain("index-movement-out-of-range");
    expect(
      evaluateEligibility(observation({ acsMedianCents: -1 })).status,
    ).toBe("ineligible");
    expect(
      evaluateEligibility(observation({ fhfaIndexAtAcs: 0 })).reasons,
    ).toContain("invalid-index");
  });

  it("downgrades on backtest error and never displays validation data", () => {
    const validationMedianCents = 27_500_000; // modelled 33.0M is 20% over
    const downgraded = evaluateEligibility(
      observation({ validationMedianCents: 26_400_000 }), // 25% over
    );
    expect(downgraded.status).toBe("tool-only");
    expect(downgraded.reasons).toContain("backtest-error-wide");

    const failed = evaluateEligibility(
      observation({ validationMedianCents: 20_000_000 }), // 65% over
    );
    expect(failed.status).toBe("ineligible");

    const display = toDisplayPrice(
      evaluateEligibility(observation({ validationMedianCents })),
    );
    expect(display).not.toBeNull();
    const serialized = JSON.stringify(display);
    expect(serialized).not.toContain(String(validationMedianCents));
    expect(serialized).not.toContain("validation");
    expect(Object.keys(display!)).not.toContain("acsMedianCents");
  });

  it("caps state-level fallback at tool-only", () => {
    const result = evaluateEligibility(observation({ geography: "state" }));
    expect(result.status).toBe("tool-only");
    expect(result.reasons).toContain("coarse-geography");
  });
});

describe("geography fallback", () => {
  it("uses the finest eligible geography", () => {
    const result = chooseGeography([
      observation({ geography: "county" }),
      observation({
        geography: "zcta",
        marginOfErrorCents: 15_000_000, // ineligible
      }),
      observation({ geography: "place" }),
    ]);
    expect(result?.geography).toBe("place");
    expect(result?.status).toBe("indexable");
  });

  it("widens when finer levels fail and reports total failure honestly", () => {
    const widened = chooseGeography([
      observation({ geography: "zcta", acsMedianCents: 0 }),
      observation({ geography: "place", acsMedianCents: 0 }),
      observation({ geography: "county" }),
    ]);
    expect(widened?.geography).toBe("county");

    const none = chooseGeography([
      observation({ geography: "place", acsMedianCents: 0 }),
    ]);
    expect(none?.status).toBe("ineligible");
    expect(none?.modeledPriceCents).toBeNull();
    expect(chooseGeography([])).toBeNull();
  });
});
