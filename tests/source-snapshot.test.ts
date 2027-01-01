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
  ACS_DAT_HEADER,
  ACS_LICENSE,
  buildPlaceBacktest,
  coefficientOfVariationBps,
  CV_PUBLISH_MAX_BPS,
  CV_TOOL_ONLY_MAX_BPS,
  cvBand,
  FHFA_COUNTY_CSV_HEADER,
  FHFA_LICENSE,
  parseAcsMedianValueDat,
  parseFhfaCountyCsv,
  type AcsMedianRow,
  type FhfaCountyRow,
  type PlaceBacktest,
  type SnapshotPlace,
} from "../server/utils/source-snapshot";
import type { SnapshotManifest } from "../server/utils/ingestion";

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(join(process.cwd(), path), "utf8")) as T;
}

interface SourceSnapshot {
  status: string;
  runtimeDisplay: string;
  sources: Array<
    SnapshotManifest & { originFileSha256: string; originRowCount: number }
  >;
  places: SnapshotPlace[];
  acsBaseRows: AcsMedianRow[];
  acsValidationRows: AcsMedianRow[];
  fhfaRows: FhfaCountyRow[];
  backtest: {
    baseMidpointYear: number;
    validationMidpointYear: number;
    currentYear: number;
    results: PlaceBacktest[];
  };
  blockers: string[];
}

const snapshot = readJson<SourceSnapshot>("data/source-snapshot.json");
const evidence = readJson<{
  modelledPrice: {
    gates: {
      relativeMarginOfErrorIndexableMax: number;
      relativeMarginOfErrorToolOnlyMax: number;
      cvRole: string;
    };
  };
}>("data/evidence-gates.json");

describe("ACS B25077 summary-file parser", () => {
  const text = [
    ACS_DAT_HEADER,
    "0100000US|332700|236",
    "1600000US3429220|280900|24577",
    "1600000US3471370|529100|26737",
    "1400000US34037000100|400000|10000",
  ].join("\n");

  it("extracts wanted places in wanted order, in integer cents", () => {
    const result = parseAcsMedianValueDat(text, ["3471370", "3429220"]);
    expect(result.issues).toEqual([]);
    expect(result.rows).toEqual([
      {
        geoid: "3471370",
        estimateCents: 52_910_000,
        marginOfErrorCents: 2_673_700,
      },
      {
        geoid: "3429220",
        estimateCents: 28_090_000,
        marginOfErrorCents: 2_457_700,
      },
    ]);
  });

  it("reports suppressed, top-coded, missing-MOE, duplicate, and absent places", () => {
    const messy = [
      ACS_DAT_HEADER,
      "1600000US1111111|-666666666|-222222222",
      "1600000US2222222|2000001|-333333333",
      "1600000US3333333|300000|-222222222",
      "1600000US4444444|300000|10000",
      "1600000US4444444|310000|10000",
      "1600000US5555555|not-a-number|10000",
    ].join("\n");
    const result = parseAcsMedianValueDat(messy, [
      "1111111",
      "2222222",
      "3333333",
      "4444444",
      "5555555",
      "6666666",
      "bad",
    ]);
    expect(result.rows).toEqual([
      { geoid: "3333333", estimateCents: 30_000_000, marginOfErrorCents: null },
      {
        geoid: "4444444",
        estimateCents: 30_000_000,
        marginOfErrorCents: 1_000_000,
      },
    ]);
    expect(result.issues.map((issue) => issue.code)).toEqual([
      "invalid-geoid",
      "suppressed-estimate",
      "top-coded-estimate",
      "missing-margin-of-error",
      "duplicate-geoid",
      "malformed-row",
      "missing-geoid",
    ]);
  });

  it("rejects a wrong header instead of guessing column order", () => {
    const result = parseAcsMedianValueDat("GEO_ID|B25077_001E\n", ["3429220"]);
    expect(result.rows).toEqual([]);
    expect(result.issues.map((issue) => issue.code)).toEqual(["bad-header"]);
  });
});

