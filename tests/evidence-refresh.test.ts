import { describe, expect, it } from "vitest";
import {
  assessRefresh,
  canonicalDiff,
  canonicalStringify,
  blsCrossCheckIssue,
  diffSnapshot,
  sha256Hex,
  validateSnapshot,
  verifyOriginHashes,
} from "../server/utils/evidence-refresh";
import { readFileSync } from "node:fs";
import { licenseRecordFor } from "../shared/trust-contracts";

// Fixture snapshots shaped like the committed ones, small enough to
// mutate per case. No network: downloads are represented by hash
// checks computed from fixture bytes.
const NOW = new Date("2027-06-01T00:00:00Z");
const HASH = "a".repeat(64);

function launchSnapshot() {
  return {
    schemaVersion: 1,
    status: "non-displayed-launch-evidence-only",
    runtimeDisplay: "sample-seeds-unchanged",
    retrievedAt: "2027-05-01T00:00:00Z",
    sources: [
      {
        snapshotId: "acs-b25077-2020-2024-launch-evidence",
        sourceId: "census-acs",
        vintage: "ACS 2020-2024 5-year estimates, table B25077",
        retrievedAt: "2027-05-01T00:00:00Z",
        originUrl:
          "https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/acsdt5y2024-b25077.dat",
        originFileSha256: HASH,
        originRowCount: 543579,
        contentHash: "b".repeat(64),
        rowCount: 1,
        schemaVersion: 1,
        license: {
          sourceId: "census-acs",
          licenseName: "Public domain (U.S. federal work, 17 U.S.C. 105)",
          licenseUrl: "https://www.census.gov/programs-surveys/acs",
          allowsStorage: true,
          allowsDisplay: true,
          attributionRequired: true,
          attributionText: "Source: U.S. Census Bureau.",
          reviewedAt: "2027-01-01",
        },
      },
    ],
    places: [
      {
        placeId: "hamburg-nj",
        geoid: "3429220",
        countyFipsList: ["34037"],
        countyBlocker: null,
      },
    ],
    acsBaseRows: [{ geoid: "3429220" }],
    acsValidationRows: [{ geoid: "3429220" }],
    fhfaRows: [{ countyFips: "34037" }],
    backtest: {
      results: [
        {
          placeId: "hamburg-nj",
          method: "single-county",
          status: "backtested",
          blockers: [],
          cvBps: 532,
          cvBand: "publish-eligible",
          relativeMoeBps: 875,
          relativeMoeBand: "indexable",
          eligibilityStatus: "indexable",
          backtestPredictedCents: 30_000_000,
          modeledCurrentCents: 36_300_000,
        },
      ],
    },
    summary: { placeCount: 1 },
    blockers: ["held-out sale prices not validated"],
  };
}

function assumptionsSnapshot() {
  return {
    schemaVersion: 1,
    status: "non-displayed-evidence",
    runtimeDisplay: "None. Runtime serves labeled sample seeds.",
    retrievedAt: "2027-05-01",
    origins: [
      {
        table: "B25103",
        url: "https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/acsdt5y2024-b25103.dat",
        vintage: "ACS 2020-2024 5-year estimates",
        retrievedAt: "2027-05-01",
        sha256: HASH,
        bytes: 15291783,
        keptRows: 69946,
        license: licenseRecordFor("census-acs"),
      },
    ],
    decisions: {},
    hamburg: { resolved: { tax: { cents: 855300, level: "place" } } },
    candidates: {
      count: 1,
      places: [
        {
          placeId: "hamburg-nj",
          taxAnnualCents: 855300,
          insuranceAnnualCents: 113027,
          utilitiesMonthlyCents: 40872,
          taxPassesGate: true,
          insurancePassesGate: true,
        },
      ],
    },
  };
}

function assess(
  rebuiltLaunch: unknown,
  rebuiltAssumptions: unknown,
  acceptAnomalies = false,
) {
  return assessRefresh({
    committed: {
      "launch-evidence": launchSnapshot(),
      "assumptions-evidence": assumptionsSnapshot(),
    },
    rebuilt: {
      "launch-evidence": rebuiltLaunch,
      "assumptions-evidence": rebuiltAssumptions,
    },
    originChecks: [],
    now: NOW,
    acceptAnomalies,
  });
}

