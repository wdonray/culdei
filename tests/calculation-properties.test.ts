import { describe, expect, it } from "vitest";
import { DEFAULT_REQUEST, isCalculateRequest } from "#shared/contracts";
import type { CalculateRequest } from "#shared/contracts";
import {
  calculatePlace,
  monthlyPayment,
  verdictFor,
} from "../server/utils/calculation";
import { findPlace, PLACES, type PlaceRecord } from "../server/utils/places";
import { cashBand, monthlyBand } from "~/composables/verdict";

// Deterministic LCG: property-style coverage without a new dependency
// and without flaky random seeds in CI.
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

function randomRequest(rand: () => number): CalculateRequest {
  return {
    placeId: "hamburg-nj",
    monthlyBudgetCents: 10_000 + Math.floor(rand() * 4_990_000),
    cashCents: Math.floor(rand() * 100_000_000),
    rateBps: Math.floor(rand() * 2_001),
    utilitiesCents: Math.floor(rand() * 500_000),
    hoaCents: rand() < 0.5 ? null : Math.floor(rand() * 500_000),
  };
}

const hamburg = findPlace("hamburg-nj")!;

describe("exact band boundaries (integer, frontend/backend agree)", () => {
  it("stretch ends exactly at +10%, to the cent, odd budgets included", () => {
    // Regression: frontend rounded budget * 1.1, so budget 350005
    // called owning 385006 "stretch"; that is over +10%.
    expect(monthlyBand(385_006, 350_005)).toBe("out-of-reach");
    expect(verdictFor(385_006, 350_005, 100, 100)).toBe("over-budget");
    expect(monthlyBand(385_005, 350_005)).toBe("stretch");
    expect(monthlyBand(385_000, 350_000)).toBe("stretch");
    expect(verdictFor(385_000, 350_000, 100, 100)).toBe("stretch");
    expect(verdictFor(385_001, 350_000, 100, 100)).toBe("over-budget");
  });

  it("comfortable ends exactly at 90% and tight at budget", () => {
    expect(verdictFor(315_000, 350_000, 100, 100)).toBe("fits-comfortably");
    expect(verdictFor(315_001, 350_000, 100, 100)).toBe("fits-but-tight");
    expect(verdictFor(350_000, 350_000, 100, 100)).toBe("fits-but-tight");
    expect(verdictFor(350_001, 350_000, 100, 100)).toBe("stretch");
  });

  it("cash close ends exactly at 5% shortfall, odd totals included", () => {
    expect(cashBand(95_000, 100_000)).toBe("close");
    expect(cashBand(94_999, 100_000)).toBe("a-ways-off");
    // Needed 100001: 5% is 5000.05, so a 5000 gap is close, 5001 not.
    expect(cashBand(95_001, 100_001)).toBe("close");
    expect(cashBand(95_000, 100_001)).toBe("a-ways-off");
    expect(verdictFor(1, 350_000, 95_001, 100_001)).toBe("close-on-cash");
    expect(verdictFor(1, 350_000, 95_000, 100_001)).toBe("not-yet-cash");
  });

  it("zero or negative budget is never comfortable", () => {
    expect(verdictFor(100, 0, 100, 100)).toBe("over-budget");
    expect(monthlyBand(100, 0)).toBe("out-of-reach");
    expect(monthlyBand(100, -5)).toBe("out-of-reach");
  });

  it("frontend and backend monthly bands agree across random cents", () => {
    const rand = lcg(126);
    for (let i = 0; i < 2_000; i += 1) {
      const budget = 10_000 + Math.floor(rand() * 4_990_000);
      const owning = Math.floor(rand() * 6_000_000);
      const front = monthlyBand(owning, budget);
      const back = verdictFor(owning, budget, 100, 100);
      const backCoarse =
        back === "stretch"
          ? "stretch"
          : back === "over-budget"
            ? "out-of-reach"
            : "comfortable";
      expect(front).toBe(backCoarse);
    }
  });
});

describe("PMI exact 80% LTV boundary", () => {
  const placeAt = (modeledPriceCents: number): PlaceRecord => ({
    ...hamburg,
    modeledPriceCents,
  });
  const rich: CalculateRequest = {
    ...DEFAULT_REQUEST,
    cashCents: 100_000_000,
  };

  // Cash tuned so cash-for-down is exactly $200.00 (20% of the
  // $1,000.01 price, rounded down): closing + buffer + reserve
  // come from a probe calculation, whose reserve is stable.
  const cashForDown = (place: PlaceRecord, downCents: number): number => {
    const probe = calculatePlace(place, rich);
    return (
      downCents + probe.closingCents + probe.bufferCents + probe.reserveCents
    );
  };

  it("charges PMI when rounded 20% down still leaves LTV over 80%", () => {
    const place = placeAt(100_001);
    const result = calculatePlace(place, {
      ...rich,
      cashCents: cashForDown(place, 20_000),
    });
    expect(result.downPaymentCents).toBe(20_000);
    expect(result.loanCents).toBe(80_001);
    expect(result.breakdown.pmiCents).toBeGreaterThan(0);
  });

  it("charges no PMI at or under 80% LTV", () => {
    const exactPlace = placeAt(100_000);
    const exact = calculatePlace(exactPlace, {
      ...rich,
      cashCents: cashForDown(exactPlace, 20_000),
    });
    expect(exact.loanCents).toBe(80_000);
    expect(exact.breakdown.pmiCents).toBe(0);
    const underPlace = placeAt(99_999);
    const under = calculatePlace(underPlace, {
      ...rich,
      cashCents: cashForDown(underPlace, 20_000),
    });
    expect(under.loanCents * 5).toBeLessThanOrEqual(99_999 * 4);
    expect(under.breakdown.pmiCents).toBe(0);
  });
});