describe("FHFA annual county CSV parser", () => {
  it("parses, converts annual change to bps, and sorts deterministically", () => {
    const text = [
      FHFA_COUNTY_CSV_HEADER,
      'PA,"Lehigh, test",42077,2022,15.66,566.54,235.66,225.9',
      "NJ,Sussex,34037,2017,2.12,626.27,155.37,136.13",
      "NJ,Sussex,34037,2025,,1181.94,,",
    ].join("\n");
    const result = parseFhfaCountyCsv(text);
    expect(result.issues).toEqual([]);
    expect(result.rows.map((row) => `${row.countyFips}-${row.year}`)).toEqual([
      "34037-2017",
      "34037-2025",
      "42077-2022",
    ]);
    expect(result.rows[0]?.annualChangeBps).toBe(212);
    expect(result.rows[1]?.annualChangeBps).toBeNull();
    expect(result.rows[1]?.hpi1990Base).toBeNull();
    expect(result.rows[2]?.county).toBe("Lehigh, test");
  });

  it("excludes missing-index rows and reports duplicates and bad rows", () => {
    const text = [
      FHFA_COUNTY_CSV_HEADER,
      "NJ,Sussex,34037,2022,13.56,914.73,226.93,198.83",
      "NJ,Sussex,34037,2022,13.56,914.73,226.93,198.83",
      "NJ,Nowhere,34999,2022,.,.,.,.",
      "XX,Bad,123,not-a-year,1,100,100,100",
    ].join("\n");
    const result = parseFhfaCountyCsv(text);
    expect(result.rows).toHaveLength(1);
    expect(result.issues.map((issue) => issue.code)).toEqual([
      "duplicate-county-year",
      "missing-hpi",
      "invalid-county-row",
    ]);
    expect(parseFhfaCountyCsv("State,County\n").issues[0]?.code).toBe(
      "bad-header",
    );
  });
});

describe("coefficient of variation gate", () => {
  it("keeps CV diagnostic-only; the ratified gate is relative MOE", () => {
    // Jan 1, 2027 ratification (#123): one uncertainty gate, the
    // relative MOE in eligibility.ts. CV bands remain diagnostics
    // for the golden snapshot and must not be read as a gate.
    expect(evidence.modelledPrice.gates.cvRole).toBe(
      "diagnostic-only-not-a-gate",
    );
    expect(
      evidence.modelledPrice.gates.relativeMarginOfErrorIndexableMax * 10_000,
    ).toBe(MOE_INDEXABLE_MAX_BPS);
    expect(
      evidence.modelledPrice.gates.relativeMarginOfErrorToolOnlyMax * 10_000,
    ).toBe(MOE_TOOL_ONLY_MAX_BPS);
    expect(CV_PUBLISH_MAX_BPS).toBe(1_500);
    expect(CV_TOOL_ONLY_MAX_BPS).toBe(3_000);
  });

  it("computes CV from the 90% MOE and bands the boundaries", () => {
    // Hamburg validation vintage: $280,900 estimate, $24,577 MOE.
    expect(coefficientOfVariationBps(28_090_000, 2_457_700)).toBe(532);
    expect(coefficientOfVariationBps(28_090_000, null)).toBeNull();
    expect(coefficientOfVariationBps(0, 100)).toBeNull();
    expect(cvBand(1_500)).toBe("publish-eligible");
    expect(cvBand(1_501)).toBe("tool-only");
    expect(cvBand(3_000)).toBe("tool-only");
    expect(cvBand(3_001)).toBe("excluded");
    expect(cvBand(null)).toBe("excluded");
  });
});