describe("evidence refresh gate (#122)", () => {
  it("passes a clean rebuild that only moved retrieval time", () => {
    const launch = launchSnapshot();
    launch.retrievedAt = "2027-06-01T00:00:00Z";
    launch.sources[0]!.retrievedAt = "2027-06-01T00:00:00Z";
    const result = assess(launch, assumptionsSnapshot());
    expect(result.issues).toEqual([]);
    expect(result.diffs["launch-evidence"].clean).toBe(true);
    expect(result.ok).toBe(true);
    expect(result.report).toContain("clean diff");
  });

  it("fails when a downloaded origin hash mismatches the manifest", () => {
    const bytes = Buffer.from("origin file contents");
    const issues = verifyOriginHashes([
      {
        id: "acs",
        url: "https://www2.census.gov/example.dat",
        expectedSha256: sha256Hex("something else"),
        actualSha256: sha256Hex(bytes),
      },
    ]);
    expect(issues.map((issue) => issue.code)).toEqual(["origin-hash-mismatch"]);
    const matching = verifyOriginHashes([
      {
        id: "acs",
        url: "https://www2.census.gov/example.dat",
        expectedSha256: sha256Hex(bytes),
        actualSha256: sha256Hex(bytes),
      },
    ]);
    expect(matching).toEqual([]);
  });

  it("fails on schema drift: missing key, wrong version, count mismatch", () => {
    const missing = launchSnapshot() as Record<string, unknown>;
    delete missing.backtest;
    expect(
      validateSnapshot("launch-evidence", missing, NOW).map((i) => i.code),
    ).toContain("schema-drift");

    const wrongVersion = launchSnapshot();
    wrongVersion.schemaVersion = 2;
    expect(
      validateSnapshot("launch-evidence", wrongVersion, NOW).map((i) => i.code),
    ).toContain("schema-drift");

    const countMismatch = assumptionsSnapshot();
    countMismatch.candidates.count = 45;
    expect(
      validateSnapshot("assumptions-evidence", countMismatch, NOW).map(
        (i) => i.code,
      ),
    ).toContain("row-count-mismatch");
  });

  it("fails when a license record is missing or disallows storage", () => {
    const noLicense = launchSnapshot();
    noLicense.sources[0]!.license = null as never;
    expect(
      validateSnapshot("launch-evidence", noLicense, NOW).map((i) => i.code),
    ).toContain("missing-license");

    const emptyLicense = assumptionsSnapshot();
    emptyLicense.origins[0]!.license = "  " as never;
    expect(
      validateSnapshot("assumptions-evidence", emptyLicense, NOW).map(
        (i) => i.code,
      ),
    ).toContain("unstructured-license");
  });

  it("fails on stale retrieval and stale vintage", () => {
    const staleRetrieval = launchSnapshot();
    staleRetrieval.retrievedAt = "2025-01-01T00:00:00Z";
    staleRetrieval.sources[0]!.retrievedAt = "2025-01-01T00:00:00Z";
    const codes = validateSnapshot("launch-evidence", staleRetrieval, NOW).map(
      (i) => i.code,
    );
    expect(codes).toContain("stale-retrieval");
    expect(codes).toContain("stale-snapshot");

    const staleVintage = assumptionsSnapshot();
    staleVintage.origins[0]!.vintage = "ACS 2015-2019 5-year estimates";
    expect(
      validateSnapshot("assumptions-evidence", staleVintage, NOW).map(
        (i) => i.code,
      ),
    ).toContain("stale-vintage");
  });

  it("flags a value move over 10% and a band flip as anomalies", () => {
    const rebuilt = launchSnapshot();
    rebuilt.backtest.results[0]!.modeledCurrentCents = 41_000_000;
    rebuilt.backtest.results[0]!.relativeMoeBand = "tool-only";
    const diff = diffSnapshot("launch-evidence", launchSnapshot(), rebuilt);
    expect(diff.clean).toBe(false);
    const anomalyFields = diff.anomalies.map((change) => change.field);
    expect(anomalyFields).toContain("modeledCurrentCents");
    expect(anomalyFields).toContain("relativeMoeBand");
    const valueChange = diff.changes.find(
      (change) => change.field === "modeledCurrentCents",
    );
    expect(valueChange?.deltaBps).toBeGreaterThan(1000);

    // Unreviewed anomalies fail the gate; reviewed ones pass.
    expect(assess(rebuilt, assumptionsSnapshot()).ok).toBe(false);
    expect(assess(rebuilt, assumptionsSnapshot(), true).ok).toBe(true);
  });

  it("reports small value moves without flagging them", () => {
    const rebuilt = assumptionsSnapshot();
    rebuilt.candidates.places[0]!.taxAnnualCents = 860000;
    const diff = diffSnapshot(
      "assumptions-evidence",
      assumptionsSnapshot(),
      rebuilt,
    );
    expect(diff.changes).toHaveLength(1);
    expect(diff.anomalies).toEqual([]);
    expect(assess(launchSnapshot(), rebuilt).ok).toBe(true);
  });

  it("flags blocker and gate changes as anomalies", () => {
    const rebuilt = launchSnapshot();
    rebuilt.blockers = [];
    const diff = diffSnapshot("launch-evidence", launchSnapshot(), rebuilt);
    expect(diff.anomalies.map((change) => change.reason)).toContain(
      "blocker removed",
    );

    const gateFlip = assumptionsSnapshot();
    gateFlip.candidates.places[0]!.taxPassesGate = false;
    const gateDiff = diffSnapshot(
      "assumptions-evidence",
      assumptionsSnapshot(),
      gateFlip,
    );
    expect(gateDiff.anomalies.map((change) => change.field)).toContain(
      "taxPassesGate",
    );
  });

  it("cross-checks transcribed R-CPI-U-RS growth against CPI-U", () => {
    const transcribed = [
      { year: 2015, annualAverage: 348.3 },
      { year: 2024, annualAverage: 462.5 },
    ];
    const cpiU = new Map([
      [2015, 237.017],
      [2024, 313.689],
    ]);
    expect(blsCrossCheckIssue(transcribed, cpiU)).toBeNull();

    const slipped = [
      { year: 2015, annualAverage: 348.3 },
      { year: 2024, annualAverage: 4625 },
    ];
    expect(blsCrossCheckIssue(slipped, cpiU)?.code).toBe("bls-cross-check");
    expect(blsCrossCheckIssue(transcribed, new Map())?.code).toBe(
      "bls-cross-check",
    );
  });
});

