/**
 * Ingestion snapshots, license log, and publish/rollback (ticket #122,
 * BE-001).
 *
 * This module is the gate, not the downloader: bulk originator files
 * (ACS, FHFA) are fetched by a future ingestion job, but nothing may be
 * published unless its manifest proves source, vintage, retrieval time,
 * content hash, and a license that permits storage and display. Stale,
 * unlicensed, or unverifiable snapshots block publish and leave the
 * current pointer untouched.
 *
 * Snapshots are immutable. Publishing moves a pointer; rollback moves
 * it back. Neither mutates snapshot content.
 */
import { createHash } from "node:crypto";
import { isIsoDate } from "./assumptions";

export interface LicenseRecord {
  sourceId: string;
  licenseName: string;
  licenseUrl: string | null;
  allowsStorage: boolean;
  allowsDisplay: boolean;
  attributionRequired: boolean;
  attributionText: string | null;
  /** ISO date the license terms were reviewed. */
  reviewedAt: string;
}

export interface SnapshotManifest {
  snapshotId: string;
  sourceId: string;
  /** Source vintage label, e.g. "ACS 2020-2024 5-year". */
  vintage: string;
  /** ISO timestamp the originator file was retrieved. */
  retrievedAt: string;
  originUrl: string;
  /** Lowercase hex SHA-256 of the canonical snapshot rows. */
  contentHash: string;
  rowCount: number;
  schemaVersion: number;
  license: LicenseRecord | null;
}

export type ManifestIssueCode =
  | "missing-snapshot-id"
  | "missing-source"
  | "missing-vintage"
  | "invalid-retrieved-at"
  | "future-retrieval"
  | "stale-snapshot"
  | "invalid-origin-url"
  | "invalid-content-hash"
  | "empty-snapshot"
  | "invalid-schema-version"
  | "missing-license"
  | "license-source-mismatch"
  | "license-disallows-storage"
  | "license-disallows-display"
  | "missing-attribution"
  | "invalid-license-review-date"
  | "hash-mismatch"
  | "row-count-mismatch";

export interface ManifestIssue {
  code: ManifestIssueCode;
  message: string;
}

export interface ManifestValidation {
  ok: boolean;
  issues: ManifestIssue[];
}

/** Default freshness window for a publishable snapshot. */
export const MAX_SNAPSHOT_AGE_DAYS = 400;

