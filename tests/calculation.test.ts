import { describe, expect, it } from "vitest";
import { DEFAULT_REQUEST, isCalculateRequest } from "#shared/contracts";
import {
  calculatePlace,
  monthlyPayment,
  verdictFor,
} from "../server/utils/calculation";
import { findPlace, searchPlaces } from "../server/utils/places";

describe("Hamburg calculation", () => {
  it("produces the approved sample stretch verdict in pure cents", () => {
    const hamburg = findPlace("hamburg-nj");
    expect(hamburg).toBeDefined();
    const result = calculatePlace(hamburg!, DEFAULT_REQUEST);
    expect(result.verdictBand).toBe("stretch");
    expect(result.owningMonthlyCents).toBeGreaterThan(350_000);
    expect(result.owningMonthlyCents).toBeLessThanOrEqual(385_000);
    expect(result.lenderMonthlyCents).toBeLessThan(result.owningMonthlyCents);
    expect(result.cashGapCents).toBe(0);
    expect(result.nearby[0]?.place.name).toBe("Allentown");
    expect(Number.isInteger(result.owningMonthlyCents)).toBe(true);
  });

  it("matches the Hamburg golden numbers exactly in cents", () => {
    // Golden: Stretch, owning $3,727/mo, lender $3,274/mo,
    // minimum cash $35,108. Any change here must be justified in the
    // PR that changes it.
    const result = calculatePlace(findPlace("hamburg-nj")!, DEFAULT_REQUEST);
    expect(result.verdictBand).toBe("stretch");
    expect(result.owningMonthlyCents).toBe(372_746);
    expect(result.lenderMonthlyCents).toBe(327_371);
    expect(result.minimumCashCents).toBe(3_510_830);
    expect(result.nearbyRadiusMiles).toBe(50);
    const allentown = result.nearby[0]!;
    expect(allentown.place.id).toBe("allentown-pa");
    expect(allentown.crossState).toBe(true);
    expect(allentown.crossStateNote).toContain("Different state");
    const sussex = result.nearby.find((n) => n.place.id === "sussex-nj");
    expect(sussex?.crossState).toBe(false);
    expect(sussex?.crossStateNote).toBeNull();
  });

  it("handles zero rate and zero loan without NaN", () => {
    expect(monthlyPayment(360_000, 0)).toBe(1_000);
    expect(monthlyPayment(0, 721)).toBe(0);
  });

  it("uses 10 percent stretch and 5 percent cash-close bands", () => {
    expect(verdictFor(385_000, 350_000, 100, 100)).toBe("stretch");
    expect(verdictFor(385_001, 350_000, 100, 100)).toBe("over-budget");
    expect(verdictFor(300_000, 350_000, 95, 100)).toBe("close-on-cash");
    expect(verdictFor(300_000, 350_000, 94, 100)).toBe("not-yet-cash");
  });

  it("rejects malformed, fractional, and out-of-range requests", () => {
    expect(isCalculateRequest(null)).toBe(false);
    expect(isCalculateRequest({ ...DEFAULT_REQUEST, cashCents: 1.5 })).toBe(
      false,
    );
    expect(
      isCalculateRequest({ ...DEFAULT_REQUEST, monthlyBudgetCents: -1 }),
    ).toBe(false);
    expect(isCalculateRequest({ ...DEFAULT_REQUEST, hoaCents: "200" })).toBe(
      false,
    );
    // Utilities may be omitted or null (seed fallback); a present
    // value must still be valid integer cents.
    const { utilitiesCents: _omitted, ...withoutUtilities } = DEFAULT_REQUEST;
    expect(isCalculateRequest(withoutUtilities)).toBe(true);
    expect(
      isCalculateRequest({ ...DEFAULT_REQUEST, utilitiesCents: null }),
    ).toBe(true);
    expect(isCalculateRequest({ ...DEFAULT_REQUEST, utilitiesCents: -1 })).toBe(
      false,
    );
    expect(
      isCalculateRequest({ ...DEFAULT_REQUEST, utilitiesCents: 1.5 }),
    ).toBe(false);
  });

  it("searches by ZIP and returns empty for unknown places", () => {
    expect(searchPlaces("07419")[0]?.id).toBe("hamburg-nj");
    expect(searchPlaces("not a place")).toEqual([]);
    expect(searchPlaces("")).toEqual([]);
  });
});