describe("cash solver minimality and composition", () => {
  it("minimum cash is exact: one cent less leaves a one-cent gap", () => {
    for (const place of PLACES) {
      const at = calculatePlace(place, DEFAULT_REQUEST);
      const exact = calculatePlace(place, {
        ...DEFAULT_REQUEST,
        cashCents: at.minimumCashCents,
      });
      expect(exact.cashGapCents).toBe(0);
      const short = calculatePlace(place, {
        ...DEFAULT_REQUEST,
        cashCents: at.minimumCashCents - 1,
      });
      expect(short.cashGapCents).toBe(1);
      // Composition: down (3% floor) + closing + buffer + reserve.
      expect(
        exact.downPaymentCents +
          exact.closingCents +
          exact.bufferCents +
          exact.reserveCents,
      ).toBe(exact.minimumCashCents);
      expect(exact.downPaymentCents).toBe(
        Math.round((place.modeledPriceCents * 300) / 10_000),
      );
    }
  });

  it("no 20% down cap: excess cash can own the home outright (#187)", () => {
    const result = calculatePlace(hamburg, {
      ...DEFAULT_REQUEST,
      cashCents: 100_000_000,
    });
    expect(result.downPaymentCents).toBe(hamburg.modeledPriceCents);
    expect(result.loanCents).toBe(0);
    expect(result.breakdown.pmiCents).toBe(0);
    expect(result.breakdown.principalAndInterestCents).toBe(0);
  });

  it("35% down is expressible and PMI-free (#187)", () => {
    const price = 61_000_000;
    const probe = calculatePlace(hamburg, {
      ...DEFAULT_REQUEST,
      priceCents: price,
      cashCents: 100_000_000,
    });
    const down35 = Math.round(price * 0.35);
    const result = calculatePlace(hamburg, {
      ...DEFAULT_REQUEST,
      priceCents: price,
      cashCents:
        down35 + probe.closingCents + probe.bufferCents + probe.reserveCents,
    });
    expect(result.priceSource).toBe("yours");
    expect(result.priceCents).toBe(price);
    expect(result.downPaymentCents).toBe(down35);
    expect(result.loanCents).toBe(price - down35);
    expect(result.breakdown.pmiCents).toBe(0);
    // Nearby stays on modeled prices, never your price.
    for (const nearby of result.nearby) {
      expect(nearby.place.modeledPriceCents).not.toBe(price);
    }
  });

  it("your price scales tax and insurance at the effective rate", () => {
    const doubled = calculatePlace(hamburg, {
      ...DEFAULT_REQUEST,
      priceCents: hamburg.modeledPriceCents * 2,
    });
    const base = calculatePlace(hamburg, DEFAULT_REQUEST);
    // Within a cent of double: monthly rounding of the annual anchor.
    expect(
      Math.abs(doubled.breakdown.taxCents - base.breakdown.taxCents * 2),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(
        doubled.breakdown.insuranceCents - base.breakdown.insuranceCents * 2,
      ),
    ).toBeLessThanOrEqual(1);
    expect(base.priceSource).toBe("modeled");
    expect(base.priceCents).toBe(hamburg.modeledPriceCents);
  });
});

