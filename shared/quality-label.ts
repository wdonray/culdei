/**
 * Ratified wider-range band (docs/evidence/modelled-price.md):
 * relative MOE above 15% is tool-only with a wider-range label.
 * The label describes survey uncertainty around the median
 * estimate only. It is not a sale-price range claim.
 */
export const WIDER_RANGE_THRESHOLD_BPS = 1_500;

export function qualityLabel(relativeMoeBps: number | null): string {
  return relativeMoeBps !== null && relativeMoeBps > WIDER_RANGE_THRESHOLD_BPS
    ? "Wider estimate range than other places."
    : "Modeled estimate.";
}

/** Derive the label from a stored ±MOE range when MOE is absent. */
export function qualityLabelForRange(
  modeledPriceCents: number,
  priceRangeLowCents: number | null,
  priceRangeHighCents: number | null,
): string {
  if (
    modeledPriceCents <= 0 ||
    priceRangeLowCents === null ||
    priceRangeHighCents === null
  ) {
    return "Modeled estimate.";
  }
  const relativeMoeBps = Math.round(
    ((priceRangeHighCents - priceRangeLowCents) / 2 / modeledPriceCents) *
      10_000,
  );
  return qualityLabel(relativeMoeBps);
}
