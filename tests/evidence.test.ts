import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(join(process.cwd(), path), "utf8")) as T;
}

interface Place {
  id: string;
  name: string;
  state: string;
  censusRegion: string;
  status: string;
  launchReady: boolean;
  geoid: string | null;
  gates: Record<string, string>;
}

interface LaunchPlaces {
  candidateCountExcludingToolOnly: number;
  places: Place[];
}

interface EvidenceGates {
  modelledPrice: {
    gates: {
      relativeMarginOfErrorIndexableMax: number;
      relativeMarginOfErrorToolOnlyMax: number;
      cvRole: string;
    };
  };
  insurance: {
    bandsBpsOfModeledPricePerYear: {
      low: number;
      typical: number;
      high: number;
    };
  };
  pmi: {
    annualBpsOfLoanByLtv: Array<{
      ltvMinExclusive: number;
      ltvMaxInclusive: number;
      bps: number;
    }>;
  };
  closingCosts: {
    status: string;
    nationalPlanningRangeBpsOfPrice: {
      min: number;
      max: number;
      default: number;
    };
    representativeStateAuthoritiesVerified: string[];
  };
}

const launch = readJson<LaunchPlaces>("data/launch-places.json");
const evidence = readJson<EvidenceGates>("data/evidence-gates.json");
const candidates = launch.places.filter(
  (place) => place.status !== "tool-only",
);

describe("launch place candidates (#119)", () => {
  it("keeps 25-50 provisional candidates with unique ids", () => {
    expect(candidates.length).toBeGreaterThanOrEqual(25);
    expect(candidates.length).toBeLessThanOrEqual(50);
    expect(launch.candidateCountExcludingToolOnly).toBe(candidates.length);
    expect(new Set(launch.places.map((place) => place.id)).size).toBe(
      launch.places.length,
    );
  });

  it("keeps Hamburg tool-only and nothing launch-ready with pending gates", () => {
    const hamburg = launch.places.find((place) => place.id === "hamburg-nj");
    expect(hamburg?.status).toBe("tool-only");
    expect(hamburg?.launchReady).toBe(false);
    for (const place of launch.places) {
      const gatesPass = Object.values(place.gates).every(
        (gate) => gate === "pass",
      );
      if (!gatesPass) expect(place.launchReady).toBe(false);
      // SERP review has not been run; it must not be silently marked done.
      expect(place.gates.serpReview).not.toBe("pass");
      // GEOID comes from the pipeline, never guessed here.
      expect(place.geoid).toBeNull();
    }
  });

  it("spans all four Census regions and at least 15 states, no state dominant", () => {
    expect(new Set(candidates.map((place) => place.censusRegion))).toEqual(
      new Set(["Northeast", "Midwest", "South", "West"]),
    );
    const byState = new Map<string, number>();
    for (const place of candidates) {
      byState.set(place.state, (byState.get(place.state) ?? 0) + 1);
    }
    expect(byState.size).toBeGreaterThanOrEqual(15);
    for (const count of byState.values()) {
      expect(count / candidates.length).toBeLessThanOrEqual(0.2);
    }
  });
});

describe("evidence gates (#118)", () => {
  it("orders ratified relative-MOE thresholds indexable < tool-only < 1", () => {
    const gates = evidence.modelledPrice.gates;
    expect(gates.relativeMarginOfErrorIndexableMax).toBeGreaterThan(0);
    expect(gates.relativeMarginOfErrorIndexableMax).toBeLessThan(
      gates.relativeMarginOfErrorToolOnlyMax,
    );
    expect(gates.relativeMarginOfErrorToolOnlyMax).toBeLessThan(1);
    // CV is a diagnostic only since the Jan 1, 2027 ratification;
    // it must not come back as a second gate.
    expect(gates.cvRole).toBe("diagnostic-only-not-a-gate");
  });

  it("keeps insurance bands ordered and positive", () => {
    const bands = evidence.insurance.bandsBpsOfModeledPricePerYear;
    expect(bands.low).toBeGreaterThan(0);
    expect(bands.low).toBeLessThan(bands.typical);
    expect(bands.typical).toBeLessThan(bands.high);
  });

  it("steps PMI up with LTV and only above 80 percent LTV", () => {
    const matrix = evidence.pmi.annualBpsOfLoanByLtv;
    expect(matrix[0]?.ltvMinExclusive).toBe(80);
    for (let index = 1; index < matrix.length; index += 1) {
      expect(matrix[index]?.ltvMinExclusive).toBe(
        matrix[index - 1]?.ltvMaxInclusive,
      );
      expect(matrix[index]?.bps).toBeGreaterThan(matrix[index - 1]?.bps ?? 0);
    }
  });

  it("marks closing coverage incomplete until 50 states are verified", () => {
    expect(evidence.closingCosts.status).toContain("incomplete");
    expect(
      evidence.closingCosts.representativeStateAuthoritiesVerified.length,
    ).toBeLessThan(50);
    const range = evidence.closingCosts.nationalPlanningRangeBpsOfPrice;
    expect(range.default).toBeGreaterThanOrEqual(range.min);
    expect(range.default).toBeLessThanOrEqual(range.max);
  });
});
