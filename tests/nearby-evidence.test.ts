import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_REQUEST } from "../shared/contracts";
import { calculatePlace } from "../server/utils/calculation";
import { findPlace } from "../server/utils/places";
import { selectNearby, type NearbyCandidate } from "../server/utils/nearby";
import {
  NEARBY_MIN_MONTHLY_SAVING_CENTS,
  costDriverDeltas,
  haversineMiles,
  monthlyOwningCost,
} from "../server/utils/nearby-evidence";

interface NearbyRow {
  geoid: string;
  name: string;
  state: string;
  distanceTenthsMile: number;
  monthlyOwningCents: number;
  monthlyDeltaCents: number;
  drivers: Record<string, number>;
  relativeMoeBps: number;
  ownerOccupiedUnits: number;
  crossState: boolean;
  crossStateNote: string | null;
}

interface OriginRecord {
  placeId: string;
  disposition: string;
  lat: number;
  lon: number;
  modelledPriceCents: number;
  monthlyOwning: { totalCents: number };
  nearbyRadiusMiles: number;
  fartherRadiusMiles: number | null;
  exhausted: boolean;
  nearby: NearbyRow[];
  farther: NearbyRow[];
  candidatePool: NearbyRow[];
}

const snapshot = JSON.parse(
  readFileSync("data/nearby-evidence.json", "utf8"),
) as {
  status: string;
  poolSize: number;
  poolFunnel: Record<string, number>;
  sources: { originFileSha256: string; originUrl: string }[];
  coverage: {
    expandedPoolAtLeast50Lower: Record<string, number>;
    evidenceOnlyPoolAtLeast50Lower: Record<string, number>;
    adaptiveRadius: { originsWithThreeShown: number };
    proposedLaunchSet: { origins: number; withThreeShown: number };
  };
  origins: OriginRecord[];
};

describe("haversine distance", () => {
  it("matches known great-circle values", () => {
    // One degree of latitude is about 69.09 miles.
    expect(haversineMiles(40, -74, 41, -74)).toBeCloseTo(69.09, 1);
    // Hamburg, NJ to Franklin, NJ internal points: about 2.9 miles.
    expect(
      haversineMiles(41.148763, -74.573416, 41.1106, -74.5896),
    ).toBeGreaterThan(2.5);
    expect(haversineMiles(41.148763, -74.573416, 41.148763, -74.573416)).toBe(
      0,
    );
  });
});

describe("monthly owning comparison basis", () => {
  it("components sum to the total and drivers sum to the delta", () => {
    const origin = monthlyOwningCost({
      modelledPriceCents: 33_615_303,
      annualTaxCents: 855_300,
      annualInsuranceCents: 113_027,
    });
    const candidate = monthlyOwningCost({
      modelledPriceCents: 28_110_537,
      annualTaxCents: 416_400,
      annualInsuranceCents: 110_100,
    });
    expect(origin.pmiCents).toBe(0);
    expect(origin.totalCents).toBe(
      origin.principalAndInterestCents +
        origin.taxCents +
        origin.insuranceCents +
        origin.pmiCents +
        origin.maintenanceCents,
    );
    const drivers = costDriverDeltas(candidate, origin);
    expect(drivers.totalCents).toBe(candidate.totalCents - origin.totalCents);
    expect(drivers.totalCents).toBe(
      drivers.priceCents +
        drivers.taxCents +
        drivers.insuranceCents +
        drivers.pmiCents +
        drivers.maintenanceCents,
    );
  });

  it("charges PMI below 20% down and none at 20%", () => {
    const inputs = {
      modelledPriceCents: 30_000_000,
      annualTaxCents: 360_000,
      annualInsuranceCents: 120_000,
    };
    expect(monthlyOwningCost(inputs).pmiCents).toBe(0);
    expect(
      monthlyOwningCost({ ...inputs, downPaymentBps: 300 }).pmiCents,
    ).toBeGreaterThan(0);
  });
});

