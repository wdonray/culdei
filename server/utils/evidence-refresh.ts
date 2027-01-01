/**
 * Evidence snapshot refresh validation and diff review (ticket #122).
 *
 * Pure logic for scripts/refresh-evidence.ts: the script downloads
 * origins and rebuilds snapshots into a temp directory; this module
 * decides whether the rebuilt snapshots may replace the committed
 * ones. Nothing here touches the network, the filesystem, or any
 * displayed value. A refresh is publishable only when schema, hash,
 * row-count, vintage, staleness, and license checks pass and every
 * anomaly in the diff has been reviewed by a human.
 */
import { createHash } from "node:crypto";
import { validateManifest, type SnapshotManifest } from "./ingestion";

export type SnapshotKind = "launch-evidence" | "assumptions-evidence";

export interface RefreshIssue {
  code: string;
  message: string;
}

export interface DiffChange {
  kind: string;
  id: string;
  field: string;
  before: unknown;
  after: unknown;
  deltaBps: number | null;
  anomaly: boolean;
  reason: string | null;
}

export interface SnapshotDiff {
  changes: DiffChange[];
  anomalies: DiffChange[];
  clean: boolean;
}

/** A per-place value move larger than this needs human review. */
export const ANOMALY_VALUE_DELTA_BPS = 1000;
/** An origin row-count move larger than this needs human review. */
export const ANOMALY_ROW_COUNT_DELTA_BPS = 500;
/** Retrieval older than this is stale (matches ingestion gate). */
export const MAX_RETRIEVAL_AGE_DAYS = 400;
/**
 * A source whose newest vintage year is more than this many years
 * behind the current year is stale: ACS 5-year and FHFA annual
 * vintages land yearly, so a three-year gap means a missed refresh.
 */
export const MAX_VINTAGE_YEAR_LAG = 3;
/** R-CPI-U-RS vs CPI-U cumulative growth cross-check tolerance. */
export const BLS_CROSS_CHECK_TOLERANCE_BPS = 100;

const SHA256_HEX = /^[0-9a-f]{64}$/;

type Record_ = Record<string, unknown>;

