/**
 * Nearby lower-cost evidence method (ticket #128, BE-007).
 *
 * Non-displayed evidence only. This module defines how a nearby
 * candidate pool is gated and how monthly owning costs are compared
 * on one fixed scenario, so the comparison basis is identical for
 * every place. Ordering stays in nearby.ts: cost, then distance,
 * then uncertainty. Nothing here reads demographic, crime, school,
 * or any context field, and no score or grade is produced.
 *
 * Comparison scenario (same for origin and candidates): modelled
 * price from the ratified ACS plus FHFA hybrid (docs/evidence/
 * nearby.md), 20% down so PMI is zero by the CFPB/Fannie Mae
 * boundary and cannot distort the ranking, 30-year term, the sample
 * editable rate as a scenario constant (not a stored published
 * rate), maintenance at the runtime 150 bps of price per year, and
 * the ratified property-tax and insurance anchors. Utilities and
 * HOA are excluded: utilities sit below the owning total in the
 * product and HOA is user-entered, so neither belongs in a
 * place-versus-place owning comparison.
 */
import { pmiMonthlyCents } from "./assumptions-evidence";
import { NEARBY_MIN_SAVING_CENTS } from "./nearby";

/** Pool gate: relative MOE at most 30%, the tool-only band ceiling. */
export const NEARBY_POOL_MAX_RELATIVE_MOE_BPS = 3_000;
/** Pool gate: at least this many owner-occupied units (ACS B25003). */
export const NEARBY_POOL_MIN_OWNER_OCCUPIED_UNITS = 500;
/** A nearby row must be at least this much cheaper per month. */
export const NEARBY_MIN_MONTHLY_SAVING_CENTS = NEARBY_MIN_SAVING_CENTS;
/** Rows shown first, plus reserves up to the existing cap of five. */
export const NEARBY_SHOWN_COUNT = 3;

export const NEARBY_SCENARIO = {
  downPaymentBps: 2_000,
  rateBps: 721,
  termMonths: 360,
  maintenanceBps: 150,
} as const;

const EARTH_RADIUS_MILES = 3_958.8;

/** Great-circle distance between internal points, in miles. */
export function haversineMiles(
  latA: number,
  lonA: number,
  latB: number,
  lonB: number,
): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(latB - latA);
  const dLon = toRadians(lonB - lonA);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(latA)) *
      Math.cos(toRadians(latB)) *
      Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface MonthlyOwningCost {
  principalAndInterestCents: number;
  taxCents: number;
  insuranceCents: number;
  pmiCents: number;
  maintenanceCents: number;
  totalCents: number;
}

export interface MonthlyOwningInputs {
  modelledPriceCents: number;
  annualTaxCents: number;
  annualInsuranceCents: number;
  downPaymentBps?: number;
  rateBps?: number;
}

/**
 * Monthly owning cost before utilities on the fixed scenario.
 * Integer cents throughout; each component rounds once, and the
 * total is the sum of the rounded components so cost-driver deltas
 * add up exactly.
 */
export function monthlyOwningCost(
  inputs: MonthlyOwningInputs,
): MonthlyOwningCost {
  const downPaymentBps =
    inputs.downPaymentBps ?? NEARBY_SCENARIO.downPaymentBps;
  const rateBps = inputs.rateBps ?? NEARBY_SCENARIO.rateBps;
  const loanCents = Math.round(
    (inputs.modelledPriceCents * (10_000 - downPaymentBps)) / 10_000,
  );
  const monthlyRate = rateBps / 10_000 / 12;
  const principalAndInterestCents =
    monthlyRate === 0
      ? Math.round(loanCents / NEARBY_SCENARIO.termMonths)
      : Math.round(
          (loanCents * monthlyRate) /
            (1 - (1 + monthlyRate) ** -NEARBY_SCENARIO.termMonths),
        );
  const taxCents = Math.round(inputs.annualTaxCents / 12);
  const insuranceCents = Math.round(inputs.annualInsuranceCents / 12);
  const pmiCents = pmiMonthlyCents(loanCents, 10_000 - downPaymentBps);
  const maintenanceCents = Math.round(
    (inputs.modelledPriceCents * NEARBY_SCENARIO.maintenanceBps) / 10_000 / 12,
  );
  return {
    principalAndInterestCents,
    taxCents,
    insuranceCents,
    pmiCents,
    maintenanceCents,
    totalCents:
      principalAndInterestCents +
      taxCents +
      insuranceCents +
      pmiCents +
      maintenanceCents,
  };
}

export interface CostDriverDeltas {
  /** Loan payment delta; the modelled-price driver. */
  priceCents: number;
  taxCents: number;
  insuranceCents: number;
  pmiCents: number;
  maintenanceCents: number;
  totalCents: number;
}

/**
 * Why a candidate costs less or more than the origin, in cents per
 * month. The components sum to the total delta exactly.
 */
export function costDriverDeltas(
  candidate: MonthlyOwningCost,
  origin: MonthlyOwningCost,
): CostDriverDeltas {
  const priceCents =
    candidate.principalAndInterestCents - origin.principalAndInterestCents;
  const taxCents = candidate.taxCents - origin.taxCents;
  const insuranceCents = candidate.insuranceCents - origin.insuranceCents;
  const pmiCents = candidate.pmiCents - origin.pmiCents;
  const maintenanceCents = candidate.maintenanceCents - origin.maintenanceCents;
  return {
    priceCents,
    taxCents,
    insuranceCents,
    pmiCents,
    maintenanceCents,
    totalCents:
      priceCents + taxCents + insuranceCents + pmiCents + maintenanceCents,
  };
}
