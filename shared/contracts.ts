export type VerdictBand =
  | "fits-comfortably"
  | "fits-but-tight"
  | "stretch"
  | "over-budget"
  | "not-yet-cash"
  | "close-on-cash";

export interface PlaceSummary {
  id: string;
  name: string;
  state: string;
  zip: string;
  modeledPriceCents: number;
  sourceLabel: string;
  sourceDate: string;
  qualityLabel: string;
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
    sourceLabel: string;
    sourceDate: string;
    /** Which step of the utilities fallback chain supplied the value. */
    utilitiesSource: string;
    registry: AssumptionProvenance[];
  };
  nearby: NearbyPlace[];
  /** Adaptive radius step that produced the nearby list, in miles. */
  nearbyRadiusMiles: number;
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
  utilitiesCents: 28_500,
  hoaCents: null,
};

export function isCalculateRequest(value: unknown): value is CalculateRequest {
  if (typeof value !== "object" || value === null) return false;
  const request = value as Record<string, unknown>;
  return (
    typeof request.placeId === "string" &&
    request.placeId.length > 0 &&
    isIntegerInRange(request.monthlyBudgetCents, 10_000, 5_000_000) &&
    isIntegerInRange(request.cashCents, 0, 100_000_000) &&
    isIntegerInRange(request.rateBps, 0, 2_000) &&
    (request.utilitiesCents === undefined ||
      request.utilitiesCents === null ||
      isIntegerInRange(request.utilitiesCents, 0, 500_000)) &&
    (request.hoaCents === null ||
      isIntegerInRange(request.hoaCents, 0, 500_000))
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