function isRecord(value: unknown): value is Record_ {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export interface OriginHashCheck {
  id: string;
  url: string;
  expectedSha256: string;
  actualSha256: string;
}

/**
 * Downloaded origin bytes must hash to the value the committed
 * manifest recorded. A mismatch means the origin changed under the
 * same URL (a revision or a new vintage) or the download is corrupt;
 * either way the refresh stops for review instead of guessing.
 */
export function verifyOriginHashes(
  checks: readonly OriginHashCheck[],
): RefreshIssue[] {
  const issues: RefreshIssue[] = [];
  for (const check of checks) {
    if (!SHA256_HEX.test(check.expectedSha256)) {
      issues.push({
        code: "invalid-expected-hash",
        message: `${check.id}: committed manifest hash is not SHA-256 hex.`,
      });
    } else if (check.actualSha256 !== check.expectedSha256) {
      issues.push({
        code: "origin-hash-mismatch",
        message:
          `${check.id}: downloaded origin SHA-256 ${check.actualSha256} ` +
          `does not match committed ${check.expectedSha256} (${check.url}). ` +
          "The origin changed or the download is corrupt; review before " +
          "accepting, and update the builder vintage first if this is a " +
          "new release.",
      });
    }
  }
  return issues;
}

function stalenessIssues(
  id: string,
  retrievedAt: string,
  vintage: string,
  now: Date,
): RefreshIssue[] {
  const issues: RefreshIssue[] = [];
  const retrieved = new Date(retrievedAt);
  if (Number.isNaN(retrieved.getTime())) {
    issues.push({
      code: "invalid-retrieved-at",
      message: `${id}: retrievedAt "${retrievedAt}" is not a valid date.`,
    });
  } else {
    const ageDays =
      (now.getTime() - retrieved.getTime()) / (24 * 60 * 60 * 1000);
    if (ageDays < 0) {
      issues.push({
        code: "future-retrieval",
        message: `${id}: retrievedAt ${retrievedAt} is in the future.`,
      });
    } else if (ageDays > MAX_RETRIEVAL_AGE_DAYS) {
      issues.push({
        code: "stale-retrieval",
        message:
          `${id}: retrieved ${retrievedAt}, ${Math.floor(ageDays)} days ` +
          `ago, past the ${MAX_RETRIEVAL_AGE_DAYS}-day staleness gate.`,
      });
    }
  }
  const years = [...vintage.matchAll(/\b(20\d{2})\b/g)].map((m) =>
    Number(m[1]),
  );
  if (years.length === 0) {
    issues.push({
      code: "missing-vintage-year",
      message: `${id}: vintage "${vintage}" names no year.`,
    });
  } else {
    const newest = Math.max(...years);
    if (now.getUTCFullYear() - newest > MAX_VINTAGE_YEAR_LAG) {
      issues.push({
        code: "stale-vintage",
        message:
          `${id}: newest vintage year ${newest} is more than ` +
          `${MAX_VINTAGE_YEAR_LAG} years behind ${now.getUTCFullYear()}; ` +
          "a newer release has almost certainly landed.",
      });
    }
  }
  return issues;
}

function licenseIssues(id: string, license: unknown): RefreshIssue[] {
  if (typeof license === "string") {
    return license.trim()
      ? []
      : [
          {
            code: "missing-license",
            message: `${id}: license record is empty.`,
          },
        ];
  }
  if (!isRecord(license)) {
    return [
      {
        code: "missing-license",
        message: `${id}: no license record; publish is blocked.`,
      },
    ];
  }
  const issues: RefreshIssue[] = [];
  if (!asString(license.licenseName).trim()) {
    issues.push({
      code: "missing-license-name",
      message: `${id}: license record names no license.`,
    });
  }
  if (license.allowsStorage !== true) {
    issues.push({
      code: "license-disallows-storage",
      message: `${id}: license does not permit storage.`,
    });
  }
  if (license.allowsDisplay !== true) {
    issues.push({
      code: "license-disallows-display",
      message: `${id}: license does not permit displaying derived values.`,
    });
  }
  if (
    license.attributionRequired === true &&
    !asString(license.attributionText).trim()
  ) {
    issues.push({
      code: "missing-attribution",
      message: `${id}: license requires attribution but none is recorded.`,
    });
  }
  return issues;
}

const LAUNCH_REQUIRED_KEYS = [
  "schemaVersion",
  "status",
  "runtimeDisplay",
  "retrievedAt",
  "sources",
  "places",
  "acsBaseRows",
  "acsValidationRows",
  "fhfaRows",
  "backtest",
  "summary",
  "blockers",
] as const;

const ASSUMPTIONS_REQUIRED_KEYS = [
  "schemaVersion",
  "status",
  "runtimeDisplay",
  "retrievedAt",
  "origins",
  "decisions",
  "hamburg",
  "candidates",
] as const;

/**
 * Structural validation of one rebuilt snapshot: required keys,
 * schema version, per-source manifest fields, license records,
 * staleness, and internal row-count consistency. Schema drift (a
 * renamed key, a missing license, a count that no longer matches
 * its rows) fails here instead of reaching the diff.
 */
export function validateSnapshot(
  kind: SnapshotKind,
  snapshot: unknown,
  now: Date,
): RefreshIssue[] {
  const issues: RefreshIssue[] = [];
  const push = (code: string, message: string) =>
    issues.push({ code, message });
  if (!isRecord(snapshot)) {
    return [{ code: "not-an-object", message: `${kind}: not a JSON object.` }];
  }
  const required =
    kind === "launch-evidence"
      ? LAUNCH_REQUIRED_KEYS
      : ASSUMPTIONS_REQUIRED_KEYS;
  for (const key of required) {
    if (!(key in snapshot)) {
      push("schema-drift", `${kind}: required key "${key}" is missing.`);
    }
  }
  if (snapshot.schemaVersion !== 1) {
    push(
      "schema-drift",
      `${kind}: schemaVersion ${JSON.stringify(snapshot.schemaVersion)} ` +
        "is not the supported version 1.",
    );
  }
  if (!asString(snapshot.status).startsWith("non-displayed")) {
    push(
      "schema-drift",
      `${kind}: status "${asString(snapshot.status)}" does not record ` +
        "the snapshot as non-displayed.",
    );
  }
  if (
    snapshot.runtimeDisplay !== undefined &&
    !/sample/.test(asString(snapshot.runtimeDisplay))
  ) {
    push(
      "schema-drift",
      `${kind}: runtimeDisplay must record labeled sample serving.`,
    );
  }
  issues.push(
    ...stalenessIssues(
      kind,
      asString(snapshot.retrievedAt),
      // Top-level vintage comes from the sources below; the
      // retrieval check is the one that binds here.
      String(now.getUTCFullYear()),
      now,
    ).filter((issue) => issue.code !== "missing-vintage-year"),
  );

  if (kind === "launch-evidence") {
    const sources = asArray(snapshot.sources);
    if (sources.length === 0) {
      push("schema-drift", "launch-evidence: sources list is empty.");
    }
    for (const raw of sources) {
      if (!isRecord(raw)) {
        push("schema-drift", "launch-evidence: a source is not an object.");
        continue;
      }
      const id = asString(raw.snapshotId) || "(unnamed source)";
      // Reuse the ingestion publish gate for manifest fields,
      // license, and the 400-day staleness rule.
      const manifest = raw as unknown as SnapshotManifest;
      for (const issue of validateManifest(manifest, { now }).issues) {
        push(issue.code, `${id}: ${issue.message}`);
      }
      if (!/\b20\d{2}\b/.test(asString(raw.vintage))) {
        push("missing-vintage-year", `${id}: vintage names no year.`);
      }
      // Null is the transcribed BLS source: no origin file exists
      // to hash. A present non-null value must be a real hash.
      if (
        raw.originFileSha256 !== undefined &&
        raw.originFileSha256 !== null &&
        !SHA256_HEX.test(asString(raw.originFileSha256))
      ) {
        push(
          "invalid-origin-hash",
          `${id}: originFileSha256 is not SHA-256 hex.`,
        );
      }
      if (
        typeof raw.originRowCount !== "number" ||
        !Number.isInteger(raw.originRowCount) ||
        raw.originRowCount <= 0
      ) {
        push(
          "schema-drift",
          `${id}: originRowCount must be a positive integer.`,
        );
      }
    }
    const places = asArray(snapshot.places);
    const backtest = isRecord(snapshot.backtest) ? snapshot.backtest : {};
    const results = asArray(backtest.results);
    if (places.length === 0 || results.length !== places.length) {
      push(
        "row-count-mismatch",
        `launch-evidence: ${places.length} places but ` +
          `${results.length} backtest results.`,
      );
    }
    const placeIdList = places.map((place) =>
      isRecord(place) ? asString(place.placeId) : "",
    );
    const placeIds = new Set(placeIdList);
    if (placeIds.size !== placeIdList.length || placeIds.has("")) {
      push("schema-drift", "launch-evidence: duplicate or missing placeId.");
    }
    const resultIdList = results.map((result) =>
      isRecord(result) ? asString(result.placeId) : "",
    );
    if (new Set(resultIdList).size !== resultIdList.length) {
      push(
        "schema-drift",
        "launch-evidence: duplicate backtest result placeId.",
      );
    }
    for (const result of results) {
      if (isRecord(result) && !placeIds.has(asString(result.placeId))) {
        push(
          "schema-drift",
          `launch-evidence: backtest result for unknown place ` +
            `"${asString(result.placeId)}".`,
        );
      }
    }
    for (const key of ["acsBaseRows", "acsValidationRows", "fhfaRows"]) {
      if (asArray(snapshot[key]).length === 0) {
        push("row-count-mismatch", `launch-evidence: ${key} is empty.`);
      }
    }
  } else {
    const origins = asArray(snapshot.origins);
    if (origins.length === 0) {
      push("schema-drift", "assumptions-evidence: origins list is empty.");
    }
    for (const raw of origins) {
      if (!isRecord(raw)) {
        push(
          "schema-drift",
          "assumptions-evidence: an origin is not an object.",
        );
        continue;
      }
      const id = `assumptions ${asString(raw.table) || "(unnamed table)"}`;
      if (!SHA256_HEX.test(asString(raw.sha256))) {
        push("invalid-origin-hash", `${id}: sha256 is not SHA-256 hex.`);
      }
      if (typeof raw.bytes !== "number" || raw.bytes <= 0) {
        push("schema-drift", `${id}: bytes must be positive.`);
      }
      if (typeof raw.keptRows !== "number" || raw.keptRows <= 0) {
        push("row-count-mismatch", `${id}: keptRows must be positive.`);
      }
      if (!asString(raw.url).startsWith("https://")) {
        push("invalid-origin-url", `${id}: url must be https.`);
      }
      issues.push(...licenseIssues(id, raw.license));
      issues.push(
        ...stalenessIssues(
          id,
          asString(raw.retrievedAt),
          String(now.getUTCFullYear()),
          now,
        ).filter((issue) => issue.code !== "missing-vintage-year"),
      );
      if (!/\b20\d{2}\b/.test(asString(raw.vintage))) {
        push("missing-vintage-year", `${id}: vintage names no year.`);
      }
    }
    const candidates = isRecord(snapshot.candidates) ? snapshot.candidates : {};
    const candidatePlaces = asArray(candidates.places);
    if (
      typeof candidates.count !== "number" ||
      candidates.count !== candidatePlaces.length ||
      candidatePlaces.length === 0
    ) {
      push(
        "row-count-mismatch",
        `assumptions-evidence: candidates.count ` +
          `${JSON.stringify(candidates.count)} but ` +
          `${candidatePlaces.length} candidate places.`,
      );
    }
  }
  // Vintage freshness binds the newest source, not each one: the
  // backtest base vintage (2015-2019) is intentionally old, but if
  // even the newest vintage lags, a release was missed.
  const sourceRows =
    kind === "launch-evidence"
      ? asArray(snapshot.sources)
      : asArray(snapshot.origins);
  const vintageYears = sourceRows.flatMap((row) =>
    isRecord(row)
      ? [...asString(row.vintage).matchAll(/\b(20\d{2})\b/g)].map((m) =>
          Number(m[1]),
        )
      : [],
  );
  if (
    vintageYears.length > 0 &&
    now.getUTCFullYear() - Math.max(...vintageYears) > MAX_VINTAGE_YEAR_LAG
  ) {
    push(
      "stale-vintage",
      `${kind}: newest source vintage year ${Math.max(...vintageYears)} ` +
        `is more than ${MAX_VINTAGE_YEAR_LAG} years behind ` +
        `${now.getUTCFullYear()}; a newer release has almost ` +
        "certainly landed.",
    );
  }
  return issues;
}

function deltaBps(before: unknown, after: unknown): number | null {
  if (typeof before !== "number" || typeof after !== "number") return null;
  if (before === 0) return after === 0 ? 0 : null;
  return Math.round(((after - before) / Math.abs(before)) * 10_000);
}

function sameValue(before: unknown, after: unknown): boolean {
  return JSON.stringify(before) === JSON.stringify(after);
}

interface FieldSpec {
  field: string;
  /** Numeric fields get delta/anomaly treatment. */
  numeric?: boolean;
  /** Any change to this field is an anomaly needing review. */
  anomalyOnChange?: boolean;
}

function diffRows(
  changes: DiffChange[],
  kind: string,
  beforeRows: readonly unknown[],
  afterRows: readonly unknown[],
  idField: string,
  fields: readonly FieldSpec[],
): void {
  const beforeById = new Map<string, Record_>();
  for (const row of beforeRows) {
    if (isRecord(row)) beforeById.set(asString(row[idField]), row);
  }
  const afterById = new Map<string, Record_>();
  for (const row of afterRows) {
    if (isRecord(row)) afterById.set(asString(row[idField]), row);
  }
  for (const id of [...beforeById.keys()].sort()) {
    if (!afterById.has(id)) {
      changes.push({
        kind,
        id,
        field: "(row)",
        before: "present",
        after: "removed",
        deltaBps: null,
        anomaly: true,
        reason: "row removed",
      });
    }
  }
  for (const id of [...afterById.keys()].sort()) {
    const after = afterById.get(id)!;
    const before = beforeById.get(id);
    if (!before) {
      changes.push({
        kind,
        id,
        field: "(row)",
        before: "absent",
        after: "added",
        deltaBps: null,
        anomaly: true,
        reason: "row added",
      });
      continue;
    }
    for (const spec of fields) {
      const beforeValue = before[spec.field];
      const afterValue = after[spec.field];
      if (sameValue(beforeValue, afterValue)) continue;
      const delta = spec.numeric ? deltaBps(beforeValue, afterValue) : null;
      // A numeric field changing from zero, null, or a formatted
      // string to a real value has no delta; that is exactly the
      // unreviewed jump the gate exists to catch.
      const valueAnomaly =
        (delta !== null && Math.abs(delta) > ANOMALY_VALUE_DELTA_BPS) ||
        (spec.numeric === true && delta === null);
      changes.push({
        kind,
        id,
        field: spec.field,
        before: beforeValue ?? null,
        after: afterValue ?? null,
        deltaBps: delta,
        anomaly: valueAnomaly || spec.anomalyOnChange === true,
        reason: valueAnomaly
          ? delta === null
            ? "numeric value appeared or changed type"
            : `move over ${ANOMALY_VALUE_DELTA_BPS / 100}%`
          : spec.anomalyOnChange
            ? "gate, band, or blocker change"
            : null,
      });
    }
  }
}

const LAUNCH_RESULT_FIELDS: readonly FieldSpec[] = [
  { field: "modeledCurrentCents", numeric: true },
  { field: "backtestPredictedCents", numeric: true },
  { field: "relativeMoeBps", numeric: true },
  { field: "cvBps", numeric: true },
  { field: "relativeMoeBand", anomalyOnChange: true },
  { field: "cvBand", anomalyOnChange: true },
  { field: "eligibilityStatus", anomalyOnChange: true },
  { field: "status", anomalyOnChange: true },
  { field: "blockers", anomalyOnChange: true },
  { field: "method", anomalyOnChange: true },
];

const LAUNCH_PLACE_FIELDS: readonly FieldSpec[] = [
  { field: "geoid", anomalyOnChange: true },
  { field: "countyFipsList", anomalyOnChange: true },
  { field: "countyBlocker", anomalyOnChange: true },
];

const ASSUMPTION_PLACE_FIELDS: readonly FieldSpec[] = [
  { field: "taxAnnualCents", numeric: true },
  { field: "insuranceAnnualCents", numeric: true },
  { field: "utilitiesMonthlyCents", numeric: true },
  { field: "taxPassesGate", anomalyOnChange: true },
  { field: "insurancePassesGate", anomalyOnChange: true },
];

function diffBlockers(
  changes: DiffChange[],
  kind: string,
  before: unknown,
  after: unknown,
): void {
  const beforeSet = new Set(asArray(before).map(asString));
  const afterSet = new Set(asArray(after).map(asString));
  for (const blocker of [...afterSet].sort()) {
    if (!beforeSet.has(blocker)) {
      changes.push({
        kind,
        id: "(snapshot)",
        field: "blockers",
        before: null,
        after: blocker,
        deltaBps: null,
        anomaly: true,
        reason: "blocker added",
      });
    }
  }
  for (const blocker of [...beforeSet].sort()) {
    if (!afterSet.has(blocker)) {
      changes.push({
        kind,
        id: "(snapshot)",
        field: "blockers",
        before: blocker,
        after: null,
        deltaBps: null,
        anomaly: true,
        reason: "blocker removed",
      });
    }
  }
}

function diffSources(
  changes: DiffChange[],
  kind: string,
  beforeRows: readonly unknown[],
  afterRows: readonly unknown[],
  idField: string,
  hashField: string,
): void {
  diffRows(changes, kind, beforeRows, afterRows, idField, [
    { field: "vintage", anomalyOnChange: true },
    { field: hashField, anomalyOnChange: true },
    { field: "contentHash", anomalyOnChange: true },
    { field: "license", anomalyOnChange: true },
  ]);
  // Row counts get their own threshold: small growth is normal for
  // a new vintage, a large swing means the file shape changed.
  const beforeById = new Map<string, Record_>();
  for (const row of beforeRows) {
    if (isRecord(row)) beforeById.set(asString(row[idField]), row);
  }
  for (const row of afterRows) {
    if (!isRecord(row)) continue;
    const id = asString(row[idField]);
    const before = beforeById.get(id);
    if (!before) continue;
    for (const field of ["rowCount", "originRowCount", "keptRows", "bytes"]) {
      if (!(field in before) && !(field in row)) continue;
      if (sameValue(before[field], row[field])) continue;
      const delta = deltaBps(before[field], row[field]);
      const anomaly =
        delta === null || Math.abs(delta) > ANOMALY_ROW_COUNT_DELTA_BPS;
      changes.push({
        kind,
        id,
        field,
        before: before[field] ?? null,
        after: row[field] ?? null,
        deltaBps: delta,
        anomaly,
        reason: anomaly
          ? `row-count move over ${ANOMALY_ROW_COUNT_DELTA_BPS / 100}%`
          : null,
      });
    }
  }
}

/**
 * Human-reviewable diff between the committed snapshot and a
 * rebuilt one. Retrieval timestamps are ignored (they always move);
 * everything a reviewer cares about is reported: per-place value
 * deltas, gate/band flips, blocker changes, source vintage/hash/
 * license changes, and row-count swings. Anomalies are the subset
 * that must be explicitly accepted before a write.
 */
export function diffSnapshot(
  kind: SnapshotKind,
  committed: unknown,
  rebuilt: unknown,
): SnapshotDiff {
  const changes: DiffChange[] = [];
  const before = isRecord(committed) ? committed : {};
  const after = isRecord(rebuilt) ? rebuilt : {};
  if (kind === "launch-evidence") {
    diffSources(
      changes,
      kind,
      asArray(before.sources),
      asArray(after.sources),
      "snapshotId",
      "originFileSha256",
    );
    diffRows(
      changes,
      kind,
      asArray(before.places),
      asArray(after.places),
      "placeId",
      LAUNCH_PLACE_FIELDS,
    );
    const beforeResults = isRecord(before.backtest)
      ? asArray(before.backtest.results)
      : [];
    const afterResults = isRecord(after.backtest)
      ? asArray(after.backtest.results)
      : [];
    diffRows(
      changes,
      kind,
      beforeResults,
      afterResults,
      "placeId",
      LAUNCH_RESULT_FIELDS,
    );
    diffBlockers(changes, kind, before.blockers, after.blockers);
  } else {
    diffSources(
      changes,
      kind,
      asArray(before.origins),
      asArray(after.origins),
      "table",
      "sha256",
    );
    const beforeCandidates = isRecord(before.candidates)
      ? asArray(before.candidates.places)
      : [];
    const afterCandidates = isRecord(after.candidates)
      ? asArray(after.candidates.places)
      : [];
    diffRows(
      changes,
      kind,
      beforeCandidates,
      afterCandidates,
      "placeId",
      ASSUMPTION_PLACE_FIELDS,
    );
    const beforeHamburg = isRecord(before.hamburg) ? before.hamburg : {};
    const afterHamburg = isRecord(after.hamburg) ? after.hamburg : {};
    if (!sameValue(beforeHamburg.resolved, afterHamburg.resolved)) {
      changes.push({
        kind,
        id: "hamburg-nj",
        field: "resolved",
        before: beforeHamburg.resolved ?? null,
        after: afterHamburg.resolved ?? null,
        deltaBps: null,
        anomaly: true,
        reason: "Hamburg resolved assumption values changed",
      });
    }
  }
  const anomalies = changes.filter((change) => change.anomaly);
  return { changes, anomalies, clean: changes.length === 0 };
}

export interface RefreshAssessment {
  ok: boolean;
  issues: RefreshIssue[];
  diffs: Record<SnapshotKind, SnapshotDiff>;
  report: string;
}

function formatValue(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

export function formatDiffReport(
  diffs: Record<SnapshotKind, SnapshotDiff>,
  issues: readonly RefreshIssue[],
): string {
  const lines: string[] = [];
  if (issues.length > 0) {
    lines.push(`Validation failures (${issues.length}):`);
    for (const issue of issues)
      lines.push(`  FAIL [${issue.code}] ${issue.message}`);
  } else {
    lines.push(
      "Validation: all schema, hash, row-count, vintage, staleness, and license checks passed.",
    );
  }
  for (const kind of Object.keys(diffs) as SnapshotKind[]) {
    const diff = diffs[kind];
    if (diff.clean) {
      lines.push(`${kind}: clean diff (no changes beyond retrieval time).`);
      continue;
    }
    lines.push(
      `${kind}: ${diff.changes.length} change(s), ` +
        `${diff.anomalies.length} anomaly(ies) needing review.`,
    );
    for (const change of diff.changes) {
      const delta =
        change.deltaBps === null
          ? ""
          : ` (${change.deltaBps >= 0 ? "+" : ""}${(change.deltaBps / 100).toFixed(2)}%)`;
      const flag = change.anomaly ? ` ANOMALY: ${change.reason}` : "";
      lines.push(
        `  ${change.id} ${change.field}: ${formatValue(change.before)} -> ` +
          `${formatValue(change.after)}${delta}${flag}`,
      );
    }
  }
  return lines.join("\n");
}

/**
 * Full gate for one refresh: origin hashes, rebuilt-snapshot
 * validation, and diff anomalies. `acceptAnomalies` records that a
 * human reviewed the diff report; validation failures can never be
 * accepted away.
 */
export function assessRefresh(input: {
  committed: Record<SnapshotKind, unknown>;
  rebuilt: Record<SnapshotKind, unknown>;
  originChecks: readonly OriginHashCheck[];
  now: Date;
  acceptAnomalies: boolean;
}): RefreshAssessment {
  const issues: RefreshIssue[] = [...verifyOriginHashes(input.originChecks)];
  const diffs = {} as Record<SnapshotKind, SnapshotDiff>;
  for (const kind of ["launch-evidence", "assumptions-evidence"] as const) {
    issues.push(...validateSnapshot(kind, input.rebuilt[kind], input.now));
    diffs[kind] = diffSnapshot(
      kind,
      input.committed[kind],
      input.rebuilt[kind],
    );
  }
  const anomalyCount =
    diffs["launch-evidence"].anomalies.length +
    diffs["assumptions-evidence"].anomalies.length;
  const ok =
    issues.length === 0 && (anomalyCount === 0 || input.acceptAnomalies);
  return { ok, issues, diffs, report: formatDiffReport(diffs, issues) };
}

/**
 * Cross-check transcribed R-CPI-U-RS annual averages against the
 * BLS public API CPI-U annual averages (CUUR0000SA0, period M13).
 * The two indexes differ by methodology, so levels never match;
 * cumulative growth over the transcribed window must agree within
 * tolerance. This catches transcription slips, not methodology.
 * Returns an issue, or null when the check passes.
 */
export function blsCrossCheckIssue(
  transcribed: readonly { year: number; annualAverage: number }[],
  cpiUAnnualAverages: ReadonlyMap<number, number>,
): RefreshIssue | null {
  if (transcribed.length < 2) {
    return {
      code: "bls-cross-check",
      message: "R-CPI-U-RS transcription has fewer than two years.",
    };
  }
  const sorted = [...transcribed].sort((a, b) => a.year - b.year);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const cpiFirst = cpiUAnnualAverages.get(first.year);
  const cpiLast = cpiUAnnualAverages.get(last.year);
  if (cpiFirst === undefined || cpiLast === undefined) {
    return {
      code: "bls-cross-check",
      message:
        `BLS API CPI-U annual averages missing for ${first.year} or ` +
        `${last.year}; cross-check could not run.`,
    };
  }
  const rGrowthBps = Math.round(
    (last.annualAverage / first.annualAverage - 1) * 10_000,
  );
  const cpiGrowthBps = Math.round((cpiLast / cpiFirst - 1) * 10_000);
  const gap = Math.abs(rGrowthBps - cpiGrowthBps);
  if (gap > BLS_CROSS_CHECK_TOLERANCE_BPS) {
    return {
      code: "bls-cross-check",
      message:
        `R-CPI-U-RS cumulative growth ${first.year}-${last.year} is ` +
        `${(rGrowthBps / 100).toFixed(2)}% vs CPI-U ` +
        `${(cpiGrowthBps / 100).toFixed(2)}%, a ${(gap / 100).toFixed(2)}% ` +
        `gap past the ${BLS_CROSS_CHECK_TOLERANCE_BPS / 100}% tolerance. ` +
        "Re-transcribe from the BLS workbook before accepting.",
    };
  }
  return null;
}
