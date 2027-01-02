import type { DataFreshness } from "./freshness";
import type { PriceTierId, PriceTiers } from "./price-tiers";

export type { PriceTierId, PriceTiers };

export type { DataFreshness };

export type VerdictBand =
  | "fits-comfortably"
  | "fits-but-tight"
  | "stretch"
  | "over-budget"
  | "not-yet-cash"
  | "close-on-cash";

export type DataMode = "real" | "sample";

export type PlaceGeography = "place" | "county" | "state";

export interface PlaceSummary {
  id: string;
  name: string;
  state: string;
  zip: string;
  /**
   * Geography behind the estimate (#123). County and state records
   * are labeled estimates under their own name, never a city name.
   * Absent means a place (sample seeds and pre-v3 snapshots).
   */
  geography?: PlaceGeography;
  modeledPriceCents: number;
  /**
   * Modeled lower/higher quartile prices (#187); null or absent
   * when the both-or-none MOE gate suppresses tiers, in sample
   * mode, and on pre-tier snapshots. Selector hides, never guesses.
   */
  priceTiers?: PriceTiers | null;
  /** ACS margin of error propagated through the trend factor; null in sample mode. */
  priceRangeLowCents: number | null;
  priceRangeHighCents: number | null;
  dataMode: DataMode;
  sourceLabel: string;
  sourceDate: string;
  qualityLabel: string;
  /** Snapshot-manifest freshness; absent on older stored summaries. */
  freshness?: DataFreshness;
}

export interface CalculateRequest {
  placeId: string;
  monthlyBudgetCents: number;
  cashCents: number;
  rateBps: number;
  /**
   * Optional user override. When omitted or null the backend resolves
   * utilities through its seed fallback chain; when present (including
   * zero) the user's value always wins.
   */
  utilitiesCents?: number | null;
  hoaCents: number | null;
  /**
   * Optional user-entered home price (#187). Null or omitted uses
   * the modeled median price; a value switches provenance to
   * "Your price" for the origin place only. Nearby places always
   * stay on modeled prices.
   */
  priceCents?: number | null;
  /**
   * User-selected price level scenario (#187). Omitted, null, or
   * "typical" is the modeled median. Lower/higher use the gated
   * modeled quartiles and are mutually exclusive with priceCents.
   */
  priceTier?: PriceTierId | null;
}

export interface NearbyPlace {
  place: PlaceSummary;
  monthlyOwningCents: number;
  monthlyDeltaCents: number;
  distanceMiles: number;
  verdictBand: VerdictBand;
  crossState: boolean;
  /** Neutral factual note for cross-state rows; null same-state. */
  crossStateNote: string | null;
  /** Exact monthly cost-driver deltas vs the origin; sums to monthlyDeltaCents. */
  drivers: {
    priceCents: number;
    taxCents: number;
    insuranceCents: number;
    pmiCents: number;
    maintenanceCents: number;
  };
}

/** Provenance for one assumption: pure cents or basis points only. */
export interface AssumptionProvenance {
  key: string;
  valueCents: number | null;
  valueBps: number | null;
  sourceLabel: string;
  sourceDate: string;
  confidence: "high" | "medium" | "low";
  editable: boolean;
}

export interface CalculateResponse {
  place: PlaceSummary;
  dataMode: DataMode;
  /** Required source attribution rendered next to the figures; empty in sample mode. */
  attribution: string[];
  /** Manifest-derived freshness for the serving snapshot. */
  freshness: DataFreshness;
  verdictBand: VerdictBand;
  verdictLabel: string;
  monthlyBudgetCents: number;
  lenderMonthlyCents: number;
  owningMonthlyCents: number;
  utilitiesCents: number;
  owningWithUtilitiesCents: number;
  monthlyDeltaCents: number;
  cashCents: number;
  minimumCashCents: number;
  cashGapCents: number;
  /** Effective price used for the origin: modeled tier or your price. */
  priceCents: number;
  priceSource: "modeled" | "yours";
  /** Tier behind priceCents; "typical" whenever priceSource is yours. */
  priceTier: PriceTierId;
  downPaymentCents: number;
  loanCents: number;
  closingCents: number;
  bufferCents: number;
  reserveCents: number;
  breakdown: {
    principalAndInterestCents: number;
    taxCents: number;
    insuranceCents: number;
    pmiCents: number;
    hoaCents: number | null;
    maintenanceCents: number;
  };
  assumptions: {
    rateBps: number;
    termMonths: number;
    maintenanceBps: number;
    closingBps: number;
    pmiBps: number;
    sourceLabel: string;
    sourceDate: string;
    /** Which step of the utilities fallback chain supplied the value. */
    utilitiesSource: string;
    registry: AssumptionProvenance[];
  };
  /**
   * Same-radius places at least nearbyMinSavingCents less a month,
   * lowest monthly cost first, capped at five (#128). The first
   * three are the first view; rows four and five are show-more
   * reserves that append without moving the originals.
   */
  nearby: NearbyPlace[];
  /** Adaptive radius step that produced the nearby list, in miles. */
  nearbyRadiusMiles: number;
  /**
   * One append-only farther tier: places beyond nearbyRadiusMiles
   * and within fartherRadiusMiles, at least nearbyMinSavingCents
   * less a month, lowest first, capped at three. Never merged into
   * or re-sorted with nearby. Empty when no farther place qualifies
   * or the nearby radius is already the maximum step.
   */
  farther: NearbyPlace[];
  /** Outer radius of the farther tier; null when farther is empty. */
  fartherRadiusMiles: number | null;
  /** Minimum monthly saving for any listed row, integer cents. */
  nearbyMinSavingCents: number;
}

