/**
 * Ratified assumption seed methods (ticket #124, evidence slice
 * Jan 1, 2027). Pure numeric helpers plus the decision constants the
 * non-displayed snapshot in data/assumptions-evidence.json records.
 *
 * Nothing here is wired into displayed values. Runtime still serves
 * the labeled sample seeds in places.ts / calculation.ts; wiring any
 * ratified value that moves the Hamburg sample is a pending
 * display-gate change recorded in the snapshot and in
 * docs/evidence/assumptions.md.
 *
 * Sources are free public data only. ACS and EIA are public-domain
 * U.S. federal works. NAIC and insurer rate cards are cross-checks
 * only: their terms do not license storing or republishing their
 * tables, so no value from them is stored here. No published
 * mortgage rate is stored or cached: FRED terms prohibit it and
 * Freddie Mac licenses only automatically updated syndication,
 * which is not yet cleared for this design.
 */

export type FallbackLevel =
  | "user-override"
  | "place"
  | "county"
  | "state"
  | "national"
  | "built-in-default";

export interface FallbackCandidate {
  level: FallbackLevel;
  /** Integer cents, or null when this level has no usable value. */
  valueCents: number | null;
  /**
   * Relative margin of error in basis points when known. A candidate
   * whose relative MOE exceeds gateMaxBps is skipped, never served
   * raw: small-place survey medians can be far from any real bill.
   */
  relativeMoeBps?: number | null;
  gateMaxBps?: number | null;
}

export interface ResolvedAssumption {
  cents: number;
  level: FallbackLevel;
}

const FALLBACK_ORDER: readonly FallbackLevel[] = [
  "user-override",
  "place",
  "county",
  "state",
  "national",
  "built-in-default",
];

/**
 * Resolves one assumption through user override, then place, county,
 * state, national, built-in default. The user override always wins,
 * including an explicit zero. Invalid values (fractional, negative,
 * non-finite) and values failing their MOE gate are skipped. Returns
 * null only after every level fails, which is the only case where
 * the caller should surface an error.
 */
export function resolveAssumptionFallback(
  candidates: readonly FallbackCandidate[],
): ResolvedAssumption | null {
  for (const level of FALLBACK_ORDER) {
    const candidate = candidates.find((item) => item.level === level);
    if (!candidate || candidate.valueCents === null) continue;
    const { valueCents } = candidate;
    if (!Number.isInteger(valueCents) || valueCents < 0) continue;
    if (
      level !== "user-override" &&
      candidate.gateMaxBps != null &&
      candidate.relativeMoeBps != null &&
      candidate.relativeMoeBps > candidate.gateMaxBps
    ) {
      continue;
    }
    return { cents: valueCents, level };
  }
  return null;
}

export interface CostBin {
  /** Inclusive lower bound in cents. */
  minCents: number;
  /** Exclusive upper bound in cents, or null for the top-coded bin. */
  maxCents: number | null;
  count: number;
  countMoe?: number | null;
}

export interface InterpolatedMedian {
  cents: number;
  medianBinIndex: number;
  /** True when the median falls in the open-ended top bin. */
  topCensored: boolean;
  /** Relative MOE of the median bin count, when counts carry MOEs. */
  medianBinRelativeMoeBps: number | null;
  totalCount: number;
}

/**
 * Interpolated median of a binned cost distribution (ACS publishes
 * insurance and utility components as bins, not medians). Linear
 * interpolation inside the median bin. When the median falls in the
 * top-coded bin the result is that bin's floor and topCensored is
 * set: a lower bound, never presented as a point median.
 */
export function interpolatedMedian(
  bins: readonly CostBin[],
): InterpolatedMedian | null {
  const totalCount = bins.reduce((sum, bin) => sum + bin.count, 0);
  if (totalCount <= 0) return null;
  const half = totalCount / 2;
  let cumulative = 0;
  for (let index = 0; index < bins.length; index += 1) {
    const bin = bins[index]!;
    if (cumulative + bin.count >= half && bin.count > 0) {
      const medianBinRelativeMoeBps =
        bin.countMoe != null && bin.count > 0
          ? Math.round((bin.countMoe / bin.count) * 10_000)
          : null;
      if (bin.maxCents === null) {
        return {
          cents: bin.minCents,
          medianBinIndex: index,
          topCensored: true,
          medianBinRelativeMoeBps,
          totalCount,
        };
      }
      const fraction = (half - cumulative) / bin.count;
      return {
        cents: Math.round(
          bin.minCents + fraction * (bin.maxCents - bin.minCents),
        ),
        medianBinIndex: index,
        topCensored: false,
        medianBinRelativeMoeBps,
        totalCount,
      };
    }
    cumulative += bin.count;
  }
  return null;
}

