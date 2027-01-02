import { describe, expect, it } from "vitest";
import {
  moeBand,
  summarizeValidation,
  type ValidationObservation,
} from "../../server/utils/validation";
import { tierAvailability } from "../../shared/price-tiers";

const obs = (
  partial: Partial<ValidationObservation>,
): ValidationObservation => ({
  geographyId: "34000",
  modelledCents: 30_000_000,
  heldOutMedianCents: 30_000_000,
  transactionCount: 100,
  tuningSet: false,
  relativeMoeBps: 500,
  ...partial,
});

describe("validation harness", () => {
  it("excludes the tuning set and thin medians from the primary sample", () => {
    const summary = summarizeValidation(
      [
        obs({ modelledCents: 33_000_000 }),
        obs({ modelledCents: 60_000_000, tuningSet: true }),
        obs({ modelledCents: 60_000_000, transactionCount: 29 }),
      ],
      "deed",
    );
    expect(summary.count).toBe(1);
    expect(summary.signedMedianBps).toBe(1_000);
    expect(summary.within10PctShareBps).toBe(10_000);
  });

  it("HMDA county track suppresses below 50 transactions", () => {
    expect(
      summarizeValidation([obs({ transactionCount: 49 })], "hmdaCounty").count,
    ).toBe(0);
  });

  it("reports signed offset separately from absolute error", () => {
    const summary = summarizeValidation(
      [
        obs({ modelledCents: 27_000_000 }),
        obs({ modelledCents: 27_000_000 }),
        obs({ modelledCents: 33_000_000 }),
      ],
      "deed",
    );
    expect(summary.signedMedianBps).toBe(-1_000);
    expect(summary.medianAbsoluteBps).toBe(1_000);
    expect(summary.within20PctShareBps).toBe(10_000);
  });

  it("empty sample is nulls, never zeros that read as accuracy", () => {
    const summary = summarizeValidation([], "deed");
    expect(summary.count).toBe(0);
    expect(summary.medianAbsoluteBps).toBeNull();
  });

  it("MOE bands match the ratified gate", () => {
    expect(moeBand(1_500)).toBe("indexable");
    expect(moeBand(1_501)).toBe("tool-only");
    expect(moeBand(3_001)).toBe("unknown");
    expect(moeBand(null)).toBe("unknown");
  });
});

describe("price tier gate", () => {
  const hamburg = {
    lower: { estimateDollars: 217_400, moeDollars: 14_438 },
    median: { estimateDollars: 280_900, moeDollars: 24_577 },
    higher: { estimateDollars: 378_900, moeDollars: 32_209 },
  };

  it("Hamburg quartiles pass the indexable band", () => {
    expect(
      tierAvailability(hamburg.lower, hamburg.median, hamburg.higher),
    ).toEqual({ available: true, band: "indexable" });
  });

  it("both-or-none: one sentinel suppresses the selector", () => {
    expect(
      tierAvailability(hamburg.lower, hamburg.median, {
        estimateDollars: 2_000_001,
        moeDollars: 1_000,
      }),
    ).toEqual({ available: false, reason: "missing-or-sentinel-estimate" });
    expect(
      tierAvailability(
        { estimateDollars: 217_400, moeDollars: -333_333_333 },
        hamburg.median,
        hamburg.higher,
      ),
    ).toEqual({ available: false, reason: "missing-or-sentinel-moe" });
  });

  it("wide MOE downgrades to tool-only, wider suppresses", () => {
    const wide = { estimateDollars: 200_000, moeDollars: 40_000 };
    expect(tierAvailability(wide, hamburg.median, hamburg.higher)).toEqual({
      available: true,
      band: "tool-only",
    });
    const wider = { estimateDollars: 200_000, moeDollars: 70_000 };
    expect(tierAvailability(wider, hamburg.median, hamburg.higher)).toEqual({
      available: false,
      reason: "moe-too-wide",
    });
  });

  it("ordering must hold around the median", () => {
    expect(
      tierAvailability(hamburg.median, hamburg.median, hamburg.higher),
    ).toEqual({ available: false, reason: "ordering-violated" });
  });
});

describe("deed aggregation helpers", () => {
  it("medianCents ignores non-positive prices", async () => {
    const { medianCents, alleghenyPlaceName } =
      await import("../../server/utils/validation");
    expect(medianCents([0, 100, 300])).toBe(200);
    expect(medianCents([])).toBeNull();
    expect(alleghenyPlaceName("14th Ward - PITTSBURGH")).toBe("Pittsburgh");
    expect(alleghenyPlaceName("Baldwin Boro  ")).toBe("Baldwin");
    expect(alleghenyPlaceName("Indiana")).toBeNull();
  });
});