describe("lower-cost threshold selection", () => {
  const candidate = (
    overrides: Partial<NearbyCandidate> & { placeId: string },
  ): NearbyCandidate => ({
    state: "NJ",
    distanceMiles: 10,
    monthlyDeltaCents: -10_000,
    relativeMoeBps: 1_000,
    ...overrides,
  });

  it("maxDeltaCents excludes barely-cheaper and pricier rows", () => {
    const pool = [
      candidate({ placeId: "much-cheaper", monthlyDeltaCents: -40_000 }),
      candidate({ placeId: "cheaper", monthlyDeltaCents: -20_000 }),
      candidate({ placeId: "just-cheaper", monthlyDeltaCents: -6_000 }),
      candidate({ placeId: "barely-cheaper", monthlyDeltaCents: -1_000 }),
      candidate({ placeId: "pricier", monthlyDeltaCents: 5_000 }),
    ];
    const selection = selectNearby(pool, {
      originState: "NJ",
      maxDeltaCents: -NEARBY_MIN_MONTHLY_SAVING_CENTS,
    });
    expect(selection.results.map((r) => r.candidate.placeId)).toEqual([
      "much-cheaper",
      "cheaper",
      "just-cheaper",
    ]);
    expect(selection.exhausted).toBe(false);
  });

  it("default selection without maxDeltaCents is unchanged", () => {
    const pool = [
      candidate({ placeId: "barely-cheaper", monthlyDeltaCents: -1_000 }),
      candidate({ placeId: "pricier", monthlyDeltaCents: 5_000 }),
    ];
    const selection = selectNearby(pool, { originState: "NJ" });
    expect(selection.results.map((r) => r.candidate.placeId)).toEqual([
      "barely-cheaper",
      "pricier",
    ]);
  });
});

