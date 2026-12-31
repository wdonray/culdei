import { describe, expect, it } from "vitest";
import {
  selectNearby,
  sortNearby,
  type NearbyCandidate,
} from "../server/utils/nearby";

const candidate = (
  overrides: Partial<NearbyCandidate> & { placeId: string },
): NearbyCandidate => ({
  state: "NJ",
  distanceMiles: 10,
  monthlyDeltaCents: -10_000,
  relativeMoeBps: 1_000,
  ...overrides,
});

describe("nearby ordering", () => {
  it("orders by cost, then distance, then uncertainty", () => {
    const sorted = sortNearby([
      candidate({
        placeId: "pricier-close",
        monthlyDeltaCents: -5_000,
        distanceMiles: 2,
      }),
      candidate({
        placeId: "cheapest-far",
        monthlyDeltaCents: -40_000,
        distanceMiles: 60,
      }),
      candidate({
        placeId: "mid",
        monthlyDeltaCents: -20_000,
        distanceMiles: 30,
      }),
    ]);
    expect(sorted.map((c) => c.placeId)).toEqual([
      "cheapest-far",
      "mid",
      "pricier-close",
    ]);
  });

  it("treats similar cost as a tie decided by distance", () => {
    // Deltas within $25: the closer place wins despite costing $10 more.
    const sorted = sortNearby([
      candidate({
        placeId: "far-slightly-cheaper",
        monthlyDeltaCents: -20_000,
        distanceMiles: 45,
      }),
      candidate({
        placeId: "close-slightly-pricier",
        monthlyDeltaCents: -19_000,
        distanceMiles: 6,
      }),
      candidate({
        placeId: "much-pricier",
        monthlyDeltaCents: -1_000,
        distanceMiles: 3,
      }),
    ]);
    expect(sorted.map((c) => c.placeId)).toEqual([
      "close-slightly-pricier",
      "far-slightly-cheaper",
      "much-pricier",
    ]);
  });

  it("sorts unknown uncertainty last among equals and is deterministic", () => {
    const input = [
      candidate({ placeId: "unknown-moe", relativeMoeBps: null }),
      candidate({ placeId: "known-moe", relativeMoeBps: 2_900 }),
      candidate({ placeId: "tight-moe", relativeMoeBps: 400 }),
    ];
    const first = sortNearby(input).map((c) => c.placeId);
    const second = sortNearby([...input].reverse()).map((c) => c.placeId);
    expect(first).toEqual(["tight-moe", "known-moe", "unknown-moe"]);
    expect(second).toEqual(first);
  });

  it("cannot be steered by context fields outside the contract", () => {
    const withContext = [
      {
        ...candidate({ placeId: "a", monthlyDeltaCents: -30_000 }),
        schoolScore: 1,
        safetyScore: 1,
      },
      {
        ...candidate({ placeId: "b", monthlyDeltaCents: -10_000 }),
        schoolScore: 10,
        safetyScore: 10,
      },
    ];
    expect(sortNearby(withContext).map((c) => c.placeId)).toEqual(["a", "b"]);
    const flipped = withContext.map((c) => ({
      ...c,
      schoolScore: 11 - c.schoolScore,
      safetyScore: 11 - c.safetyScore,
    }));
    expect(sortNearby(flipped).map((c) => c.placeId)).toEqual(["a", "b"]);
  });

  it("keeps cost order across a deterministic random sweep", () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const candidates = Array.from({ length: 60 }, (_, index) =>
      candidate({
        placeId: `place-${index}`,
        monthlyDeltaCents: -Math.floor(random() * 80_000),
        distanceMiles: Math.floor(random() * 100),
        relativeMoeBps: Math.floor(random() * 3_000),
      }),
    );
    const sorted = sortNearby(candidates);
    // No later place may be cheaper than an earlier one by more than
    // the similar-cost band.
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        expect(
          sorted[i]!.monthlyDeltaCents - sorted[j]!.monthlyDeltaCents,
        ).toBeLessThanOrEqual(2_500);
      }
    }
    expect(new Set(sorted.map((c) => c.placeId)).size).toBe(60);
  });
});

describe("adaptive radius", () => {
  it("stays close when enough lower-cost places are near", () => {
    const selection = selectNearby(
      [
        candidate({ placeId: "near-1", distanceMiles: 4 }),
        candidate({ placeId: "near-2", distanceMiles: 7 }),
        candidate({ placeId: "near-3", distanceMiles: 9 }),
        candidate({
          placeId: "far-cheapest",
          distanceMiles: 90,
          monthlyDeltaCents: -90_000,
        }),
      ],
      { originState: "NJ" },
    );
    expect(selection.radiusMiles).toBe(10);
    expect(selection.exhausted).toBe(false);
    expect(selection.results.map((r) => r.candidate.placeId)).not.toContain(
      "far-cheapest",
    );
  });

  it("widens step by step until enough lower-cost places appear", () => {
    const selection = selectNearby(
      [
        candidate({
          placeId: "near-pricier",
          distanceMiles: 5,
          monthlyDeltaCents: 5_000,
        }),
        candidate({ placeId: "mid-1", distanceMiles: 30 }),
        candidate({ placeId: "mid-2", distanceMiles: 40 }),
        candidate({ placeId: "mid-3", distanceMiles: 48 }),
      ],
      { originState: "NJ" },
    );
    expect(selection.radiusMiles).toBe(50);
    expect(selection.exhausted).toBe(false);
  });

  it("reports exhaustion honestly and drops invalid candidates", () => {
    const selection = selectNearby(
      [
        candidate({ placeId: "only-one", distanceMiles: 20 }),
        candidate({ placeId: "bad-distance", distanceMiles: Number.NaN }),
        candidate({
          placeId: "bad-delta",
          distanceMiles: 5,
          monthlyDeltaCents: 1.5,
        }),
      ],
      { originState: "NJ" },
    );
    expect(selection.exhausted).toBe(true);
    expect(selection.radiusMiles).toBe(100);
    expect(selection.results.map((r) => r.candidate.placeId)).toEqual([
      "only-one",
    ]);
  });

  it("flags cross-state rows with a neutral note and caps results", () => {
    const many = Array.from({ length: 9 }, (_, index) =>
      candidate({
        placeId: `place-${index}`,
        state: index % 2 === 0 ? "PA" : "NJ",
        distanceMiles: 5 + index,
        monthlyDeltaCents: -10_000 - index * 10_000,
      }),
    );
    const selection = selectNearby(many, { originState: "NJ" });
    expect(selection.results).toHaveLength(5);
    for (const result of selection.results) {
      if (result.candidate.state === "PA") {
        expect(result.crossState).toBe(true);
        expect(result.crossStateNote).toContain("Different state");
      } else {
        expect(result.crossState).toBe(false);
        expect(result.crossStateNote).toBeNull();
      }
    }
  });
});
