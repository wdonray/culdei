import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MOE_INDEXABLE_MAX_BPS,
  MOE_TOOL_ONLY_MAX_BPS,
} from "../server/utils/eligibility";
import { hashSnapshotRows, validateManifest } from "../server/utils/ingestion";
import { PLACES } from "../server/utils/places";
import {
  ACS_LICENSE,
  applyGrowthBps,
  buildPlaceBacktest,
  coefficientOfVariationBps,
  cvBand,
  FHFA_LICENSE,
  levelRatioBps,
  periodAverageLevel,
  relativeMarginOfErrorBps,
  relativeMoeBand,
  signedErrorBps,
  weightedCountyGrowth,
  type AcsMedianRow,
  type FhfaCountyRow,
} from "../server/utils/source-snapshot";
import type { SnapshotManifest } from "../server/utils/ingestion";

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(join(process.cwd(), path), "utf8")) as T;
}

interface LaunchEvidencePlace {
  placeId: string;
  name: string;
  state: string;
  metroClass: string;
  geoid: string | null;
  gazetteerName: string | null;
  nameResolution: string;
  countyFips: string | null;
  countyFipsList: string[];
  countyFipsListBase: string[];
  countyBlocker: string | null;
  countySetChangedBetweenVintages: boolean;
}

interface LaunchEvidenceResult {
  placeId: string;
  method: string;
  status: string;
  blockers: string[];
  cvBps: number | null;
  cvBand: string;
  relativeMoeBps: number | null;
  relativeMoeBand: string;
  gateDisagreement: boolean;
  baseCvBps: number | null;
  baseRelativeMoeBps: number | null;
  eligibilityStatus: string | null;
  backtestPredictedCents: number | null;
  backtestSignedErrorBps: number | null;
  modeledCurrentCents: number | null;
}

interface LaunchEvidence {
  status: string;
  runtimeDisplay: string;
  retrievedAt: string;
  sources: Array<
    SnapshotManifest & {
      originFileSha256: string | null;
      originRowCount: number;
      retrievalMethod?: string;
    }
  >;
  places: LaunchEvidencePlace[];
  acsBaseRows: AcsMedianRow[];
  acsValidationRows: AcsMedianRow[];
  basePartWeightRows: Array<{
    geoid: string;
    countyFips: string;
    ownerOccupiedUnits: number;
    ownerOccupiedMarginOfError: number | null;
  }>;
  validationPartWeightRows: Array<{
    geoid: string;
    countyFips: string;
    ownerOccupiedUnits: number;
    ownerOccupiedMarginOfError: number | null;
  }>;
  rCpiURsAnnualAverages: Array<{ year: number; annualAverage: number }>;
  fhfaRows: FhfaCountyRow[];
  multiCounty: {
    places: Array<{
      placeId: string;
      countySetChangedBetweenVintages: boolean;
      backtestGrowthBps: number | null;
      backtestWeightedMinusLargestBps: number | null;
      backtestDroppedShareBps: number;
      currentZeroWeightCountyFips: string[];
      blockers: string[];
    }>;
  };
  dollarYear: {
    summaryByAnchor: Record<
      string,
      {
        count: number;
        signedMedianBps: number | null;
        medianAbsErrorBps: number | null;
        maxAbsErrorBps: number | null;
      }
    >;
    currentFactorMedianRatioBps: {
      finalYearVsMidpoint: number | null;
      periodAverageHybridVsMidpoint: number | null;
    };
    places: Array<{
      placeId: string;
      growthBpsByAnchor: Record<string, number | null>;
      signedErrorBpsByAnchor: Record<string, number | null>;
      currentGrowthBpsByAnchor: Record<string, number | null>;
    }>;
  };
  methodDecision: { pendingDisplayGateChange: boolean };
  backtest: {
    baseMidpointYear: number;
    validationMidpointYear: number;
    currentYear: number;
    results: LaunchEvidenceResult[];
  };
  summary: {
    placeCount: number;
    backtestedCount: number;
    blockedCount: number;
    multiCountyCount: number;
    multiCountyBacktestedCount: number;
    gateDisagreementCount: number;
    backtestAbsError: {
      count: number;
      medianAbsErrorBps: number | null;
      p90AbsErrorBps: number | null;
      maxAbsErrorBps: number | null;
    };
    backtestSignedErrorMedianBps: number | null;
  };
  gateDecision: {
    formula: string;
    indexableMaxBps: number;
    toolOnlyMaxBps: number;
    cvRole: string;
  };
  blockers: string[];
}

