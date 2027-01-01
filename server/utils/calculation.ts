import type {
  CalculateRequest,
  CalculateResponse,
  NearbyPlace,
  VerdictBand,
} from "#shared/contracts";
import {
  RATE_SOURCE_LABEL,
  resolveUtilities,
  SAMPLE_SEED_SOURCE_DATE,
  SAMPLE_SEED_SOURCE_LABEL,
  SAMPLE_UTILITIES_SEED_CENTS,
  type AssumptionEntry,
} from "./assumptions";
import { selectNearby, type NearbyCandidate } from "./nearby";
import { pmiBpsForLtvBps } from "./assumptions-evidence";
import { attributionContract } from "#shared/trust-contracts";
import { PLACES, toSummary, type PlaceRecord } from "./places";

const TERM_MONTHS = 360;
const BUFFER_CENTS = 500_000;
const MAINTENANCE_BPS = 150;
const PMI_BPS = 50;
const MINIMUM_DOWN_BPS = 300;
const MAXIMUM_DOWN_BPS = 2_000;

interface PlaceCalculation {
  lenderMonthlyCents: number;
  owningMonthlyCents: number;
  minimumCashCents: number;
  cashGapCents: number;
  downPaymentCents: number;
  loanCents: number;
  closingCents: number;
  reserveCents: number;
  breakdown: CalculateResponse["breakdown"];
}

export function calculatePlace(
  place: PlaceRecord,
  request: CalculateRequest,
  nearbyPool?: readonly PlaceRecord[],
): CalculateResponse {
  const result = calculateAmounts(place, request);
  const verdictBand = verdictFor(
    result.owningMonthlyCents,
    request.monthlyBudgetCents,
    request.cashCents,
    result.minimumCashCents,
  );
  // Utilities: the user override wins; otherwise the seed fallback
  // chain supplies a labeled estimate. The built-in sample seed means
  // resolution only fails if every source is removed, which is an
  // error worth surfacing rather than silently assuming zero.
  const utilities = resolveUtilities({
    userOverrideCents: request.utilitiesCents ?? null,
    placeSeedCents: place.monthlyUtilitiesCents ?? null,
    builtInDefaultCents: SAMPLE_UTILITIES_SEED_CENTS,
  });
  if (utilities === null) {
    throw new Error("No utilities estimate is available for this place.");
  }

  interface Candidate extends NearbyCandidate {
    nearbyPlace: NearbyPlace;
  }
  const pool = nearbyPool ?? PLACES;
  const candidates: Candidate[] = pool
    .filter((candidate) => candidate.id !== place.id)
    .map((candidate) => {
      const amounts = calculateAmounts(candidate, request);
      const monthlyDeltaCents =
        amounts.owningMonthlyCents - result.owningMonthlyCents;
      return {
        placeId: candidate.id,
        state: candidate.state,
        distanceMiles: candidate.distanceMiles,
        monthlyDeltaCents,
        relativeMoeBps: candidate.relativeMoeBps ?? null,
        nearbyPlace: {
          place: toSummary(candidate),
          monthlyOwningCents: amounts.owningMonthlyCents,
          monthlyDeltaCents,
          distanceMiles: candidate.distanceMiles,
          verdictBand: verdictFor(
            amounts.owningMonthlyCents,
            request.monthlyBudgetCents,
            request.cashCents,
            amounts.minimumCashCents,
          ),
          crossState: candidate.state !== place.state,
          crossStateNote: null,
          drivers: {
            priceCents:
              amounts.breakdown.principalAndInterestCents -
              result.breakdown.principalAndInterestCents,
            taxCents: amounts.breakdown.taxCents - result.breakdown.taxCents,
            insuranceCents:
              amounts.breakdown.insuranceCents -
              result.breakdown.insuranceCents,
            pmiCents: amounts.breakdown.pmiCents - result.breakdown.pmiCents,
            maintenanceCents:
              amounts.breakdown.maintenanceCents -
              result.breakdown.maintenanceCents,
          },
        },
      };
    });
  const selection = selectNearby(candidates, { originState: place.state });
  const nearby = selection.results.map(
    ({ candidate, crossState, crossStateNote }) => ({
      ...candidate.nearbyPlace,
      crossState,
      crossStateNote,
    }),
  );

  return {
    place: toSummary(place),
    dataMode: place.dataMode,
    attribution:
      place.dataMode === "real"
        ? ["census-acs", "fhfa-hpi-county"]
            .map((id) => attributionContract(id)?.attributionText)
            .filter((text): text is string => Boolean(text))
        : [],
    verdictBand,
    verdictLabel: labelFor(verdictBand),
    monthlyBudgetCents: request.monthlyBudgetCents,
    lenderMonthlyCents: result.lenderMonthlyCents,
    owningMonthlyCents: result.owningMonthlyCents,
    utilitiesCents: utilities.cents,
    owningWithUtilitiesCents: result.owningMonthlyCents + utilities.cents,
    monthlyDeltaCents: result.owningMonthlyCents - request.monthlyBudgetCents,
    cashCents: request.cashCents,
    minimumCashCents: result.minimumCashCents,
    cashGapCents: result.cashGapCents,
    downPaymentCents: result.downPaymentCents,
    loanCents: result.loanCents,
    closingCents: result.closingCents,
    bufferCents: BUFFER_CENTS,
    reserveCents: result.reserveCents,
    breakdown: result.breakdown,
    assumptions: {
      rateBps: request.rateBps,
      termMonths: TERM_MONTHS,
      maintenanceBps: MAINTENANCE_BPS,
      closingBps: place.closingBps,
      pmiBps: pmiBpsFor(place, result.loanCents),
      sourceLabel: place.sourceLabel,
      sourceDate: place.sourceDate,
      utilitiesSource: utilities.source,
      registry: assumptionRegistry(
        place,
        request,
        utilities.cents,
        result.loanCents,
      ),
    },
    nearby,
    nearbyRadiusMiles: selection.radiusMiles,
  };
}

