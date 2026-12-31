import type {
  CalculateRequest,
  CalculateResponse,
  NearbyPlace,
  VerdictBand,
} from "#shared/contracts";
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
): CalculateResponse {
  const result = calculateAmounts(place, request);
  const verdictBand = verdictFor(
    result.owningMonthlyCents,
    request.monthlyBudgetCents,
    request.cashCents,
    result.minimumCashCents,
  );
  const nearby = PLACES.filter((candidate) => candidate.id !== place.id)
    .map((candidate): NearbyPlace => {
      const amounts = calculateAmounts(candidate, request);
      return {
        place: toSummary(candidate),
        monthlyOwningCents: amounts.owningMonthlyCents,
        monthlyDeltaCents:
          amounts.owningMonthlyCents - result.owningMonthlyCents,
        distanceMiles: candidate.distanceMiles,
        verdictBand: verdictFor(
          amounts.owningMonthlyCents,
          request.monthlyBudgetCents,
          request.cashCents,
          amounts.minimumCashCents,
        ),
      };
    })
    .sort(
      (a, b) =>
        a.monthlyDeltaCents - b.monthlyDeltaCents ||
        a.distanceMiles - b.distanceMiles,
    )
    .slice(0, 5);

  return {
    place: toSummary(place),
    verdictBand,
    verdictLabel: labelFor(verdictBand),
    monthlyBudgetCents: request.monthlyBudgetCents,
    lenderMonthlyCents: result.lenderMonthlyCents,
    owningMonthlyCents: result.owningMonthlyCents,
    utilitiesCents: request.utilitiesCents,
    owningWithUtilitiesCents:
      result.owningMonthlyCents + request.utilitiesCents,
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
      sourceLabel: place.sourceLabel,
      sourceDate: place.sourceDate,
    },
    nearby,
  };
}

export function verdictFor(
  owningMonthlyCents: number,
  monthlyBudgetCents: number,
  cashCents: number,
  minimumCashCents: number,
): VerdictBand {
  const cashShortfall = minimumCashCents - cashCents;
  if (cashShortfall > 0) {
    return cashShortfall <= minimumCashCents * 0.05
      ? "close-on-cash"
      : "not-yet-cash";
  }
  const ratio = owningMonthlyCents / monthlyBudgetCents;
  if (ratio <= 0.9) return "fits-comfortably";
  if (ratio <= 1) return "fits-but-tight";
  if (ratio <= 1.1) return "stretch";
  return "over-budget";
}

function calculateAmounts(
  place: PlaceRecord,
  request: CalculateRequest,
): PlaceCalculation {
  const closingCents = percentOf(place.modelledPriceCents, place.closingBps);
  const minimumDownCents = percentOf(
    place.modelledPriceCents,
    MINIMUM_DOWN_BPS,
  );
  const minimumLoanCents = place.modelledPriceCents - minimumDownCents;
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
  const maximumDownCents = percentOf(
    place.modelledPriceCents,
    MAXIMUM_DOWN_BPS,
  );
  const downPaymentCents = Math.min(
    maximumDownCents,
    Math.max(minimumDownCents, cashForDownCents),
  );
  const loanCents = place.modelledPriceCents - downPaymentCents;
  const principalAndInterestCents = monthlyPayment(loanCents, request.rateBps);
  const taxCents = Math.round(place.annualTaxCents / 12);
  const insuranceCents = Math.round(place.annualInsuranceCents / 12);
  const pmiCents =
    downPaymentCents < maximumDownCents
      ? Math.round((loanCents * PMI_BPS) / 10_000 / 12)
      : 0;
  const lenderMonthlyCents =
    principalAndInterestCents + taxCents + insuranceCents + pmiCents;
  const maintenanceCents = Math.round(
    (place.modelledPriceCents * MAINTENANCE_BPS) / 10_000 / 12,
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
    Math.round((loanCents * PMI_BPS) / 10_000 / 12)
  );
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