const evidence = readJson<LaunchEvidence>("data/launch-evidence-snapshot.json");
const launch = readJson<{
  places: Array<{ id: string; status: string; launchReady: boolean }>;
}>("data/launch-places.json");
const golden = readJson<{
  backtest: { results: Array<Record<string, unknown>> };
}>("data/source-snapshot.json");

describe("launch evidence snapshot (#123, non-displayed)", () => {
  it("accounts for all 45 places in launch-list order, none launch-ready", () => {
    expect(evidence.places).toHaveLength(45);
    expect(evidence.places.map((place) => place.placeId)).toEqual(
      launch.places.map((place) => place.id),
    );
    expect(evidence.backtest.results).toHaveLength(45);
    expect(evidence.summary.placeCount).toBe(45);
    expect(
      evidence.summary.backtestedCount + evidence.summary.blockedCount,
    ).toBe(45);
    // This snapshot changes no launch status.
    for (const place of launch.places) {
      expect(place.launchReady).toBe(false);
    }
    expect(
      launch.places.find((place) => place.id === "hamburg-nj")?.status,
    ).toBe("tool-only");
    expect(evidence.status).toBe("non-displayed-launch-evidence-only");
    expect(evidence.runtimeDisplay).toBe("sample-seeds-unchanged");
  });

  it("validates every source manifest against its extracted rows", () => {
    const gazetteerRows = evidence.places.map((place) => ({
      placeId: place.placeId,
      geoid: place.geoid,
      gazetteerName: place.gazetteerName,
      nameResolution: place.nameResolution,
      countyFipsList: place.countyFipsList,
    }));
    const rowsBySource = [
      evidence.acsBaseRows,
      evidence.acsValidationRows,
      evidence.basePartWeightRows,
      evidence.validationPartWeightRows,
      gazetteerRows,
      evidence.fhfaRows,
      evidence.rCpiURsAnnualAverages,
    ];
    expect(evidence.sources).toHaveLength(rowsBySource.length);
    const now = new Date(evidence.retrievedAt);
    evidence.sources.forEach((source, index) => {
      const rows = rowsBySource[index]!;
      expect(source.rowCount).toBe(rows.length);
      expect(source.contentHash).toBe(hashSnapshotRows(rows));
      if (source.originFileSha256 === null) {
        // Transcribed BLS constants: no origin file exists to hash,
        // and that must be explicit, never a fabricated hash.
        expect(source.retrievalMethod).toContain("transcribed");
        expect(source.sourceId).toBe("bls-r-cpi-u-rs");
      } else {
        expect(source.originFileSha256).toMatch(/^[0-9a-f]{64}$/);
      }
      expect(source.originRowCount).toBeGreaterThan(source.rowCount);
      expect(validateManifest(source, { now, rows })).toEqual({
        ok: true,
        issues: [],
      });
    });
    expect(evidence.sources[0]?.license).toEqual(ACS_LICENSE);
    expect(evidence.sources[5]?.license).toEqual(FHFA_LICENSE);
    expect(FHFA_LICENSE.attributionText).toContain(
      "neither endorsed nor certified by FHFA",
    );
    expect(ACS_LICENSE.attributionText).toContain(
      "not endorsed or certified by the Census Bureau",
    );
  });

  it("recomputes every result from the extracted rows", () => {
    const baseByGeoid = new Map(
      evidence.acsBaseRows.map((row) => [row.geoid, row]),
    );
    const validationByGeoid = new Map(
      evidence.acsValidationRows.map((row) => [row.geoid, row]),
    );
    for (const place of evidence.places) {
      const stored = evidence.backtest.results.find(
        (result) => result.placeId === place.placeId,
      )!;
      expect(place.geoid).toMatch(/^\d{7}$/);
      const base = baseByGeoid.get(place.geoid!);
      const validation = validationByGeoid.get(place.geoid!);
      expect(base).toBeDefined();
      expect(validation).toBeDefined();
      if (place.countyFipsList.length > 1) {
        // Weighted recompute from the stored part weights and HPI.
        expect(stored.method).toBe("weighted-multi-county");
        const weightOf = (
          rows: typeof evidence.basePartWeightRows,
          countyFips: string,
        ) =>
          rows.find(
            (row) => row.geoid === place.geoid && row.countyFips === countyFips,
          )?.ownerOccupiedUnits ?? null;
        const hpiOf = (countyFips: string, year: number) =>
          evidence.fhfaRows.find(
            (row) => row.countyFips === countyFips && row.year === year,
          )?.hpi ?? null;
        const growth = (
          counties: string[],
          rows: typeof evidence.basePartWeightRows,
          fromYear: number,
          toYear: number,
        ) =>
          weightedCountyGrowth(
            counties.map((countyFips) => ({
              countyFips,
              ownerOccupiedUnits: weightOf(rows, countyFips),
              hpiFrom: hpiOf(countyFips, fromYear),
              hpiTo: hpiOf(countyFips, toYear),
            })),
          );
        const backtestGrowth = growth(
          place.countyFipsListBase,
          evidence.basePartWeightRows,
          2017,
          2022,
        );
        const currentGrowth = growth(
          place.countyFipsList,
          evidence.validationPartWeightRows,
          2022,
          2025,
        );
        expect(backtestGrowth.blockers).toEqual([]);
        expect(currentGrowth.blockers).toEqual([]);
        expect(stored.status).toBe("backtested");
        expect(stored.blockers).toEqual([]);
        expect(stored.backtestPredictedCents).toBe(
          applyGrowthBps(base!.estimateCents, backtestGrowth.growthBps),
        );
        expect(stored.backtestSignedErrorBps).toBe(
          signedErrorBps(
            stored.backtestPredictedCents,
            validation!.estimateCents,
          ),
        );
        expect(stored.modeledCurrentCents).toBe(
          applyGrowthBps(validation!.estimateCents, currentGrowth.growthBps),
        );
      } else {
        expect(stored.method).toBe("single-county");
        const recomputed = buildPlaceBacktest({
          place: {
            placeId: place.placeId,
            geoid: place.geoid!,
            countyFips: place.countyFips,
            countyBlocker: place.countyBlocker,
          },
          acsBase: base,
          acsValidation: validation,
          fhfaRows: evidence.fhfaRows,
          baseMidpointYear: evidence.backtest.baseMidpointYear,
          validationMidpointYear: evidence.backtest.validationMidpointYear,
          currentYear: evidence.backtest.currentYear,
        });
        expect(stored.status).toBe(recomputed.status);
        expect(stored.blockers).toEqual(recomputed.blockers);
        expect(stored.backtestPredictedCents).toBe(
          recomputed.backtestPredictedCents,
        );
        expect(stored.backtestSignedErrorBps).toBe(
          recomputed.backtestSignedErrorBps,
        );
        expect(stored.modeledCurrentCents).toBe(recomputed.modeledCurrentCents);
        expect(stored.eligibilityStatus).toBe(recomputed.eligibilityStatus);
      }
      // CV and relative MOE on the same current vintage.
      expect(stored.cvBps).toBe(
        coefficientOfVariationBps(
          validation!.estimateCents,
          validation!.marginOfErrorCents,
        ),
      );
      expect(stored.relativeMoeBps).toBe(
        relativeMarginOfErrorBps(
          validation!.estimateCents,
          validation!.marginOfErrorCents,
        ),
      );
      expect(stored.cvBand).toBe(cvBand(stored.cvBps));
      expect(stored.relativeMoeBand).toBe(
        relativeMoeBand(stored.relativeMoeBps),
      );
    }
  });

  it("backtests every multi-county place by weighted index, never one county", () => {
    const multi = evidence.places.filter(
      (place) => place.countyFipsList.length > 1,
    );
    expect(multi.length).toBe(evidence.summary.multiCountyCount);
    expect(multi.length).toBe(12);
    expect(evidence.summary.multiCountyBacktestedCount).toBe(12);
    expect(evidence.summary.backtestedCount).toBe(45);
    expect(evidence.summary.blockedCount).toBe(0);
    expect(evidence.multiCounty.places).toHaveLength(12);
    for (const place of multi) {
      // Still no single county picked, even though backtested.
      expect(place.countyFips).toBeNull();
      expect(place.countyBlocker).toContain("no single county index");
      expect(place.countyBlocker).toContain("weighted county index");
      const result = evidence.backtest.results.find(
        (entry) => entry.placeId === place.placeId,
      )!;
      expect(result.method).toBe("weighted-multi-county");
      expect(result.status).toBe("backtested");
      expect(result.blockers).toEqual([]);
      expect(result.modeledCurrentCents).not.toBeNull();
      expect(result.backtestSignedErrorBps).not.toBeNull();
      const detail = evidence.multiCounty.places.find(
        (entry) => entry.placeId === place.placeId,
      )!;
      expect(detail.blockers).toEqual([]);
      expect(detail.backtestDroppedShareBps).toBe(0);
    }
    // Houston: Waller County (48473) appears only in the current
    // vintage with zero owner-occupied units, so it contributes
    // nothing and does not block; the base set has three counties.
    const houston = evidence.places.find(
      (place) => place.placeId === "houston-tx",
    )!;
    expect(houston.countyFipsListBase).toEqual(["48157", "48201", "48339"]);
    expect(houston.countyFipsList).toContain("48473");
    const houstonDetail = evidence.multiCounty.places.find(
      (entry) => entry.placeId === "houston-tx",
    )!;
    expect(houstonDetail.countySetChangedBetweenVintages).toBe(true);
    expect(houstonDetail.currentZeroWeightCountyFips).toContain("48473");
    // Single-county places carry exactly their one county.
    for (const place of evidence.places) {
      if (place.countyFipsList.length === 1) {
        expect(place.countyFips).toBe(place.countyFipsList[0]);
      }
    }
  });

  it("keeps the Hamburg golden result and displayed seed identical", () => {
    const hamburg = evidence.backtest.results.find(
      (result) => result.placeId === "hamburg-nj",
    )!;
    const goldenHamburg = golden.backtest.results.find(
      (result) => result.placeId === "hamburg-nj",
    )!;
    expect(hamburg.backtestPredictedCents).toBe(
      goldenHamburg.backtestPredictedCents,
    );
    expect(hamburg.backtestSignedErrorBps).toBe(
      goldenHamburg.backtestSignedErrorBps,
    );
    expect(hamburg.modeledCurrentCents).toBe(goldenHamburg.modeledCurrentCents);
    expect(hamburg.cvBps).toBe(goldenHamburg.cvBps);
    expect(
      PLACES.find((place) => place.id === "hamburg-nj")?.modeledPriceCents,
    ).toBe(36_300_000);
    // Runtime still serves only the six labeled sample seeds; no
    // candidate modelled price is displayed anywhere.
    expect(PLACES.map((place) => place.id)).toEqual([
      "hamburg-nj",
      "allentown-pa",
      "matamoras-pa",
      "port-jervis-ny",
      "bethlehem-pa",
      "sussex-nj",
    ]);
  });

  it("records the ratified single gate and the observed distribution", () => {
    expect(evidence.gateDecision.indexableMaxBps).toBe(MOE_INDEXABLE_MAX_BPS);
    expect(evidence.gateDecision.toolOnlyMaxBps).toBe(MOE_TOOL_ONLY_MAX_BPS);
    expect(evidence.gateDecision.cvRole).toBe("diagnostic-only-not-a-gate");
    expect(evidence.summary.gateDisagreementCount).toBe(
      evidence.backtest.results.filter((result) => result.gateDisagreement)
        .length,
    );
    const absErrors = evidence.backtest.results
      .filter((result) => result.status === "backtested")
      .map((result) => Math.abs(result.backtestSignedErrorBps!))
      .sort((a, b) => a - b);
    expect(evidence.summary.backtestAbsError.count).toBe(absErrors.length);
    expect(evidence.summary.backtestAbsError.maxAbsErrorBps).toBe(
      absErrors[absErrors.length - 1],
    );
    expect(evidence.summary.backtestAbsError.p90AbsErrorBps).toBe(
      absErrors[Math.ceil(0.9 * absErrors.length) - 1],
    );
    // Method check against a later ACS estimate, not accuracy:
    // blockers must stay recorded.
    expect(evidence.blockers.length).toBeGreaterThanOrEqual(5);
    expect(evidence.blockers.join(" ")).toContain("held-out sale prices");
  });
});

