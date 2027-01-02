/**
 * Price tiers from published ACS quartiles (tickets #187, #131).
 *
 * Census publishes lower quartile (B25076), median (B25077) and upper
 * quartile (B25078) owner-home values, each with a 90% MOE. Tiers use
 * those published quartiles only. Interpolated percentiles (p10/p90,
 * sliders) are rejected: B25075 bins are coarse/open-ended in the tail
 * and no published MOE exists for a derived quantile.
 *
 * This module is the gate, not the display. Rendering a tier selector
 * that changes the verdict needs Donray's written reclassification of
 * tiers as a user-selected home scenario (like editable price),
 * because settled legal rules say context never affects the verdict.
 * Until then nothing here is wired into the result.
 */

export type PriceTierId = "lower" | "typical" | "higher";

export const PRICE_TIER_LABELS: Record<PriceTierId, string> = {
  lower: "Lower-priced homes",
  typical: "Typical (median-priced) homes",
  higher: "Higher-priced homes",
};

/** ACS sentinel estimates that must never render as prices. */
export const ACS_VALUE_SENTINELS = new Set([
  9_999, // less than $10,000
  2_000_001, // $2,000,000 or more (top-coded)
  -666_666_666, // estimate not computed
]);

export const ACS_MOE_SENTINELS = new Set([
  -222_222_222, // MOE not applicable / controlled
  -333_333_333, // MOE not computed
]);

export interface QuartileObservation {
  /** ACS estimate in dollars, as published. */
  estimateDollars: number | null;
  /** ACS 90% MOE in dollars, as published. */
  moeDollars: number | null;
}

export type TierAvailability =
  | { available: true; band: "indexable" | "tool-only" }
  | { available: false; reason: TierSuppressionReason };

export type TierSuppressionReason =
  | "missing-or-sentinel-estimate"
  | "missing-or-sentinel-moe"
  | "moe-too-wide"
  | "ordering-violated";

/** Ratified relative-MOE bands, basis points (modelled-price.md). */
export const TIER_INDEXABLE_MAX_BPS = 1_500;
export const TIER_TOOL_ONLY_MAX_BPS = 3_000;

function relativeMoeBps(obs: QuartileObservation): number | null {
  if (
    obs.estimateDollars === null ||
    obs.moeDollars === null ||
    ACS_VALUE_SENTINELS.has(obs.estimateDollars) ||
    ACS_MOE_SENTINELS.has(obs.moeDollars) ||
    obs.estimateDollars <= 0 ||
    obs.moeDollars < 0
  ) {
    return null;
  }
  return Math.round((obs.moeDollars / obs.estimateDollars) * 10_000);
}

/**
 * Both-or-none gate: the selector may render only when both quartiles
 * are present, uncapped, inside the tool-only MOE band, and ordered
 * around the median. Never substitute a county/state tier under a
 * place name, and never show one tier without the other.
 */
export function tierAvailability(
  lower: QuartileObservation,
  median: QuartileObservation,
  higher: QuartileObservation,
): TierAvailability {
  for (const obs of [lower, median, higher]) {
    if (
      obs.estimateDollars === null ||
      ACS_VALUE_SENTINELS.has(obs.estimateDollars) ||
      obs.estimateDollars <= 0
    ) {
      return { available: false, reason: "missing-or-sentinel-estimate" };
    }
    if (
      obs.moeDollars === null ||
      ACS_MOE_SENTINELS.has(obs.moeDollars) ||
      obs.moeDollars < 0
    ) {
      return { available: false, reason: "missing-or-sentinel-moe" };
    }
  }
  if (!(
    (lower.estimateDollars as number) < (median.estimateDollars as number) &&
    (median.estimateDollars as number) < (higher.estimateDollars as number)
  )) {
    return { available: false, reason: "ordering-violated" };
  }
  const bps = [lower, higher].map((obs) => relativeMoeBps(obs) as number);
  if (bps.some((value) => value > TIER_TOOL_ONLY_MAX_BPS)) {
    return { available: false, reason: "moe-too-wide" };
  }
  return {
    available: true,
    band: bps.every((value) => value <= TIER_INDEXABLE_MAX_BPS)
      ? "indexable"
      : "tool-only",
  };
}