export function verdictFor(
  owningMonthlyCents: number,
  monthlyBudgetCents: number,
  cashCents: number,
  minimumCashCents: number,
): VerdictBand {
  // Integer cross-multiplication only: float ratios and rounded
  // thresholds disagree at exact band boundaries (the frontend once
  // rounded budget * 1.1, calling a cent over +10% "stretch" while
  // the backend said over-budget). Pure cents in, exact bands out.
  const cashShortfall = minimumCashCents - cashCents;
  if (cashShortfall > 0) {
    return cashShortfall * 20 <= minimumCashCents
      ? "close-on-cash"
      : "not-yet-cash";
  }
  if (monthlyBudgetCents <= 0) return "over-budget";
  if (owningMonthlyCents * 10 <= monthlyBudgetCents * 9) {
    return "fits-comfortably";
  }
  if (owningMonthlyCents <= monthlyBudgetCents) return "fits-but-tight";
  if (owningMonthlyCents * 10 <= monthlyBudgetCents * 11) return "stretch";
  return "over-budget";
}

function calculateAmounts(
  place: PlaceRecord,
  request: CalculateRequest,
): PlaceCalculation {
  const closingCents = percentOf(place.modeledPriceCents, place.closingBps);
  const minimumDownCents = percentOf(place.modeledPriceCents, MINIMUM_DOWN_BPS);
  const minimumLoanCents = place.modeledPriceCents - minimumDownCents;
  const minimumLenderCents = lenderMonthly(
    place,
    minimumLoanCents,
    request.rateBps,
  );
  const reserveCents = minimumLenderCents * 3;
  const minimumCashCents =
    minimumDownCents + closingCents + BUFFER_CENTS + reserveCents;
  const cashForDownCents = Math.max(
    0,
    request.cashCents - closingCents - BUFFER_CENTS - reserveCents,
  );
  const maximumDownCents = percentOf(place.modeledPriceCents, MAXIMUM_DOWN_BPS);
  const downPaymentCents = Math.min(
    maximumDownCents,
    Math.max(minimumDownCents, cashForDownCents),
  );
  const loanCents = place.modeledPriceCents - downPaymentCents;
  const principalAndInterestCents = monthlyPayment(loanCents, request.rateBps);
  const taxCents = Math.round(place.annualTaxCents / 12);
  const insuranceCents = Math.round(place.annualInsuranceCents / 12);
  // PMI boundary is exact LTV, not the rounded 20% down cap: when
  // 20% of price rounds down, down == cap can still leave LTV a
  // fraction over 80%, and PMI is owed. 5 * loan > 4 * price is
  // loan / price > 80% in integers. Flat PMI_BPS stays until the
  // ratified 25/40/60/85 matrix wires at the display gate (#124).
  const pmiCents =
    loanCents * 5 > place.modeledPriceCents * 4
      ? Math.round((loanCents * pmiBpsFor(place, loanCents)) / 10_000 / 12)
      : 0;
  const lenderMonthlyCents =
    principalAndInterestCents + taxCents + insuranceCents + pmiCents;
  const maintenanceCents = Math.round(
    (place.modeledPriceCents * MAINTENANCE_BPS) / 10_000 / 12,
  );
  const owningMonthlyCents =
    lenderMonthlyCents + maintenanceCents + (request.hoaCents ?? 0);

  return {
    lenderMonthlyCents,
    owningMonthlyCents,
    minimumCashCents,
    cashGapCents: Math.max(0, minimumCashCents - request.cashCents),
    downPaymentCents,
    loanCents,
    closingCents,
    reserveCents,
    breakdown: {
      principalAndInterestCents,
      taxCents,
      insuranceCents,
      pmiCents,
      hoaCents: request.hoaCents,
      maintenanceCents,
    },
  };
}

function lenderMonthly(
  place: PlaceRecord,
  loanCents: number,
  rateBps: number,
): number {
  return (
    monthlyPayment(loanCents, rateBps) +
    Math.round(place.annualTaxCents / 12) +
    Math.round(place.annualInsuranceCents / 12) +
    Math.round((loanCents * pmiBpsFor(place, loanCents)) / 10_000 / 12)
  );
}

