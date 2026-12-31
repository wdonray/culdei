/**
 * Eligibility, modelled price, MOE and geography gates (ticket #123,
 * BE-002).
 *
 * A place earns a displayed price only when its data is good enough:
 * the ACS estimate must carry a usable margin of error, the FHFA index
 * movement applied to it must be sane, and a backtest against held-out
 * validation data must not show the model is badly wrong. Places that
 * fail are downgraded to tool-only or ineligible instead of being
 * shown with false precision.
 *
 * Validation (backtest) values are never display data. The display
 * projection below is the only shape allowed to leave this module for
 * rendering, and it structurally cannot carry validation figures.
 */

export type GeographyLevel = "zcta" | "place" | "county" | "state";

/** Finest geography first: fallback widens only when finer data fails. */
export const GEOGRAPHY_FALLBACK_ORDER: readonly GeographyLevel[] = [
  "zcta",
  "place",
  "county",
  "state",
];

export type EligibilityStatus = "indexable" | "tool-only" | "ineligible";

export interface PlaceObservation {
  placeId: string;
  geography: GeographyLevel;
  /** ACS median home value, integer cents. */
  acsMedianCents: number;
  /** ACS margin of error for the median, integer cents, if published. */
  marginOfErrorCents: number | null;
  /** FHFA index value at the ACS period (index points, not money). */
  fhfaIndexAtAcs: number;
  /** FHFA index value at the current period. */
  fhfaIndexCurrent: number;
  /**
   * Held-out validation figure for backtesting only. Never displayed,
   * never returned in a display projection.
   */
  validationMedianCents?: number | null;
}

export type EligibilityReason =
  | "non-positive-estimate"
  | "missing-margin-of-error"
  | "margin-of-error-too-wide"
  | "margin-of-error-wide"
  | "invalid-index"
  | "index-movement-out-of-range"
  | "backtest-error-wide"
  | "backtest-error-too-wide"
  | "coarse-geography";

/**
 * Policy thresholds, in basis points of the estimate. Indexable pages
 * need a tight estimate; tool-only places may show a wider range with
 * an uncertainty label; anything wider is not shown at all.
 */
export const MOE_INDEXABLE_MAX_BPS = 1_500;
export const MOE_TOOL_ONLY_MAX_BPS = 3_000;
export const BACKTEST_INDEXABLE_MAX_BPS = 2_000;
export const BACKTEST_TOOL_ONLY_MAX_BPS = 3_500;
/** FHFA movement applied to an ACS value must stay within 0.5x-2.5x. */
export const INDEX_RATIO_MIN_BPS = 5_000;
export const INDEX_RATIO_MAX_BPS = 25_000;

export interface EligibilityResult {
  placeId: string;
  status: EligibilityStatus;
  geography: GeographyLevel;
  reasons: EligibilityReason[];
  /** Modelled price in integer cents; null when ineligible. */
  modeledPriceCents: number | null;
  rangeLowCents: number | null;
  rangeHighCents: number | null;
  /** Relative margin of error in basis points; null when unknown. */
  relativeMoeBps: number | null;
}

function downgrade(
  status: EligibilityStatus,
  ceiling: EligibilityStatus,
): EligibilityStatus {
  const rank: Record<EligibilityStatus, number> = {
    ineligible: 0,
    "tool-only": 1,
    indexable: 2,
  };
  return rank[status] <= rank[ceiling] ? status : ceiling;
}

/**
 * Modelled price = ACS median moved by FHFA index growth since the ACS
 * period. Pure integer cents out; index inputs are unitless points.
 */
export function modeledPriceCents(
  acsMedianCents: number,
  fhfaIndexAtAcs: number,
  fhfaIndexCurrent: number,
): number | null {
  if (
    !Number.isInteger(acsMedianCents) ||
    acsMedianCents <= 0 ||
    !Number.isFinite(fhfaIndexAtAcs) ||
    !Number.isFinite(fhfaIndexCurrent) ||
    fhfaIndexAtAcs <= 0 ||
    fhfaIndexCurrent <= 0
  ) {
    return null;
  }
  return Math.round((acsMedianCents * fhfaIndexCurrent) / fhfaIndexAtAcs);
}