describe("nearby evidence snapshot", () => {
  it("is non-displayed with hashed public origins", () => {
    expect(snapshot.status).toBe("non-displayed-evidence");
    expect(snapshot.sources).toHaveLength(7);
    for (const source of snapshot.sources) {
      expect(source.originFileSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(source.originUrl).toMatch(/^https:\/\//);
    }
  });

  it("pool funnel is monotonic and matches the pool size", () => {
    const funnel = Object.values(snapshot.poolFunnel);
    for (let i = 1; i < funnel.length; i += 1) {
      expect(funnel[i]).toBeLessThanOrEqual(funnel[i - 1]!);
    }
    expect(snapshot.poolSize).toBe(snapshot.poolFunnel["anchorsResolved"]);
    expect(snapshot.poolSize).toBeGreaterThan(7_000);
  });

  it("every origin gets three shown rows; evidence-only pool does not", () => {
    expect(snapshot.origins).toHaveLength(45);
    expect(snapshot.coverage.adaptiveRadius.originsWithThreeShown).toBe(45);
    expect(snapshot.coverage.proposedLaunchSet).toEqual({
      origins: 31,
      withThreeShown: 31,
      exhausted: 0,
    });
    expect(snapshot.coverage.expandedPoolAtLeast50Lower).toEqual({
      "25": 35,
      "50": 43,
      "75": 44,
      "100": 45,
    });
    // Nearby among the 45 evidence places alone is not a product:
    // at most one origin finds three lower-cost evidence places
    // even at 100 miles.
    expect(
      snapshot.coverage.evidenceOnlyPoolAtLeast50Lower["100"],
    ).toBeLessThanOrEqual(1);
  });

  it("rows obey the gates, threshold, caps, and driver arithmetic", () => {
    for (const origin of snapshot.origins) {
      expect(origin.exhausted).toBe(false);
      expect(origin.nearby.length).toBeGreaterThanOrEqual(3);
      expect(origin.nearby.length).toBeLessThanOrEqual(5);
      for (const row of origin.nearby) {
        expect(row.monthlyDeltaCents).toBeLessThanOrEqual(
          -NEARBY_MIN_MONTHLY_SAVING_CENTS,
        );
        expect(row.distanceTenthsMile).toBeLessThanOrEqual(
          origin.nearbyRadiusMiles * 10,
        );
        expect(row.relativeMoeBps).toBeLessThanOrEqual(3_000);
        expect(row.ownerOccupiedUnits).toBeGreaterThanOrEqual(500);
        expect(row.monthlyOwningCents - origin.monthlyOwning.totalCents).toBe(
          row.monthlyDeltaCents,
        );
        expect(row.drivers["totalCents"]).toBe(row.monthlyDeltaCents);
        if (row.crossState) {
          expect(row.crossStateNote).toContain("Different state");
        } else {
          expect(row.crossStateNote).toBeNull();
        }
      }
    }
  });

  it("Hamburg golden list at a 25-mile radius", () => {
    const hamburg = snapshot.origins.find(
      (origin) => origin.placeId === "hamburg-nj",
    )!;
    expect(hamburg.nearbyRadiusMiles).toBe(25);
    expect(hamburg.nearby.map((row) => `${row.name}, ${row.state}`)).toEqual([
      "Matamoras, PA",
      "Port Jervis, NY",
      "Franklin, NJ",
    ]);
    expect(hamburg.nearby.map((row) => row.monthlyDeltaCents)).toEqual([
      -73_622, -41_032, -11_907,
    ]);
    // Property tax is the largest driver for Matamoras, not price.
    expect(hamburg.nearby[0]!.drivers["taxCents"]).toBeLessThan(
      hamburg.nearby[0]!.drivers["priceCents"]!,
    );
  });

  it("ships a stratified candidate pool and farther tier per origin", () => {
    for (const origin of snapshot.origins) {
      const radiusTenths = origin.nearbyRadiusMiles * 10;
      const sameRadius = origin.candidatePool.filter(
        (row) => row.distanceTenthsMile <= radiusTenths,
      );
      const annulus = origin.candidatePool.filter(
        (row) => row.distanceTenthsMile > radiusTenths,
      );
      // Stratified caps: cheap farther rows cannot crowd out
      // same-radius reserves, and the pool always contains the
      // displayed nearby rows.
      expect(sameRadius.length).toBeLessThanOrEqual(8);
      expect(annulus.length).toBeLessThanOrEqual(8);
      for (const row of origin.nearby) {
        expect(sameRadius.map((pool) => pool.geoid)).toContain(row.geoid);
      }
      if (origin.fartherRadiusMiles === null) {
        expect(annulus).toEqual([]);
        expect(origin.farther).toEqual([]);
      } else {
        for (const row of annulus) {
          expect(row.distanceTenthsMile).toBeLessThanOrEqual(
            origin.fartherRadiusMiles * 10,
          );
        }
      }
      // Scenario farther tier: cap three, $50 threshold, annulus
      // only, drawn from the shipped pool.
      expect(origin.farther.length).toBeLessThanOrEqual(3);
      for (const row of origin.farther) {
        expect(row.monthlyDeltaCents).toBeLessThanOrEqual(
          -NEARBY_MIN_MONTHLY_SAVING_CENTS,
        );
        expect(row.distanceTenthsMile).toBeGreaterThan(radiusTenths);
        expect(annulus.map((pool) => pool.geoid)).toContain(row.geoid);
        expect(row.relativeMoeBps).toBeLessThanOrEqual(3_000);
        expect(row.ownerOccupiedUnits).toBeGreaterThanOrEqual(500);
      }
    }
  });

  it("Hamburg farther tier is the 25-to-50-mile annulus", () => {
    const hamburg = snapshot.origins.find(
      (origin) => origin.placeId === "hamburg-nj",
    )!;
    expect(hamburg.fartherRadiusMiles).toBe(50);
    expect(hamburg.farther.map((row) => `${row.name}, ${row.state}`)).toEqual([
      "Bangor, PA",
      "Honesdale, PA",
      "Monticello, NY",
    ]);
    for (const row of hamburg.farther) {
      expect(row.monthlyDeltaCents).toBeLessThan(-110_000);
    }
    // The pool also ships the near-threshold same-radius row so a
    // user-input shift can surface it without a reseed.
    expect(
      hamburg.candidatePool.some(
        (row) => row.name === "Middletown" && row.monthlyDeltaCents > -5_000,
      ),
    ).toBe(true);
  });

  it("contains no banned context or scoring fields", () => {
    const banned =
      /school|crime|safety|demograph|diversity|score|grade|rank(?!ing)|steer/i;
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(walk);
      } else if (value !== null && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
          expect(key).not.toMatch(banned);
          walk(child);
        }
      }
    };
    walk(snapshot);
  });
});

describe("displayed Hamburg sample is unchanged", () => {
  it("golden owning total and nearby list stay byte-identical", () => {
    const result = calculatePlace(findPlace("hamburg-nj")!, DEFAULT_REQUEST);
    expect(result.owningMonthlyCents).toBe(372_746);
    expect(result.lenderMonthlyCents).toBe(327_371);
    expect(result.minimumCashCents).toBe(3_510_830);
    expect(result.nearby.map((row) => row.place.id)).toEqual([
      "allentown-pa",
      "matamoras-pa",
      "port-jervis-ny",
      "bethlehem-pa",
      "sussex-nj",
    ]);
    expect(result.nearbyRadiusMiles).toBe(50);
    expect(result.farther).toEqual([]);
    expect(result.fartherRadiusMiles).toBeNull();
    expect(result.nearbyMinSavingCents).toBe(5_000);
    for (const row of result.nearby) {
      expect(row.monthlyDeltaCents).toBeLessThanOrEqual(-5_000);
    }
  });
});
