/**
 * Held-out validation harness core (ticket #131).
 *
 * Pre-registered Jan 1, 2027 in
 * docs/evidence/validation-and-price-tiers.md: the hybrid modelled
 * price is frozen, the 45 evidence places are a tuning set reported
 * secondarily, and the primary sample is places outside them.
 *
 * Estimand: ACS B25077 is the median owner-estimated value of the
 * owner-occupied stock; a sale median is the median of homes that
 * transacted. A stable offset between them is a label/range finding,
 * not automatically a model failure, and no correction factor fitted
 * on a validation sample may be claimed on that same sample.
 *
 * Aggregates only. Loan-level, deed-level, address, and demographic
 * fields never enter this module or the repo.
 */

export interface ValidationObservation {
  /** Place GEOID or county FIPS, depending on track. */
  geographyId: string;
  /** Frozen modelled price, integer cents. */
  modelledCents: number;
  /** Held-out sale/purchase median, integer cents. */
  heldOutMedianCents: number;
  /** Transactions behind the held-out median. */
  transactionCount: number;
  /** True for the 45 tuning places; excluded from the primary sample. */
  tuningSet: boolean;
  /** Relative MOE of the modelled estimate, basis points. */
  relativeMoeBps: number | null;
}

/** Suppress thin medians: deed track n>=30, HMDA county track n>=50. */
export const MIN_TRANSACTIONS = { deed: 30, hmdaCounty: 50 } as const;

export function isUsableObservation(
  obs: ValidationObservation,
  track: keyof typeof MIN_TRANSACTIONS,
): boolean {
  return (
    obs.modelledCents > 0 &&
    obs.heldOutMedianCents > 0 &&
    obs.transactionCount >= MIN_TRANSACTIONS[track]
  );
}

export interface ValidationSummary {
  count: number;
  /** Median of modelled/heldOut - 1, basis points. */
  signedMedianBps: number | null;
  /** Median absolute percentage difference, basis points. */
  medianAbsoluteBps: number | null;
  p90AbsoluteBps: number | null;
  within10PctShareBps: number | null;
  within20PctShareBps: number | null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : Math.round(((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2);
}

function percentile90(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(0.9 * sorted.length) - 1);
  return sorted[index] as number;
}

export function summarizeValidation(
  observations: ValidationObservation[],
  track: keyof typeof MIN_TRANSACTIONS,
  options: { includeTuningSet?: boolean } = {},
): ValidationSummary {
  const usable = observations.filter(
    (obs) =>
      isUsableObservation(obs, track) &&
      (options.includeTuningSet === true || !obs.tuningSet),
  );
  const signedBps = usable.map((obs) =>
    Math.round(
      ((obs.modelledCents - obs.heldOutMedianCents) / obs.heldOutMedianCents) *
        10_000,
    ),
  );
  const absoluteBps = signedBps.map((value) => Math.abs(value));
  const share = (limitBps: number): number | null =>
    usable.length === 0
      ? null
      : Math.round(
          (absoluteBps.filter((value) => value <= limitBps).length /
            usable.length) *
            10_000,
        );
  return {
    count: usable.length,
    signedMedianBps: median(signedBps),
    medianAbsoluteBps: median(absoluteBps),
    p90AbsoluteBps: percentile90(absoluteBps),
    within10PctShareBps: share(1_000),
    within20PctShareBps: share(2_000),
  };
}

/** Strata fixed before results are seen; never re-cut after. */
export function moeBand(
  relativeMoeBps: number | null,
): "indexable" | "tool-only" | "unknown" {
  if (relativeMoeBps === null) return "unknown";
  if (relativeMoeBps <= 1_500) return "indexable";
  if (relativeMoeBps <= 3_000) return "tool-only";
  return "unknown";
}

/** Median of transaction prices in cents; null when empty. */
export function medianCents(values: number[]): number | null {
  const usable = values.filter((value) => value > 0);
  return usable.length === 0 ? null : median(usable);
}

/**
 * Allegheny County MUNIDESC to Census place name. Pittsburgh wards
 * aggregate to Pittsburgh; borough suffixes drop. Ambiguous township
 * names that collide with a same-name borough elsewhere in PA
 * (Indiana) return null rather than a silent wrong match.
 */
export function alleghenyPlaceName(munidesc: string): string | null {
  const name = munidesc.trim();
  if (name.includes("PITTSBURGH")) return "Pittsburgh";
  if (name === "Indiana") return null;
  return name
    .replace(/ Boro$/, "")
    .replace(/^Mt\./, "Mount")
    .replace(/St\./g, "Saint");
}
