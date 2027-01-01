import { describe, expect, it } from "vitest";
import {
  resolveUtilities,
  validateAssumptions,
  type AssumptionEntry,
} from "../server/utils/assumptions";
import { DEFAULT_REQUEST } from "#shared/contracts";
import { calculatePlace } from "../server/utils/calculation";
import { findPlace } from "../server/utils/places";

const entry = (overrides: Partial<AssumptionEntry> = {}): AssumptionEntry => ({
  key: "utilities",
  valueCents: 28_500,
  valueBps: null,
  sourceLabel: "Sample seed",
  sourceDate: "2026-12-31",
  confidence: "low",
  editable: true,
  ...overrides,
});

describe("assumptions registry validation", () => {
  it("accepts pure integer cents or basis points with provenance", () => {
    expect(
      validateAssumptions([
        entry(),
        entry({ key: "mortgage-rate", valueCents: null, valueBps: 721 }),
        entry({ key: "hoa", valueCents: null }),
      ]),
    ).toEqual([]);
  });

  it("rejects missing provenance, fractional, and ambiguous values", () => {
    const codes = (entries: AssumptionEntry[]) =>
      validateAssumptions(entries).map((issue) => issue.code);
    expect(codes([entry({ sourceLabel: " " })])).toContain("missing-source");
    expect(codes([entry({ sourceDate: "December 2026" })])).toContain(
      "invalid-source-date",
    );
    expect(codes([entry({ sourceDate: "2026-02-30" })])).toContain(
      "invalid-source-date",
    );
    expect(codes([entry({ valueCents: 28_500.5 })])).toContain("non-integer");
    expect(codes([entry({ valueCents: -1 })])).toContain("out-of-range");
    expect(codes([entry({ valueBps: 100 })])).toContain("both-values");
    expect(codes([entry({ valueCents: null })])).toContain("missing-value");
    expect(codes([entry(), entry()])).toContain("duplicate-key");
  });
});

describe("utilities fallback chain", () => {
  it("lets the user override win, including explicit zero", () => {
    expect(
      resolveUtilities({ userOverrideCents: 0, placeSeedCents: 30_000 }),
    ).toEqual({ cents: 0, source: "user-override", confidence: "high" });
    expect(
      resolveUtilities({ userOverrideCents: 41_000, placeSeedCents: 30_000 })
        ?.cents,
    ).toBe(41_000);
  });

  it("walks place, state, national, then built-in default", () => {
    expect(resolveUtilities({ placeSeedCents: 30_000 })?.source).toBe(
      "place-seed",
    );
    expect(
      resolveUtilities({ placeSeedCents: null, stateSeedCents: 27_000 })
        ?.source,
    ).toBe("state-seed");
    expect(resolveUtilities({ nationalSeedCents: 25_000 })?.source).toBe(
      "national-seed",
    );
    expect(resolveUtilities({ builtInDefaultCents: 28_500 })?.source).toBe(
      "built-in-default",
    );
  });

  it("skips invalid seeds and fails only after every source fails", () => {
    expect(
      resolveUtilities({
        placeSeedCents: -5,
        stateSeedCents: 27_000.5,
        nationalSeedCents: Number.NaN,
        builtInDefaultCents: 28_500,
      }),
    ).toEqual({
      cents: 28_500,
      source: "built-in-default",
      confidence: "low",
    });
    expect(resolveUtilities({})).toBeNull();
    expect(
      resolveUtilities({ userOverrideCents: null, placeSeedCents: null }),
    ).toBeNull();
  });
});

describe("calculation wiring", () => {
  it("serves a validated registry with source, date, and confidence", () => {
    const hamburg = findPlace("hamburg-nj")!;
    const result = calculatePlace(hamburg, DEFAULT_REQUEST);
    expect(validateAssumptions(result.assumptions.registry)).toEqual([]);
    // Blank utilities means "use the estimate", not a user override.
    expect(result.assumptions.utilitiesSource).toBe("built-in-default");
    const overridden = calculatePlace(hamburg, {
      ...DEFAULT_REQUEST,
      utilitiesCents: 31_000,
    });
    expect(overridden.utilitiesCents).toBe(31_000);
    expect(overridden.assumptions.utilitiesSource).toBe("user-override");
    const rate = result.assumptions.registry.find(
      (item) => item.key === "mortgage-rate",
    );
    expect(rate?.valueBps).toBe(721);
    expect(rate?.editable).toBe(true);
    expect(rate?.sourceLabel).toContain("Not a lender quote");
    for (const item of result.assumptions.registry) {
      expect(item.sourceLabel.length).toBeGreaterThan(0);
      expect(item.sourceDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("falls back to the labeled sample seed when utilities are omitted", () => {
    const hamburg = findPlace("hamburg-nj")!;
    const { utilitiesCents: _omitted, ...withoutUtilities } = DEFAULT_REQUEST;
    const result = calculatePlace(hamburg, withoutUtilities);
    expect(result.utilitiesCents).toBe(28_500);
    expect(result.assumptions.utilitiesSource).toBe("built-in-default");
    const utilities = result.assumptions.registry.find(
      (item) => item.key === "utilities",
    );
    expect(utilities?.confidence).toBe("low");
    expect(utilities?.sourceLabel).toContain("sample seed");
  });

  it("keeps an explicit zero utilities override", () => {
    const hamburg = findPlace("hamburg-nj")!;
    const result = calculatePlace(hamburg, {
      ...DEFAULT_REQUEST,
      utilitiesCents: 0,
    });
    expect(result.utilitiesCents).toBe(0);
    expect(result.owningWithUtilitiesCents).toBe(result.owningMonthlyCents);
  });
});