describe("relative-MOE gate boundaries", () => {
  it("bands the boundaries and treats missing MOE as ineligible", () => {
    expect(relativeMarginOfErrorBps(10_000_000, 1_500_000)).toBe(1_500);
    expect(relativeMarginOfErrorBps(10_000_000, null)).toBeNull();
    expect(relativeMarginOfErrorBps(0, 100)).toBeNull();
    expect(relativeMoeBand(1_500)).toBe("indexable");
    expect(relativeMoeBand(1_501)).toBe("tool-only");
    expect(relativeMoeBand(3_000)).toBe("tool-only");
    expect(relativeMoeBand(3_001)).toBe("ineligible");
    expect(relativeMoeBand(null)).toBe("ineligible");
  });

  it("is stricter than the CV diagnostic at the same thresholds", () => {
    // A place whose 90% MOE is 20% of the estimate: CV diagnostic
    // says publish-eligible, the ratified gate says tool-only.
    // That disagreement is exactly why only one formula may gate.
    const estimate = 10_000_000;
    const moe = 2_000_000;
    expect(cvBand(coefficientOfVariationBps(estimate, moe))).toBe(
      "publish-eligible",
    );
    expect(relativeMoeBand(relativeMarginOfErrorBps(estimate, moe))).toBe(
      "tool-only",
    );
  });
});