/**
 * Sample mode keeps the flat 50 bps seed so the labeled sample
 * golden never moves. Real mode uses the ratified 25/40/60/85 LTV
 * matrix (#124). LTV bps floors, so a loan a fraction over a cell
 * boundary stays in the lower cell only when truly at or under it
 * in basis points; the exact 80% boundary is handled by callers.
 */
export function pmiBpsFor(place: PlaceRecord, loanCents: number): number {
  if (place.dataMode !== "real") return PMI_BPS;
  if (place.modeledPriceCents <= 0) return 0;
  const ltvBps = Math.floor((loanCents * 10_000) / place.modeledPriceCents);
  return pmiBpsForLtvBps(ltvBps);
}

export function monthlyPayment(loanCents: number, rateBps: number): number {
  if (loanCents <= 0) return 0;
  if (rateBps === 0) return Math.round(loanCents / TERM_MONTHS);
  const monthlyRate = rateBps / 10_000 / 12;
  const factor = Math.pow(1 + monthlyRate, TERM_MONTHS);
  return Math.round((loanCents * monthlyRate * factor) / (factor - 1));
}

function percentOf(cents: number, bps: number): number {
  return Math.round((cents * bps) / 10_000);
}

/**
 * Provenance for every estimate in the response. Sample mode labels
 * every seed as a sample seed with low confidence. Real mode labels
 * ACS/FHFA-derived values with their vintage and medium confidence;
 * planning defaults (closing, maintenance, PMI, rate) stay labeled
 * as estimates in both modes.
 */
function assumptionRegistry(
  place: PlaceRecord,
  request: CalculateRequest,
  utilitiesCents: number,
  loanCents: number,
): AssumptionEntry[] {
  const real = place.dataMode === "real";
  const seed = {
    sourceLabel: SAMPLE_SEED_SOURCE_LABEL,
    sourceDate: SAMPLE_SEED_SOURCE_DATE,
    confidence: "low" as const,
  };
  const acs = {
    sourceLabel: "ACS 2020-2024 5-year estimates, modeled by Culdei",
    sourceDate: "2027-01-01",
    confidence: "medium" as const,
  };
  const planning = real
    ? {
        sourceLabel: "Culdei planning estimate, not a quote",
        sourceDate: "2027-01-01",
        confidence: "low" as const,
      }
    : seed;
  const utilitiesEntered =
    request.utilitiesCents !== undefined && request.utilitiesCents !== null;
  return [
    {
      key: "mortgage-rate",
      valueCents: null,
      valueBps: request.rateBps,
      sourceLabel: RATE_SOURCE_LABEL,
      sourceDate: real ? "2027-01-01" : SAMPLE_SEED_SOURCE_DATE,
      confidence: "low",
      editable: true,
    },
    {
      key: "property-tax",
      valueCents: Math.round(place.annualTaxCents / 12),
      valueBps: null,
      ...(real ? acs : { ...seed, sourceLabel: place.sourceLabel }),
      editable: false,
    },
    {
      key: "home-insurance",
      valueCents: Math.round(place.annualInsuranceCents / 12),
      valueBps: null,
      ...(real ? acs : seed),
      editable: false,
    },
    {
      key: "closing-costs",
      valueCents: null,
      valueBps: place.closingBps,
      ...planning,
      editable: false,
    },
    {
      key: "maintenance",
      valueCents: null,
      valueBps: MAINTENANCE_BPS,
      ...planning,
      editable: false,
    },
    {
      key: "pmi",
      valueCents: null,
      valueBps: pmiBpsFor(place, loanCents),
      ...(real
        ? {
            sourceLabel:
              "Planning estimate by loan-to-value; lower credit can cost multiples more",
            sourceDate: "2027-01-01",
            confidence: "low" as const,
          }
        : seed),
      editable: false,
    },
    {
      key: "utilities",
      valueCents: utilitiesCents,
      valueBps: null,
      sourceLabel: utilitiesEntered
        ? "Amount you entered"
        : real
          ? "ACS utilities basket estimate, editable"
          : SAMPLE_SEED_SOURCE_LABEL,
      sourceDate: real ? "2027-01-01" : SAMPLE_SEED_SOURCE_DATE,
      confidence: utilitiesEntered ? "high" : real ? "medium" : "low",
      editable: true,
    },
    {
      key: "hoa",
      valueCents: request.hoaCents,
      valueBps: null,
      sourceLabel:
        request.hoaCents === null
          ? "Not included. Add an amount if the home has an HOA."
          : "Amount you entered",
      sourceDate: real ? "2027-01-01" : SAMPLE_SEED_SOURCE_DATE,
      confidence: request.hoaCents === null ? "low" : "high",
      editable: true,
    },
  ];
}

function labelFor(band: VerdictBand): string {
  const labels: Record<VerdictBand, string> = {
    "fits-comfortably": "Fits comfortably",
    "fits-but-tight": "Fits, but tight",
    stretch: "Stretch",
    "over-budget": "Over budget",
    "not-yet-cash": "Not yet on cash",
    "close-on-cash": "Close on cash",
  };
  return labels[band];
}
