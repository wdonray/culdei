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

export type CashPartTone = "down" | "closing" | "moving" | "reserve";

export interface CashPart {
  label: string;
  cents: number;
  tone: CashPartTone;
  /** Share of the cash-needed total, for the legend and table. */
  percentOfTotal: number;
  /** Width in the stacked bar, on the shared needed/you-have scale. */
  widthPercent: number;
}

export interface CashComposition {
  parts: CashPart[];
  /** Stacked total width on the shared comparison scale. */
  neededWidthPercent: number;
  /** You-have width on the same scale as the stacked total. */
  cashWidthPercent: number;
  /** Marker position: total needed when cash covers it, cash on hand when short. */
  markerPercent: number;
  /** Pale spare segment after the needed total, on the shared scale. */
  spareWidthPercent: number;
  /** Hatched remainder when cash is short; zero when cash covers it. */
  gapWidthPercent: number;
  spareCents: number;
}

/**
 * Cash composition geometry for one stacked bar on a scale set by the
 * larger of cash needed and cash on hand. The four needed parts stack
 * from zero; spare cash is the pale final segment when cash covers the
 * total, and a marker shows where cash on hand stops when it falls
 * short. Legend percents are shares of the needed total.
 */
export function cashComposition(
  result: Pick<
    CalculateResponse,
    | "minimumCashCents"
    | "closingCents"
    | "bufferCents"
    | "reserveCents"
    | "cashCents"
    | "cashGapCents"
  >,
): CashComposition {
  const needed = Math.max(result.minimumCashCents, 0);
  const cash = Math.max(result.cashCents, 0);
  const scale = Math.max(needed, cash, 1);
  const rawParts: { label: string; cents: number; tone: CashPartTone }[] = [
    { label: "Down payment", cents: minimumDownCents(result), tone: "down" },
    {
      label: "Closing costs",
      cents: Math.max(result.closingCents, 0),
      tone: "closing",
    },
    {
      label: "Moving and setup",
      cents: Math.max(result.bufferCents, 0),
      tone: "moving",
    },
    {
      label: "Reserve to keep",
      cents: Math.max(result.reserveCents, 0),
      tone: "reserve",
    },
  ];
  const parts = rawParts.map((part) => ({
    ...part,
    percentOfTotal: needed > 0 ? (part.cents / needed) * 100 : 0,
    widthPercent: (part.cents / scale) * 100,
  }));
  return {
    parts,
    neededWidthPercent: (needed / scale) * 100,
    cashWidthPercent: (cash / scale) * 100,
    markerPercent: ((result.cashGapCents > 0 ? cash : needed) / scale) * 100,
    spareWidthPercent: (Math.max(cash - needed, 0) / scale) * 100,
    gapWidthPercent: (Math.max(result.cashGapCents, 0) / scale) * 100,
    spareCents: Math.max(cash - needed, 0),
  };
}
