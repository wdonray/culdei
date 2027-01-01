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
  buildPlaceBacktest,
  coefficientOfVariationBps,
  cvBand,
  FHFA_LICENSE,
  relativeMarginOfErrorBps,
  relativeMoeBand,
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
  countyBlocker: string | null;
  countySetChangedBetweenVintages: boolean;
}

interface LaunchEvidenceResult {
  placeId: string;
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
    SnapshotManifest & { originFileSha256: string; originRowCount: number }
  >;
  places: LaunchEvidencePlace[];
  acsBaseRows: AcsMedianRow[];
  acsValidationRows: AcsMedianRow[];
  fhfaRows: FhfaCountyRow[];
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
      gazetteerRows,
      evidence.fhfaRows,
    ];
    const now = new Date(evidence.retrievedAt);
    evidence.sources.forEach((source, index) => {
      const rows = rowsBySource[index]!;
      expect(source.rowCount).toBe(rows.length);
      expect(source.contentHash).toBe(hashSnapshotRows(rows));
      expect(source.originFileSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(source.originRowCount).toBeGreaterThan(source.rowCount);
      expect(validateManifest(source, { now, rows })).toEqual({
        ok: true,
        issues: [],
      });
    });
    expect(evidence.sources[0]?.license).toEqual(ACS_LICENSE);
    expect(evidence.sources[3]?.license).toEqual(FHFA_LICENSE);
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

  it("blocks every multi-county place instead of picking one county", () => {
    const multi = evidence.places.filter(
      (place) => place.countyFipsList.length > 1,
    );
    expect(multi.length).toBe(evidence.summary.multiCountyCount);
    expect(multi.length).toBeGreaterThan(0);
    for (const place of multi) {
      expect(place.countyFips).toBeNull();
      expect(place.countyBlocker).toContain("no single county index");
      const result = evidence.backtest.results.find(
        (entry) => entry.placeId === place.placeId,
      )!;
      expect(result.status).toBe("blocked");
      expect(result.blockers).toContain("multi-county-place");
      expect(result.modeledCurrentCents).toBeNull();
      expect(result.backtestSignedErrorBps).toBeNull();
    }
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