describe("pool/nearby/validation gate (#122 P1)", () => {
  const gateNow = new Date("2027-01-15T00:00:00Z");
  const read = (name: string) =>
    JSON.parse(readFileSync(`data/${name}`, "utf8"));

  it("committed pool, nearby, validation, and assumptions pass", () => {
    for (const [kind, file] of [
      ["pool-evidence", "pool-evidence.json"],
      ["nearby-evidence", "nearby-evidence.json"],
      ["validation-evidence", "validation-evidence.json"],
      ["assumptions-evidence", "assumptions-evidence.json"],
    ] as const) {
      expect(validateSnapshot(kind, read(file), gateNow), kind).toEqual([]);
    }
  });

  it("free-text pool license fails closed", () => {
    const pool = read("pool-evidence.json");
    pool.sources[0].license = "Public domain, trust me.";
    const issues = validateSnapshot("pool-evidence", pool, gateNow);
    expect(issues.map((issue) => issue.code)).toContain("unstructured-license");
  });

  it("unknown or missing pool origin fails the allowlist", () => {
    const pool = read("pool-evidence.json");
    pool.sources = pool.sources.filter(
      (source: { source: string }) => source.source !== "trashSeed",
    );
    pool.sources.push({ ...pool.sources[0], source: "eiaPrices" });
    const codes = validateSnapshot("pool-evidence", pool, gateNow).map(
      (issue) => issue.code,
    );
    expect(codes).toContain("missing-origin");
    expect(codes).toContain("unknown-origin");
  });

  it("missing per-origin retrieval date fails", () => {
    const pool = read("pool-evidence.json");
    delete pool.sources[1].retrievedAt;
    const codes = validateSnapshot("pool-evidence", pool, gateNow).map(
      (issue) => issue.code,
    );
    expect(codes).toContain("missing-retrieved-at");
  });

  it("attribution drift from the trust contract fails", () => {
    const pool = read("pool-evidence.json");
    pool.sources[1].license = {
      ...pool.sources[1].license,
      attributionText: "Source: Census.",
    };
    const codes = validateSnapshot("pool-evidence", pool, gateNow).map(
      (issue) => issue.code,
    );
    expect(codes).toContain("attribution-mismatch");
  });

  it("canonical diff ignores key order and retrieval dates", () => {
    const before = { b: 1, a: { retrievedAt: "2027-01-01", v: 100 } };
    const after = { a: { v: 100, retrievedAt: "2027-02-01" }, b: 1 };
    expect(canonicalStringify(before)).not.toBe(canonicalStringify(after));
    expect(canonicalDiff("pool-evidence", before, after).clean).toBe(true);
  });

  it("canonical diff flags license and large numeric moves", () => {
    const diff = canonicalDiff(
      "pool-evidence",
      { places: [[100]], sources: [{ license: { allowsDisplay: true } }] },
      { places: [[200]], sources: [{ license: { allowsDisplay: false } }] },
    );
    expect(diff.anomalies.length).toBeGreaterThanOrEqual(2);
  });
});