/**
 * Shared place-resolution states (#123), one vocabulary on the
 * homepage and Places: single (one covered place), ambiguous
 * (user must choose, alphabetical, no preselect), partial (county
 * or state estimate under its own name), uncovered (honest not
 * covered), failed (the check itself failed, retry).
 */
export type PlaceResolutionState =
  "single" | "ambiguous" | "partial" | "uncovered" | "failed";

export interface PlaceSearchResponse {
  places: PlaceSummary[];
  /** Matches found; exact ZIP returns every match, prefixes cap. */
  total: number;
  resolution: PlaceResolutionState;
  /** ZCTA attribution when a ZIP resolution is shown; else null. */
  attribution: string | null;
  /** Manifest-derived freshness for the serving snapshot. */
  freshness: DataFreshness;
}

export interface ApiError {
  code: string;
  message: string;
}

export const DEFAULT_REQUEST: CalculateRequest = {
  placeId: "hamburg-nj",
  monthlyBudgetCents: 350_000,
  cashCents: 5_000_000,
  rateBps: 721,
  utilitiesCents: null,
  hoaCents: null,
  priceCents: null,
};

/** Input bounds shared by the API contract and the homepage fields (#133). */
export const BUDGET_MIN_CENTS = 10_000;
export const BUDGET_MAX_CENTS = 5_000_000;
export const CASH_MIN_CENTS = 0;
export const CASH_MAX_CENTS = 100_000_000;

const CALCULATE_REQUEST_KEYS = new Set([
  "placeId",
  "monthlyBudgetCents",
  "cashCents",
  "rateBps",
  "utilitiesCents",
  "hoaCents",
  "priceCents",
  "priceTier",
]);

/**
 * Strict request schema (#127): exactly the contract fields, pure
 * integer cents/bps in range, and a slug place id. Unknown fields
 * are rejected, not ignored, so a client cannot smuggle extra
 * personal data past the privacy contract unnoticed. Adding a
 * field is a contract change on both sides at once.
 */
export function isCalculateRequest(value: unknown): value is CalculateRequest {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const request = value as Record<string, unknown>;
  return (
    Object.keys(request).every((key) => CALCULATE_REQUEST_KEYS.has(key)) &&
    typeof request.placeId === "string" &&
    request.placeId.length <= 64 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(request.placeId) &&
    isIntegerInRange(
      request.monthlyBudgetCents,
      BUDGET_MIN_CENTS,
      BUDGET_MAX_CENTS,
    ) &&
    isIntegerInRange(request.cashCents, CASH_MIN_CENTS, CASH_MAX_CENTS) &&
    isIntegerInRange(request.rateBps, 0, 2_000) &&
    (request.utilitiesCents === undefined ||
      request.utilitiesCents === null ||
      isIntegerInRange(request.utilitiesCents, 0, 500_000)) &&
    (request.hoaCents === null ||
      isIntegerInRange(request.hoaCents, 0, 500_000)) &&
    (request.priceCents === undefined ||
      request.priceCents === null ||
      isIntegerInRange(request.priceCents, 1_000_000, 500_000_000)) &&
    (request.priceTier === undefined ||
      request.priceTier === null ||
      request.priceTier === "lower" ||
      request.priceTier === "typical" ||
      request.priceTier === "higher") &&
    // Tier and your price are mutually exclusive scenarios; a
    // request carrying both is ambiguous and rejected whole.
    !(
      request.priceCents !== undefined &&
      request.priceCents !== null &&
      request.priceTier !== undefined &&
      request.priceTier !== null &&
      request.priceTier !== "typical"
    )
  );
}

function isIntegerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}
