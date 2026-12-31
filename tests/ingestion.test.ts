import { describe, expect, it } from "vitest";
import {
  appendLicenseLog,
  EMPTY_PUBLISH_STATE,
  hashSnapshotRows,
  publishSnapshot,
  rollbackSnapshot,
  validateManifest,
  type LicenseLogEntry,
  type SnapshotManifest,
} from "../server/utils/ingestion";

const NOW = new Date("2026-12-31T00:00:00Z");
const ROWS = [
  { placeId: "hamburg-nj", medianCents: 36_300_000 },
  { placeId: "sussex-nj", medianCents: 34_500_000 },
];

function manifest(overrides: Partial<SnapshotManifest> = {}): SnapshotManifest {
  return {
    snapshotId: "acs-2020-2024-2026-12-31",
    sourceId: "acs",
    vintage: "ACS 2020-2024 5-year",
    retrievedAt: "2026-12-30T00:00:00Z",
    originUrl: "https://www.census.gov/programs-surveys/acs",
    contentHash: hashSnapshotRows(ROWS),
    rowCount: ROWS.length,
    schemaVersion: 1,
    license: {
      sourceId: "acs",
      licenseName: "Public domain (U.S. federal work)",
      licenseUrl: null,
      allowsStorage: true,
      allowsDisplay: true,
      attributionRequired: true,
      attributionText: "Source: U.S. Census Bureau, ACS 2020-2024.",
      reviewedAt: "2026-12-31",
    },
    ...overrides,
  };
}

describe("snapshot manifest validation", () => {
  it("accepts a complete, licensed, reproducible manifest", () => {
    const result = validateManifest(manifest(), { now: NOW, rows: ROWS });
    expect(result).toEqual({ ok: true, issues: [] });
  });

  it("hashes rows canonically regardless of key order", () => {
    const reordered = ROWS.map((row) => ({
      medianCents: row.medianCents,
      placeId: row.placeId,
    }));
    expect(hashSnapshotRows(reordered)).toBe(hashSnapshotRows(ROWS));
    expect(hashSnapshotRows([...ROWS].reverse())).not.toBe(
      hashSnapshotRows(ROWS),
    );
  });

  it("blocks publish when the license is missing or restrictive", () => {
    const missing = validateManifest(manifest({ license: null }), {
      now: NOW,
    });
    expect(missing.ok).toBe(false);
    expect(missing.issues.map((i) => i.code)).toContain("missing-license");

    const base = manifest();
    const restrictive = validateManifest(
      manifest({
        license: { ...base.license!, allowsDisplay: false },
      }),
      { now: NOW },
    );
    expect(restrictive.issues.map((i) => i.code)).toContain(
      "license-disallows-display",
    );

    const noAttribution = validateManifest(
      manifest({
        license: { ...base.license!, attributionText: "  " },
      }),
      { now: NOW },
    );
    expect(noAttribution.issues.map((i) => i.code)).toContain(
      "missing-attribution",
    );

    const wrongSource = validateManifest(
      manifest({ license: { ...base.license!, sourceId: "fhfa" } }),
      { now: NOW },
    );
    expect(wrongSource.issues.map((i) => i.code)).toContain(
      "license-source-mismatch",
    );
  });

  it("blocks stale, future, empty, and unverifiable snapshots", () => {
    const codes = (m: SnapshotManifest, rows?: unknown[]) =>
      validateManifest(m, { now: NOW, rows }).issues.map((i) => i.code);

    expect(codes(manifest({ retrievedAt: "2024-01-01T00:00:00Z" }))).toContain(
      "stale-snapshot",
    );
    expect(codes(manifest({ retrievedAt: "2027-06-01T00:00:00Z" }))).toContain(
      "future-retrieval",
    );
    expect(codes(manifest({ retrievedAt: "not-a-date" }))).toContain(
      "invalid-retrieved-at",
    );
    expect(codes(manifest({ rowCount: 0 }))).toContain("empty-snapshot");
    expect(codes(manifest({ contentHash: "XYZ" }))).toContain(
      "invalid-content-hash",
    );
    expect(codes(manifest({ originUrl: "http://example.com/x" }))).toContain(
      "invalid-origin-url",
    );
    expect(codes(manifest(), [{ placeId: "tampered" }])).toEqual(
      expect.arrayContaining(["row-count-mismatch", "hash-mismatch"]),
    );
  });
});

describe("publish pointer and rollback", () => {
  it("publishes, republishes idempotently, and rolls back", () => {
    const first = manifest();
    const published = publishSnapshot(EMPTY_PUBLISH_STATE, first, {
      ok: true,
      issues: [],
    });
    expect(published.published).toBe(true);
    expect(published.state).toEqual({
      currentSnapshotId: first.snapshotId,
      previousSnapshotId: null,
      version: 1,
    });

    const again = publishSnapshot(published.state, first, {
      ok: true,
      issues: [],
    });
    expect(again.state.version).toBe(1);

    const second = manifest({ snapshotId: "acs-2021-2025-2027-01-15" });
    const republished = publishSnapshot(published.state, second, {
      ok: true,
      issues: [],
    });
    expect(republished.state.previousSnapshotId).toBe(first.snapshotId);

    const rolled = rollbackSnapshot(republished.state);
    expect(rolled.rolledBack).toBe(true);
    expect(rolled.state.currentSnapshotId).toBe(first.snapshotId);
    expect(rolled.state.version).toBe(3);
  });

  it("never moves the pointer for a failed validation", () => {
    const state = {
      currentSnapshotId: "good",
      previousSnapshotId: null,
      version: 7,
    };
    const result = publishSnapshot(state, manifest(), {
      ok: false,
      issues: [{ code: "missing-license", message: "blocked" }],
    });
    expect(result.published).toBe(false);
    expect(result.state).toBe(state);
  });

  it("refuses rollback with no previous snapshot", () => {
    const result = rollbackSnapshot(EMPTY_PUBLISH_STATE);
    expect(result.rolledBack).toBe(false);
    expect(result.state).toBe(EMPTY_PUBLISH_STATE);
  });
});

describe("license log", () => {
  const entry: LicenseLogEntry = {
    sourceId: "acs",
    licenseName: "Public domain (U.S. federal work)",
    licenseUrl: null,
    allowsStorage: true,
    allowsDisplay: true,
    attributionRequired: true,
    attributionText: "Source: U.S. Census Bureau.",
    reviewedAt: "2026-12-31",
    recordedAt: "2026-12-31T00:00:00Z",
  };

  it("appends once, rejects duplicates and conflicting terms", () => {
    const first = appendLicenseLog([], entry);
    expect(first.appended).toBe(true);

    const duplicate = appendLicenseLog(first.log, entry);
    expect(duplicate).toMatchObject({ appended: false, reason: "duplicate" });
    expect(duplicate.log).toHaveLength(1);

    const conflict = appendLicenseLog(first.log, {
      ...entry,
      allowsDisplay: false,
    });
    expect(conflict).toMatchObject({
      appended: false,
      reason: "conflicting-terms",
    });

    const newerReview = appendLicenseLog(first.log, {
      ...entry,
      reviewedAt: "2027-06-30",
      allowsDisplay: false,
    });
    expect(newerReview.appended).toBe(true);
    expect(newerReview.log).toHaveLength(2);
  });
});
