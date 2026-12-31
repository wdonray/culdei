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
export function minimumDownCents(result: CalculateResponse): number {
  return Math.max(
    0,
    result.minimumCashCents -
      result.closingCents -
      result.bufferCents -
      result.reserveCents,
  );
}