describe("monotonicity properties (deterministic random requests)", () => {
  it("more cash never raises monthly cost or the cash gap", () => {
    const rand = lcg(42);
    for (let i = 0; i < 300; i += 1) {
      const base = randomRequest(rand);
      const more = {
        ...base,
        cashCents: Math.min(100_000_000, base.cashCents + 1_000_000),
      };
      const a = calculatePlace(hamburg, base);
      const b = calculatePlace(hamburg, more);
      expect(b.owningMonthlyCents).toBeLessThanOrEqual(a.owningMonthlyCents);
      expect(b.cashGapCents).toBeLessThanOrEqual(a.cashGapCents);
      expect(b.downPaymentCents).toBeGreaterThanOrEqual(a.downPaymentCents);
      expect(b.minimumCashCents).toBe(a.minimumCashCents);
    }
  });

  it("higher rate never lowers monthly cost; HOA adds exactly", () => {
    const rand = lcg(7);
    for (let i = 0; i < 300; i += 1) {
      const base = randomRequest(rand);
      const a = calculatePlace(hamburg, base);
      const dearer = calculatePlace(hamburg, {
        ...base,
        rateBps: Math.min(2_000, base.rateBps + 100),
      });
      expect(dearer.owningMonthlyCents).toBeGreaterThanOrEqual(
        a.owningMonthlyCents,
      );
      const hoa = calculatePlace(hamburg, { ...base, hoaCents: 12_345 });
      const noHoa = calculatePlace(hamburg, { ...base, hoaCents: null });
      expect(hoa.owningMonthlyCents - noHoa.owningMonthlyCents).toBe(12_345);
      expect(hoa.lenderMonthlyCents).toBe(noHoa.lenderMonthlyCents);
    }
  });

  it("utilities sit below the owning total and override wins", () => {
    const rand = lcg(99);
    for (let i = 0; i < 200; i += 1) {
      const base = randomRequest(rand);
      const result = calculatePlace(hamburg, base);
      expect(result.utilitiesCents).toBe(base.utilitiesCents);
      expect(result.owningWithUtilitiesCents).toBe(
        result.owningMonthlyCents + base.utilitiesCents!,
      );
      const zero = calculatePlace(hamburg, { ...base, utilitiesCents: 0 });
      expect(zero.owningMonthlyCents).toBe(result.owningMonthlyCents);
      expect(zero.owningWithUtilitiesCents).toBe(zero.owningMonthlyCents);
    }
  });

  it("higher price never lowers monthly cost, all else equal", () => {
    let previous = -1;
    for (const price of [5_000_000, 15_000_000, 36_300_000, 80_000_000]) {
      const result = calculatePlace(
        { ...hamburg, modeledPriceCents: price },
        DEFAULT_REQUEST,
      );
      expect(result.owningMonthlyCents).toBeGreaterThan(previous);
      previous = result.owningMonthlyCents;
    }
  });

  it("every money field is integer cents across random requests", () => {
    const rand = lcg(2027);
    for (let i = 0; i < 200; i += 1) {
      const result = calculatePlace(hamburg, randomRequest(rand));
      const money = [
        result.lenderMonthlyCents,
        result.owningMonthlyCents,
        result.utilitiesCents,
        result.owningWithUtilitiesCents,
        result.minimumCashCents,
        result.cashGapCents,
        result.downPaymentCents,
        result.loanCents,
        result.closingCents,
        result.reserveCents,
        result.breakdown.principalAndInterestCents,
        result.breakdown.taxCents,
        result.breakdown.insuranceCents,
        result.breakdown.pmiCents,
        result.breakdown.maintenanceCents,
      ];
      for (const cents of money) {
        expect(Number.isInteger(cents)).toBe(true);
        expect(Number.isSafeInteger(cents)).toBe(true);
        expect(cents).toBeGreaterThanOrEqual(0);
      }
      // Two totals: lender excludes maintenance and HOA.
      expect(result.owningMonthlyCents).toBe(
        result.lenderMonthlyCents +
          result.breakdown.maintenanceCents +
          (result.breakdown.hoaCents ?? 0),
      );
    }
  });
});

describe("amortization golden vectors", () => {
  it("matches known 30-year payments to the cent", () => {
    // $300,000 at 6.00% for 360 months is $1,798.65.
    expect(monthlyPayment(30_000_000, 600)).toBe(179_865);
    // $100,000 at 7.21% is $679.47 (standard amortization table math).
    expect(monthlyPayment(10_000_000, 721)).toBe(67_947);
    expect(monthlyPayment(36_000_000, 0)).toBe(100_000);
    expect(monthlyPayment(0, 2_000)).toBe(0);
    expect(monthlyPayment(-5, 721)).toBe(0);
  });

  it("payment covers principal over the term at contract rate bounds", () => {
    for (const rateBps of [0, 1, 721, 2_000]) {
      const payment = monthlyPayment(36_300_000, rateBps);
      expect(payment * 360).toBeGreaterThanOrEqual(36_300_000 - 180);
    }
  });
});

describe("contract bounds", () => {
  it("accepts exact bounds and rejects one step outside", () => {
    const at = (patch: Partial<CalculateRequest>) =>
      isCalculateRequest({ ...DEFAULT_REQUEST, ...patch });
    expect(at({ monthlyBudgetCents: 10_000 })).toBe(true);
    expect(at({ monthlyBudgetCents: 9_999 })).toBe(false);
    expect(at({ monthlyBudgetCents: 5_000_000 })).toBe(true);
    expect(at({ monthlyBudgetCents: 5_000_001 })).toBe(false);
    expect(at({ cashCents: 0 })).toBe(true);
    expect(at({ cashCents: 100_000_000 })).toBe(true);
    expect(at({ cashCents: 100_000_001 })).toBe(false);
    expect(at({ rateBps: 0 })).toBe(true);
    expect(at({ rateBps: 2_000 })).toBe(true);
    expect(at({ rateBps: 2_001 })).toBe(false);
    expect(at({ rateBps: -1 })).toBe(false);
    expect(at({ utilitiesCents: 500_000 })).toBe(true);
    expect(at({ utilitiesCents: 500_001 })).toBe(false);
    expect(at({ hoaCents: 500_000 })).toBe(true);
    expect(at({ hoaCents: 500_001 })).toBe(false);
    expect(at({ cashCents: Number.NaN })).toBe(false);
    expect(at({ cashCents: Number.POSITIVE_INFINITY })).toBe(false);
  });
});