describe("dollar-year anchors (#123 slice 2, non-displayed)", () => {
  it("accounts for all 45 places under every anchor, hybrid pending not wired", () => {
    expect(evidence.dollarYear.places).toHaveLength(45);
    for (const anchor of [
      "midpoint",
      "finalYear",
      "midpointToFinal",
      "periodAverageHybrid",
      "periodAverageHybridBothCpiAdjusted",
    ]) {
      const summary = evidence.dollarYear.summaryByAnchor[anchor]!;
      expect(summary.count).toBe(45);
      const errors = evidence.dollarYear.places
        .map((entry) => entry.signedErrorBpsByAnchor[anchor]!)
        .sort((a, b) => a - b);
      expect(summary.signedMedianBps).toBe(errors[22]);
      expect(summary.maxAbsErrorBps).toBe(
        Math.max(...errors.map((error) => Math.abs(error))),
      );
    }
    // Interim results stay midpoint: hybrid is a pending
    // display-gate change, so modeledCurrentCents must not move.
    expect(evidence.methodDecision.pendingDisplayGateChange).toBe(true);
    for (const entry of evidence.dollarYear.places) {
      const result = evidence.backtest.results.find(
        (candidate) => candidate.placeId === entry.placeId,
      )!;
      // Anchor errors derive from the stored rounded growthBps so
      // they reproduce from the snapshot alone; the interim
      // single-county backtest uses the exact HPI ratio, so the
      // two can differ by a basis point of rounding.
      expect(
        Math.abs(
          entry.signedErrorBpsByAnchor.midpoint! -
            result.backtestSignedErrorBps!,
        ),
      ).toBeLessThanOrEqual(2);
    }
    // The hybrid current factor is below the midpoint factor at
    // the median: midpoint trending overstates the current level
    // because the validation median already sits in 2024 dollars.
    expect(
      evidence.dollarYear.currentFactorMedianRatioBps
        .periodAverageHybridVsMidpoint,
    ).toBeLessThan(10_000);
    expect(evidence.rCpiURsAnnualAverages).toHaveLength(10);
    expect(evidence.rCpiURsAnnualAverages[0]).toEqual({
      year: 2015,
      annualAverage: 348.3,
    });
    expect(evidence.rCpiURsAnnualAverages[9]).toEqual({
      year: 2024,
      annualAverage: 462.5,
    });
  });

  it("recomputes the hybrid anchor for Hamburg from stored rows", () => {
    const hamburg = evidence.places.find(
      (place) => place.placeId === "hamburg-nj",
    )!;
    const cpi = new Map(
      evidence.rCpiURsAnnualAverages.map((row) => [
        row.year,
        row.annualAverage,
      ]),
    );
    const level = (years: number[], finalYear: number | null) =>
      periodAverageLevel(
        [
          {
            countyFips: hamburg.countyFips!,
            ownerOccupiedUnits: 1,
            annualHpi: years.map(
              (year) =>
                evidence.fhfaRows.find(
                  (row) =>
                    row.countyFips === hamburg.countyFips && row.year === year,
                )?.hpi ?? null,
            ),
          },
        ],
        years.map((year) =>
          finalYear === null ? 1 : cpi.get(finalYear)! / cpi.get(year)!,
        ),
      ).level;
    const growthBps = levelRatioBps(
      level([2020, 2021, 2022, 2023, 2024], 2024),
      level([2015, 2016, 2017, 2018, 2019], null),
    );
    const stored = evidence.dollarYear.places.find(
      (entry) => entry.placeId === "hamburg-nj",
    )!;
    expect(stored.growthBpsByAnchor.periodAverageHybrid).toBe(growthBps);
  });
});

