/**
 * Assumptions registry (ticket #124, BE-003).
 *
 * Every estimate the calculation uses is a pure number: integer cents for
 * money, integer basis points for rates. Each entry carries its source,
 * source date, and confidence so the UI can show provenance instead of
 * presenting an estimate as a fact. No formatted strings, no locale.
 *
 * Utilities resolve through a fallback chain and only fail after every
 * source has failed. A user override always wins, including an explicit
 * zero.
 */

export type AssumptionConfidence = "high" | "medium" | "low";

export type AssumptionKey =
  | "home-price"
  | "mortgage-rate"
  | "property-tax"
  | "home-insurance"
  | "closing-costs"
  | "maintenance"
  | "pmi"
  | "utilities"
  | "hoa";

export interface AssumptionEntry {
  key: AssumptionKey;
  /** Integer cents when the assumption is a money amount, else null. */
  valueCents: number | null;
  /** Integer basis points when the assumption is a rate, else null. */
  valueBps: number | null;
  sourceLabel: string;
  /** ISO calendar date (YYYY-MM-DD) the source value is from. */
  sourceDate: string;
  confidence: AssumptionConfidence;
  /** True when the user may edit the value (rate, utilities, HOA). */
  editable: boolean;
}

export interface AssumptionIssue {
  key: string;
  code:
    | "missing-value"
    | "both-values"
    | "non-integer"
    | "out-of-range"
    | "missing-source"
    | "invalid-source-date"
    | "duplicate-key";
  message: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/**
 * Validates a registry before it is published or served. An estimate
 * without a source, date, or integer value must never reach a verdict.
 */
export function validateAssumptions(
  entries: readonly AssumptionEntry[],
): AssumptionIssue[] {
  const issues: AssumptionIssue[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.key)) {
      issues.push({
        key: entry.key,
        code: "duplicate-key",
        message: `Assumption ${entry.key} appears more than once.`,
      });
    }
    seen.add(entry.key);

    // HOA is the one entry allowed to carry no value: null there means
    // "explicitly not included", which the UI must be able to say.
    if (
      entry.key !== "hoa" &&
      entry.valueCents === null &&
      entry.valueBps === null
    ) {
      issues.push({
        key: entry.key,
        code: "missing-value",
        message: `Assumption ${entry.key} has neither cents nor basis points.`,
      });
    }
    if (entry.valueCents !== null && entry.valueBps !== null) {
      issues.push({
        key: entry.key,
        code: "both-values",
        message: `Assumption ${entry.key} must be cents or basis points, not both.`,
      });
    }
    for (const [label, value, maximum] of [
      ["valueCents", entry.valueCents, 100_000_000],
      ["valueBps", entry.valueBps, 10_000],
    ] as const) {
      if (value === null) continue;
      if (!Number.isInteger(value)) {
        issues.push({
          key: entry.key,
          code: "non-integer",
          message: `Assumption ${entry.key} ${label} must be an integer.`,
        });
      } else if (value < 0 || value > maximum) {
        issues.push({
          key: entry.key,
          code: "out-of-range",
          message: `Assumption ${entry.key} ${label} is out of range.`,
        });
      }
    }
    if (!entry.sourceLabel.trim()) {
      issues.push({
        key: entry.key,
        code: "missing-source",
        message: `Assumption ${entry.key} has no source label.`,
      });
    }
    if (!isIsoDate(entry.sourceDate)) {
      issues.push({
        key: entry.key,
        code: "invalid-source-date",
        message: `Assumption ${entry.key} source date must be YYYY-MM-DD.`,
      });
    }
  }
  return issues;
}

export type UtilitiesSource =
  | "user-override"
  | "place-seed"
  | "state-seed"
  | "national-seed"
  | "built-in-default";

export interface UtilitiesCandidates {
  /** Explicit user value. Wins over every seed, including zero. */
  userOverrideCents?: number | null;
  placeSeedCents?: number | null;
  stateSeedCents?: number | null;
  nationalSeedCents?: number | null;
  builtInDefaultCents?: number | null;
}

export interface ResolvedUtilities {
  cents: number;
  source: UtilitiesSource;
  confidence: AssumptionConfidence;
}

const UTILITIES_CHAIN: readonly {
  field: keyof UtilitiesCandidates;
  source: UtilitiesSource;
  confidence: AssumptionConfidence;
}[] = [
  { field: "userOverrideCents", source: "user-override", confidence: "high" },
  { field: "placeSeedCents", source: "place-seed", confidence: "medium" },
  { field: "stateSeedCents", source: "state-seed", confidence: "low" },
  { field: "nationalSeedCents", source: "national-seed", confidence: "low" },
  {
    field: "builtInDefaultCents",
    source: "built-in-default",
    confidence: "low",
  },
];

function isUsableCents(value: number | null | undefined): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 500_000
  );
}

/**
 * Resolves monthly utilities through the fallback chain. Invalid seed
 * values (fractional, negative, non-finite, out of range) are skipped,
 * not trusted. Returns null only after every source has failed, which
 * is the only case where the caller should surface an error.
 */
export function resolveUtilities(
  candidates: UtilitiesCandidates,
): ResolvedUtilities | null {
  for (const step of UTILITIES_CHAIN) {
    const value = candidates[step.field];
    if (isUsableCents(value)) {
      return { cents: value, source: step.source, confidence: step.confidence };
    }
  }
  return null;
}

/**
 * Built-in utilities seed for the Hamburg sample slice. This is a sample
 * seed, not a measured national figure; it is labeled as such wherever
 * it is surfaced and is replaced by ingested seeds per place.
 */
export const SAMPLE_UTILITIES_SEED_CENTS = 28_500;
export const SAMPLE_SEED_SOURCE_LABEL =
  "Culdei sample seed, not a measured utility bill";
export const SAMPLE_SEED_SOURCE_DATE = "2026-12-31";

/**
 * The mortgage rate stays an editable estimate until storage permission
 * for a published rate series (FRED / Freddie Mac) is confirmed. Until
 * then no rate is fetched, stored, or presented as a live quote.
 */
export const RATE_SOURCE_LABEL =
  "Editable estimate. Not a lender quote or a stored published rate";