describe("golden ACS/FHFA snapshot (non-displayed)", () => {
  it("validates every source manifest against its extracted rows", () => {
    const rowsBySource = [
      snapshot.acsBaseRows,
      snapshot.acsValidationRows,
      snapshot.fhfaRows,
    ];
    const now = new Date("2026-12-31T23:35:00Z");
    snapshot.sources.forEach((source, index) => {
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
    expect(snapshot.sources[0]?.license).toEqual(ACS_LICENSE);
    expect(snapshot.sources[2]?.license).toEqual(FHFA_LICENSE);
    expect(FHFA_LICENSE.attributionText).toContain(
      "neither endorsed nor certified by FHFA",
    );
    expect(ACS_LICENSE.attributionText).toContain("U.S. Census Bureau");
  });

  it("reproduces the golden backtest for the six seed places", () => {
    const baseByGeoid = new Map(
      snapshot.acsBaseRows.map((row) => [row.geoid, row]),
    );
    const validationByGeoid = new Map(
      snapshot.acsValidationRows.map((row) => [row.geoid, row]),
    );
    const results = snapshot.places.map((place) =>
      buildPlaceBacktest({
        place,
        acsBase: baseByGeoid.get(place.geoid),
        acsValidation: validationByGeoid.get(place.geoid),
        fhfaRows: snapshot.fhfaRows,
        baseMidpointYear: snapshot.backtest.baseMidpointYear,
        validationMidpointYear: snapshot.backtest.validationMidpointYear,
        currentYear: snapshot.backtest.currentYear,
      }),
    );
    expect(results).toEqual(snapshot.backtest.results);

    const hamburg = results.find((result) => result.placeId === "hamburg-nj")!;
    expect(hamburg.backtestPredictedCents).toBe(26_655_951);
    expect(hamburg.backtestSignedErrorBps).toBe(-511);
    expect(hamburg.modeledCurrentCents).toBe(36_295_622);
    expect(hamburg.cvBand).toBe("publish-eligible");

    // Five single-county places backtest inside the 20% downgrade
    // band. That is a method check on survey estimates, not an
    // accuracy claim; the blockers below must stay recorded.
    const backtested = results.filter(
      (result) => result.status === "backtested",
    );
    expect(backtested).toHaveLength(5);
    for (const result of backtested) {
      expect(Math.abs(result.backtestSignedErrorBps!)).toBeLessThanOrEqual(
        2_000,
      );
    }
    const bethlehem = results.find(
      (result) => result.placeId === "bethlehem-pa",
    )!;
    expect(bethlehem.status).toBe("blocked");
    expect(bethlehem.blockers).toEqual(["multi-county-place"]);
    expect(bethlehem.modeledCurrentCents).toBeNull();
    expect(snapshot.blockers.length).toBeGreaterThanOrEqual(5);
  });

  it("blocks instead of substituting when a county year is missing", () => {
    const place = snapshot.places[0]!;
    const result = buildPlaceBacktest({
      place,
      acsBase: snapshot.acsBaseRows[0],
      acsValidation: snapshot.acsValidationRows[0],
      fhfaRows: snapshot.fhfaRows.filter((row) => row.year !== 2025),
      baseMidpointYear: 2017,
      validationMidpointYear: 2022,
      currentYear: 2025,
    });
    expect(result.status).toBe("blocked");
    expect(result.blockers).toEqual(["missing-fhfa-year"]);
    expect(result.modeledCurrentCents).toBeNull();
  });

  it("leaves the displayed sample seeds untouched", () => {
    expect(snapshot.status).toBe("non-displayed-snapshot-backtest-only");
    expect(snapshot.runtimeDisplay).toBe("sample-seeds-unchanged");
    expect(
      Object.fromEntries(
        PLACES.map((place) => [place.id, place.modeledPriceCents]),
      ),
    ).toEqual({
      "hamburg-nj": 36_300_000,
      "allentown-pa": 25_000_000,
      "matamoras-pa": 28_500_000,
      "port-jervis-ny": 29_000_000,
      "bethlehem-pa": 32_000_000,
      "sussex-nj": 34_500_000,
    });
    // The snapshot model disagrees materially with two seeds, which
    // is exactly why it must not silently replace them.
    const sussex = snapshot.backtest.results.find(
      (result) => result.placeId === "sussex-nj",
    )!;
    expect(sussex.modeledCurrentCents).toBe(68_366_016);
    expect(sussex.modeledCurrentCents).not.toBe(
      PLACES.find((place) => place.id === "sussex-nj")?.modeledPriceCents,
    );
  });
});