/**
 * Ratified PMI planning matrix: annual basis points of loan amount
 * by LTV, credit-agnostic, never a quote. Zero at or below 80% LTV
 * (CFPB / Fannie Mae boundary). Validated against a public insurer
 * rate card's roughly 720-739 credit row as an internal benchmark
 * only; the card itself is not stored or republished. Above 97% LTV
 * the top cell applies; conventional purchase loans rarely exceed
 * it and the estimate must not silently drop to zero.
 */
export const PMI_MATRIX: readonly {
  ltvMinExclusiveBps: number;
  ltvMaxInclusiveBps: number;
  bps: number;
}[] = [
  { ltvMinExclusiveBps: 8_000, ltvMaxInclusiveBps: 8_500, bps: 25 },
  { ltvMinExclusiveBps: 8_500, ltvMaxInclusiveBps: 9_000, bps: 40 },
  { ltvMinExclusiveBps: 9_000, ltvMaxInclusiveBps: 9_500, bps: 60 },
  { ltvMinExclusiveBps: 9_500, ltvMaxInclusiveBps: 9_700, bps: 85 },
];

export function pmiBpsForLtvBps(ltvBps: number): number {
  if (!Number.isFinite(ltvBps) || ltvBps <= 8_000) return 0;
  for (const cell of PMI_MATRIX) {
    if (ltvBps > cell.ltvMinExclusiveBps && ltvBps <= cell.ltvMaxInclusiveBps) {
      return cell.bps;
    }
  }
  return PMI_MATRIX[PMI_MATRIX.length - 1]!.bps;
}

export function pmiMonthlyCents(loanCents: number, ltvBps: number): number {
  return Math.round((loanCents * pmiBpsForLtvBps(ltvBps)) / 10_000 / 12);
}

/**
 * Closing costs: CFPB planning range 200-500 bps of price, default
 * 250 bps all-in. A state adder is allowed only for a verified
 * buyer-paid transfer or mortgage-recording tax with a primary
 * citation, and only after the base/adder double-count is resolved:
 * the all-in default already embeds an average transfer-tax load.
 * New Jersey's realty transfer fee is seller-paid, so Hamburg's
 * buyer adder is zero.
 */
export const CLOSING_DEFAULT_BPS = 250;
export const CLOSING_RANGE_BPS = { min: 200, max: 500 } as const;

/**
 * Utilities basket scope ratified Jan 1, 2027: electricity, gas (or
 * other fuel where there is no gas service, never both), water and
 * sewer, trash, and internet. The current $285 sample seed covers
 * roughly the first three at national medians and silently omits
 * trash and internet; the ratified basket is a pending
 * display-gate change, not wired here.
 */
export const UTILITIES_COMPONENTS = [
  "electricity",
  "gas-or-other-fuel",
  "water-sewer",
  "trash",
  "internet",
] as const;

/** ACS bin edges in cents, verified against the 2020-2024 files. */
export const ACS_BINS = {
  /** B25141 with-mortgage yearly insurance bins. */
  insuranceYearly: [
    [0, 10_000],
    [10_000, 30_000],
    [30_000, 50_000],
    [50_000, 80_000],
    [80_000, 100_000],
    [100_000, 150_000],
    [150_000, 200_000],
    [200_000, 250_000],
    [250_000, 300_000],
    [300_000, 350_000],
    [350_000, 400_000],
    [400_000, null],
  ],
  /** B25132 monthly electricity bins (charged households). */
  electricityMonthly: [
    [0, 5_000],
    [5_000, 10_000],
    [10_000, 15_000],
    [15_000, 20_000],
    [20_000, 25_000],
    [25_000, null],
  ],
  /** B25133 monthly gas bins (charged households). */
  gasMonthly: [
    [0, 2_500],
    [2_500, 5_000],
    [5_000, 7_500],
    [7_500, 10_000],
    [10_000, 15_000],
    [15_000, null],
  ],
  /** B25134 yearly water and sewer bins (charged households). */
  waterSewerYearly: [
    [0, 12_500],
    [12_500, 25_000],
    [25_000, 50_000],
    [50_000, 75_000],
    [75_000, 100_000],
    [100_000, null],
  ],
  /** B25135 yearly other-fuel bins (charged households). */
  otherFuelYearly: [
    [0, 25_000],
    [25_000, 75_000],
    [75_000, null],
  ],
} as const satisfies Record<
  string,
  readonly (readonly [number, number | null])[]
>;

export function binsFromCounts(
  edges: readonly (readonly [number, number | null])[],
  counts: readonly number[],
  countMoes?: readonly (number | null)[],
): CostBin[] {
  return edges.map(([minCents, maxCents], index) => ({
    minCents,
    maxCents,
    count: counts[index] ?? 0,
    countMoe: countMoes?.[index] ?? null,
  }));
}
