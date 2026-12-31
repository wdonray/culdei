import type { CalculateResponse } from "#shared/contracts";

export type MonthlyBand = "comfortable" | "stretch" | "out-of-reach";
export type CashBand = "ready" | "close" | "a-ways-off";

export const MONTHLY_LABELS: Record<MonthlyBand, string> = {
  comfortable: "Comfortable",
  stretch: "Stretch",
  "out-of-reach": "Out of reach",
};

export const CASH_LABELS: Record<CashBand, string> = {
  ready: "Ready",
  close: "Close",
  "a-ways-off": "A ways off",
};

/** Spec band rules: monthly at/under budget, stretch to +10%, then out. */
export function monthlyBand(
  owningCents: number,
  budgetCents: number,
): MonthlyBand {
  if (owningCents <= budgetCents) return "comfortable";
  if (owningCents <= Math.round(budgetCents * 1.1)) return "stretch";
  return "out-of-reach";
}

/** Spec band rules: ready covers needed, close within 5% shortfall. */
export function cashBand(cashCents: number, neededCents: number): CashBand {
  const gap = neededCents - cashCents;
  if (gap <= 0) return "ready";
  if (gap <= neededCents * 0.05) return "close";
  return "a-ways-off";
}

export function verdictHeadline(
  monthly: MonthlyBand,
  cash: CashBand,
): { before: string; accent: string; after: string; tone: "teal" | "clay" } {
  if (monthly === "comfortable" && cash === "ready") {
    return {
      before: "",
      accent: "Comfortable",
      after: ", on both counts.",
      tone: "teal",
    };
  }
  if (monthly === "comfortable") {
    return {
      before: "Monthly fits. Cash is ",
      accent: cash === "close" ? "close" : "a ways off",
      after: ".",
      tone: "clay",
    };
  }
  if (monthly === "stretch") {
    return {
      before: "A ",
      accent: "stretch",
      after: ", not out of reach.",
      tone: "clay",
    };
  }
  return {
    before: "",
    accent: "Out of reach",
    after: " for now.",
    tone: "clay",
  };
}

/** Minimum down payment implied by the backend minimum-cash total. */
export function minimumDownCents(
  result: Pick<
    CalculateResponse,
    "minimumCashCents" | "closingCents" | "bufferCents" | "reserveCents"
  >,
): number {
  return Math.max(
    0,
    result.minimumCashCents -
      result.closingCents -
      result.bufferCents -
      result.reserveCents,
  );
}

export interface CashSegment {
  label: string;
  cents: number;
  tone: "clay" | "teal" | "gap";
  /** Left offset as a percent of the cash-needed total. */
  offsetPercent: number;
  /** Width as a percent of the cash-needed total, capped at the track end. */
  widthPercent: number;
}

/**
 * Cash waterfall geometry. Component fills are cumulative: each segment
 * starts where the running total of the parts before it ended, and the
 * track is scaled to the cash-needed total, so the parts end at 100%.
 * "You have" is a comparison bar on the same scale (capped at 100% when
 * cash covers the total), and any gap runs from cash on hand to needed.
 */
export function cashWaterfall(
  result: Pick<
    CalculateResponse,
    | "minimumCashCents"
    | "closingCents"
    | "bufferCents"
    | "reserveCents"
    | "cashCents"
    | "cashGapCents"
  >,
): CashSegment[] {
  const scale = Math.max(result.minimumCashCents, 1);
  const parts: { label: string; cents: number }[] = [
    { label: "Down payment", cents: minimumDownCents(result) },
    { label: "Closing costs", cents: result.closingCents },
    { label: "Moving and setup", cents: result.bufferCents },
    { label: "Reserve to keep", cents: result.reserveCents },
  ];
  const segments: CashSegment[] = [];
  let running = 0;
  for (const part of parts) {
    segments.push({
      ...part,
      tone: "clay",
      offsetPercent: (running / scale) * 100,
      widthPercent: Math.min((part.cents / scale) * 100, 100),
    });
    running += part.cents;
  }
  segments.push({
    label: "You have",
    cents: result.cashCents,
    tone: "teal",
    offsetPercent: 0,
    widthPercent: Math.min((result.cashCents / scale) * 100, 100),
  });
  if (result.cashGapCents > 0) {
    segments.push({
      label: "Gap",
      cents: result.cashGapCents,
      tone: "gap",
      offsetPercent: Math.min((result.cashCents / scale) * 100, 100),
      widthPercent: Math.min((result.cashGapCents / scale) * 100, 100),
    });
  }
  return segments;
}