export function evaluateEligibility(
  observation: PlaceObservation,
): EligibilityResult {
  const reasons: EligibilityReason[] = [];
  let status: EligibilityStatus = "indexable";

  const estimateValid =
    Number.isInteger(observation.acsMedianCents) &&
    observation.acsMedianCents > 0;
  if (!estimateValid) {
    reasons.push("non-positive-estimate");
    status = "ineligible";
  }

  let relativeMoeBps: number | null = null;
  if (
    observation.marginOfErrorCents === null ||
    !Number.isInteger(observation.marginOfErrorCents) ||
    observation.marginOfErrorCents < 0
  ) {
    reasons.push("missing-margin-of-error");
    status = downgrade(status, "tool-only");
  } else if (estimateValid) {
    relativeMoeBps = Math.round(
      (observation.marginOfErrorCents * 10_000) / observation.acsMedianCents,
    );
    if (relativeMoeBps > MOE_TOOL_ONLY_MAX_BPS) {
      reasons.push("margin-of-error-too-wide");
      status = "ineligible";
    } else if (relativeMoeBps > MOE_INDEXABLE_MAX_BPS) {
      reasons.push("margin-of-error-wide");
      status = downgrade(status, "tool-only");
    }
  }

  const indexValid =
    Number.isFinite(observation.fhfaIndexAtAcs) &&
    Number.isFinite(observation.fhfaIndexCurrent) &&
    observation.fhfaIndexAtAcs > 0 &&
    observation.fhfaIndexCurrent > 0;
  let ratioBps: number | null = null;
  if (!indexValid) {
    reasons.push("invalid-index");
    status = "ineligible";
  } else {
    ratioBps = Math.round(
      (observation.fhfaIndexCurrent * 10_000) / observation.fhfaIndexAtAcs,
    );
    if (ratioBps < INDEX_RATIO_MIN_BPS || ratioBps > INDEX_RATIO_MAX_BPS) {
      reasons.push("index-movement-out-of-range");
      status = "ineligible";
    }
  }

  const modeled = estimateValid
    ? modeledPriceCents(
        observation.acsMedianCents,
        observation.fhfaIndexAtAcs,
        observation.fhfaIndexCurrent,
      )
    : null;

  const validation = observation.validationMedianCents;
  if (
    modeled !== null &&
    typeof validation === "number" &&
    Number.isInteger(validation) &&
    validation > 0
  ) {
    const errorBps = Math.round(
      (Math.abs(modeled - validation) * 10_000) / validation,
    );
    if (errorBps > BACKTEST_TOOL_ONLY_MAX_BPS) {
      reasons.push("backtest-error-too-wide");
      status = "ineligible";
    } else if (errorBps > BACKTEST_INDEXABLE_MAX_BPS) {
      reasons.push("backtest-error-wide");
      status = downgrade(status, "tool-only");
    }
  }

  // State-level fallback is too coarse for an indexable place page.
  if (observation.geography === "state") {
    reasons.push("coarse-geography");
    status = downgrade(status, "tool-only");
  }

  if (status === "ineligible" || modeled === null) {
    return {
      placeId: observation.placeId,
      status: "ineligible",
      geography: observation.geography,
      reasons,
      modeledPriceCents: null,
      rangeLowCents: null,
      rangeHighCents: null,
      relativeMoeBps,
    };
  }

  // Propagate the ACS margin of error through the same index movement
  // so the displayed range widens with the underlying uncertainty.
  const moeMovedCents =
    observation.marginOfErrorCents !== null && ratioBps !== null
      ? Math.round((observation.marginOfErrorCents * ratioBps) / 10_000)
      : null;

  return {
    placeId: observation.placeId,
    status,
    geography: observation.geography,
    reasons,
    modeledPriceCents: modeled,
    rangeLowCents:
      moeMovedCents === null ? null : Math.max(0, modeled - moeMovedCents),
    rangeHighCents: moeMovedCents === null ? null : modeled + moeMovedCents,
    relativeMoeBps,
  };
}

export interface DisplayPrice {
  placeId: string;
  status: Exclude<EligibilityStatus, "ineligible">;
  modeledPriceCents: number;
  rangeLowCents: number | null;
  rangeHighCents: number | null;
  geography: GeographyLevel;
  /** Plain uncertainty wording for the UI; never a score or grade. */
  uncertaintyLabel: string;
}

/**
 * The only projection allowed to reach rendering. It is built field by
 * field from the eligibility result, so validation data, raw ACS
 * inputs, and index values cannot leak into a page or API response.
 * Returns null for ineligible places: no price is shown at all.
 */
export function toDisplayPrice(result: EligibilityResult): DisplayPrice | null {
  if (result.status === "ineligible" || result.modeledPriceCents === null) {
    return null;
  }
  return {
    placeId: result.placeId,
    status: result.status,
    modeledPriceCents: result.modeledPriceCents,
    rangeLowCents: result.rangeLowCents,
    rangeHighCents: result.rangeHighCents,
    geography: result.geography,
    uncertaintyLabel:
      result.relativeMoeBps === null
        ? "Modeled estimate. Range not yet published."
        : result.relativeMoeBps > MOE_INDEXABLE_MAX_BPS
          ? "Modeled estimate with a wider range than other places."
          : "Modeled estimate.",
  };
}

/**
 * Picks the finest geography whose observation is eligible, walking
 * ZCTA -> place -> county -> state. Returns the best available result
 * even when every level is ineligible, so callers can explain the
 * downgrade instead of guessing.
 */
export function chooseGeography(
  observations: readonly PlaceObservation[],
): EligibilityResult | null {
  if (observations.length === 0) return null;
  const evaluated = observations.map(evaluateEligibility);
  const byFineness = [...evaluated].sort(
    (a, b) =>
      GEOGRAPHY_FALLBACK_ORDER.indexOf(a.geography) -
      GEOGRAPHY_FALLBACK_ORDER.indexOf(b.geography),
  );
  return (
    byFineness.find((result) => result.status !== "ineligible") ??
    byFineness[0] ??
    null
  );
}