const SHA256_HEX = /^[0-9a-f]{64}$/;

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries
    .map(
      ([key, entryValue]) =>
        `${JSON.stringify(key)}:${stableStringify(entryValue)}`,
    )
    .join(",")}}`;
}

/**
 * Hashes snapshot rows canonically (sorted keys, row order preserved)
 * so the same originator file always reproduces the same hash,
 * regardless of object key order in the parser.
 */
export function hashSnapshotRows(rows: readonly unknown[]): string {
  return createHash("sha256").update(stableStringify(rows)).digest("hex");
}

export interface ValidateManifestOptions {
  /** Injected clock for deterministic tests. */
  now: Date;
  maxAgeDays?: number;
  /** When provided, the manifest hash and row count must match. */
  rows?: readonly unknown[];
}

export function validateManifest(
  manifest: SnapshotManifest,
  options: ValidateManifestOptions,
): ManifestValidation {
  const issues: ManifestIssue[] = [];
  const push = (code: ManifestIssueCode, message: string) =>
    issues.push({ code, message });

  const text = (value: unknown): string =>
    typeof value === "string" ? value : "";
  if (!text(manifest.snapshotId).trim()) {
    push("missing-snapshot-id", "Snapshot id is required.");
  }
  if (!text(manifest.sourceId).trim()) {
    push("missing-source", "Source id is required.");
  }
  if (!text(manifest.vintage).trim()) {
    push("missing-vintage", "Source vintage is required.");
  }

  const retrievedAt = new Date(text(manifest.retrievedAt));
  const isoTimestamp =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      text(manifest.retrievedAt),
    ) &&
    // Reject rollover dates like 2026-02-30.
    retrievedAt.toISOString().slice(0, 10) ===
      text(manifest.retrievedAt).slice(0, 10);
  if (!isoTimestamp || Number.isNaN(retrievedAt.getTime())) {
    push("invalid-retrieved-at", "Retrieval time must be an ISO timestamp.");
  } else if (retrievedAt.getTime() > options.now.getTime()) {
    push("future-retrieval", "Retrieval time is in the future.");
  } else {
    const maxAgeDays = options.maxAgeDays ?? MAX_SNAPSHOT_AGE_DAYS;
    const ageMs = options.now.getTime() - retrievedAt.getTime();
    if (ageMs > maxAgeDays * 24 * 60 * 60 * 1000) {
      push(
        "stale-snapshot",
        `Snapshot is older than ${maxAgeDays} days and must be re-retrieved.`,
      );
    }
  }

  let originOk = false;
  try {
    const origin = new URL(text(manifest.originUrl));
    originOk =
      origin.protocol === "https:" && !origin.username && !origin.password;
  } catch {
    originOk = false;
  }
  if (!originOk) {
    push("invalid-origin-url", "Origin URL must be a valid https URL.");
  }

  if (!SHA256_HEX.test(text(manifest.contentHash))) {
    push("invalid-content-hash", "Content hash must be lowercase hex SHA-256.");
  }
  if (!Number.isInteger(manifest.rowCount) || manifest.rowCount <= 0) {
    push("empty-snapshot", "Snapshot must contain at least one row.");
  }
  if (!Number.isInteger(manifest.schemaVersion) || manifest.schemaVersion < 1) {
    push(
      "invalid-schema-version",
      "Schema version must be a positive integer.",
    );
  }

  const license = manifest.license;
  if (license === null || typeof license !== "object") {
    push(
      "missing-license",
      "No license record: publish is blocked until terms are reviewed.",
    );
  } else {
    if (license.sourceId !== manifest.sourceId) {
      push(
        "license-source-mismatch",
        "License record is for a different source than the snapshot.",
      );
    }
    if (!license.allowsStorage) {
      push(
        "license-disallows-storage",
        "License does not permit storing this source.",
      );
    }
    if (!license.allowsDisplay) {
      push(
        "license-disallows-display",
        "License does not permit displaying derived values.",
      );
    }
    if (license.attributionRequired && !text(license.attributionText).trim()) {
      push(
        "missing-attribution",
        "License requires attribution but no attribution text is recorded.",
      );
    }
    if (!text(license.licenseName).trim()) {
      push("missing-license", "License name is required.");
    }
    if (
      !isIsoDate(text(license.reviewedAt)) ||
      text(license.reviewedAt) > options.now.toISOString().slice(0, 10)
    ) {
      push(
        "invalid-license-review-date",
        "License review date must be a past YYYY-MM-DD date.",
      );
    }
  }

  if (options.rows !== undefined) {
    if (options.rows.length !== manifest.rowCount) {
      push(
        "row-count-mismatch",
        "Manifest row count does not match the snapshot rows.",
      );
    }
    if (hashSnapshotRows(options.rows) !== manifest.contentHash) {
      push(
        "hash-mismatch",
        "Snapshot rows do not reproduce the manifest content hash.",
      );
    }
  }

  return { ok: issues.length === 0, issues };
}

export interface PublishState {
  currentSnapshotId: string | null;
  previousSnapshotId: string | null;
  /** Monotonic version for optimistic-concurrency pointer writes. */
  version: number;
}

export const EMPTY_PUBLISH_STATE: PublishState = {
  currentSnapshotId: null,
  previousSnapshotId: null,
  version: 0,
};

export type PublishResult =
  | { published: true; state: PublishState }
  | { published: false; state: PublishState; issues: ManifestIssue[] };

/**
 * Atomically (as a pure transition) moves the publish pointer to a new
 * snapshot. A failed validation returns the untouched state: a bad
 * snapshot can never partially replace a good one. Re-publishing the
 * current snapshot is a no-op success so retries are safe.
 */
export function publishSnapshot(
  state: PublishState,
  manifest: SnapshotManifest,
  validation: ManifestValidation,
): PublishResult {
  if (!validation.ok) {
    return { published: false, state, issues: validation.issues };
  }
  if (state.currentSnapshotId === manifest.snapshotId) {
    return { published: true, state };
  }
  return {
    published: true,
    state: {
      currentSnapshotId: manifest.snapshotId,
      previousSnapshotId: state.currentSnapshotId,
      version: state.version + 1,
    },
  };
}

export type RollbackResult =
  | { rolledBack: true; state: PublishState }
  | { rolledBack: false; state: PublishState; reason: "no-previous-snapshot" };

/** Moves the pointer back to the previous snapshot, if one exists. */
export function rollbackSnapshot(state: PublishState): RollbackResult {
  if (state.previousSnapshotId === null) {
    return { rolledBack: false, state, reason: "no-previous-snapshot" };
  }
  return {
    rolledBack: true,
    state: {
      currentSnapshotId: state.previousSnapshotId,
      previousSnapshotId: state.currentSnapshotId,
      version: state.version + 1,
    },
  };
}

export interface LicenseLogEntry extends LicenseRecord {
  /** ISO timestamp the entry was appended to the log. */
  recordedAt: string;
}

export type LicenseLogResult =
  | { appended: true; log: LicenseLogEntry[] }
  | {
      appended: false;
      log: LicenseLogEntry[];
      reason: "duplicate" | "conflicting-terms";
    };

function sameTerms(a: LicenseRecord, b: LicenseRecord): boolean {
  return (
    a.licenseName === b.licenseName &&
    a.allowsStorage === b.allowsStorage &&
    a.allowsDisplay === b.allowsDisplay &&
    a.attributionRequired === b.attributionRequired &&
    a.attributionText === b.attributionText
  );
}

/**
 * Append-only license log. Re-recording identical terms is a duplicate;
 * recording different terms for the same source and review date is a
 * conflict that a human must resolve, never a silent overwrite.
 */
export function appendLicenseLog(
  log: readonly LicenseLogEntry[],
  entry: LicenseLogEntry,
): LicenseLogResult {
  const existing = log.filter(
    (item) =>
      item.sourceId === entry.sourceId && item.reviewedAt === entry.reviewedAt,
  );
  if (existing.some((item) => sameTerms(item, entry))) {
    return { appended: false, log: [...log], reason: "duplicate" };
  }
  if (existing.length > 0) {
    return { appended: false, log: [...log], reason: "conflicting-terms" };
  }
  return { appended: true, log: [...log, entry] };
}