describe("weighted county growth rules", () => {
  it("weights by owner-occupied units and renormalizes", () => {
    // 75% weight growing 1.20x, 25% growing 1.00x: 1.15x.
    const result = weightedCountyGrowth([
      {
        countyFips: "00001",
        ownerOccupiedUnits: 300,
        hpiFrom: 100,
        hpiTo: 120,
      },
      {
        countyFips: "00002",
        ownerOccupiedUnits: 100,
        hpiFrom: 200,
        hpiTo: 200,
      },
    ]);
    expect(result.growthBps).toBe(11_500);
    expect(result.largestCountyFips).toBe("00001");
    expect(result.largestOnlyGrowthBps).toBe(12_000);
    expect(result.unweightedGrowthBps).toBe(11_000);
    expect(result.droppedShareBps).toBe(0);
    expect(applyGrowthBps(10_000_000, result.growthBps)).toBe(11_500_000);
    expect(signedErrorBps(11_500_000, 10_000_000)).toBe(1_500);
  });

  it("zero-weight parts contribute nothing, even without HPI", () => {
    const result = weightedCountyGrowth([
      {
        countyFips: "00001",
        ownerOccupiedUnits: 100,
        hpiFrom: 100,
        hpiTo: 110,
      },
      {
        countyFips: "00002",
        ownerOccupiedUnits: 0,
        hpiFrom: null,
        hpiTo: null,
      },
    ]);
    expect(result.growthBps).toBe(11_000);
    expect(result.zeroWeightCountyFips).toEqual(["00002"]);
    expect(result.blockers).toEqual([]);
  });

  it("drops a tiny missing-HPI part only within the recorded threshold", () => {
    const tiny = weightedCountyGrowth([
      {
        countyFips: "00001",
        ownerOccupiedUnits: 10_000,
        hpiFrom: 100,
        hpiTo: 110,
      },
      {
        countyFips: "00002",
        ownerOccupiedUnits: 50,
        hpiFrom: null,
        hpiTo: null,
      },
    ]);
    expect(tiny.growthBps).toBe(11_000);
    expect(tiny.droppedShareBps).toBe(50);
    const material = weightedCountyGrowth([
      {
        countyFips: "00001",
        ownerOccupiedUnits: 10_000,
        hpiFrom: 100,
        hpiTo: 110,
      },
      {
        countyFips: "00002",
        ownerOccupiedUnits: 500,
        hpiFrom: null,
        hpiTo: null,
      },
    ]);
    expect(material.growthBps).toBeNull();
    expect(material.blockers).toEqual(["missing-part-hpi"]);
    expect(material.droppedShareBps).toBeGreaterThan(100);
  });

  it("blocks on missing weight and on zero total weight", () => {
    expect(
      weightedCountyGrowth([
        {
          countyFips: "00001",
          ownerOccupiedUnits: null,
          hpiFrom: 100,
          hpiTo: 110,
        },
      ]).blockers,
    ).toEqual(["missing-part-weight"]);
    expect(
      weightedCountyGrowth([
        {
          countyFips: "00001",
          ownerOccupiedUnits: 0,
          hpiFrom: 100,
          hpiTo: 110,
        },
      ]).blockers,
    ).toEqual(["zero-total-weight"]);
  });

  it("handles a Houston-style county set change by vintage", () => {
    // Base vintage: two counties. Current vintage adds a third
    // with zero owner-occupied units; it must not block or move
    // the weighted growth.
    const base = weightedCountyGrowth([
      {
        countyFips: "48201",
        ownerOccupiedUnits: 900,
        hpiFrom: 100,
        hpiTo: 130,
      },
      { countyFips: "48339", ownerOccupiedUnits: 0, hpiFrom: 100, hpiTo: 150 },
    ]);
    const current = weightedCountyGrowth([
      {
        countyFips: "48201",
        ownerOccupiedUnits: 950,
        hpiFrom: 130,
        hpiTo: 143,
      },
      { countyFips: "48339", ownerOccupiedUnits: 10, hpiFrom: 150, hpiTo: 165 },
      { countyFips: "48473", ownerOccupiedUnits: 0, hpiFrom: 100, hpiTo: 120 },
    ]);
    expect(base.growthBps).toBe(13_000);
    expect(current.growthBps).toBe(11_000);
    expect(current.zeroWeightCountyFips).toEqual(["48473"]);
  });

  it("period-average level applies CPI factors only when given", () => {
    const part = {
      countyFips: "00001",
      ownerOccupiedUnits: 100,
      annualHpi: [100, 110, 120, 130, 140],
    };
    expect(periodAverageLevel([part], [1, 1, 1, 1, 1]).level).toBe(120);
    // Final-year CPI scaling lifts earlier years toward final dollars.
    const scaled = periodAverageLevel([part], [1.2, 1.1, 1, 1, 1]).level;
    expect(scaled).toBeCloseTo((120 + 121 + 120 + 130 + 140) / 5);
    expect(levelRatioBps(132, 120)).toBe(11_000);
    expect(levelRatioBps(null, 120)).toBeNull();
  });
});
