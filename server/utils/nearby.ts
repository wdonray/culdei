/**
 * Nearby lower-cost areas (ticket #128, BE-007).
 *
 * Ordering is cost, then distance, then uncertainty. Nothing else.
 * Context data (schools, safety, demographics, or any score) is not an
 * input to this module and cannot affect order, which is the
 * fair-housing guardrail: nearby must never steer.
 *
 * The search radius adapts: start close, widen only until enough
 * lower-cost places are found or the maximum radius is reached.
 */

export interface NearbyCandidate {
  placeId: string;
  state: string;
  distanceMiles: number;
  /** Monthly owning cost minus the origin place, integer cents. */
  monthlyDeltaCents: number;
  /**
   * Relative margin of error in basis points when known. Null means
   * unknown, which sorts as most uncertain, never as most certain.
   */
  relativeMoeBps: number | null;
}

export interface RankedNearby<T extends NearbyCandidate> {
  candidate: T;
  crossState: boolean;
  /** Neutral factual note for cross-state rows; null same-state. */
  crossStateNote: string | null;
}

export const NEARBY_RADIUS_STEPS_MILES: readonly number[] = [
  10, 25, 50, 75, 100,
];
export const NEARBY_MIN_LOWER_COST = 3;
export const NEARBY_MAX_RESULTS = 5;
/** A listed row must be at least this much cheaper per month (#128). */
export const NEARBY_MIN_SAVING_CENTS = 5_000;
/** Farther-tier rows appended after same-radius reserves run out. */
export const NEARBY_FARTHER_MAX_RESULTS = 3;
/**
 * Candidate rows shipped per tier in the snapshot pool. Display
 * needs five same-radius plus three farther; the buffer lets
 * user-input recomputation re-order and drop rows below the $50
 * threshold without running out of replacements.
 */
export const NEARBY_CANDIDATE_POOL_PER_TIER = 8;
/**
 * Deltas within this band of each other are treated as similar cost:
 * the estimate cannot honestly rank them, so distance decides.
 */
export const SIMILAR_COST_BAND_CENTS = 2_500;

export const CROSS_STATE_NOTE =
  "Different state. Property tax and closing costs can differ.";

function uncertaintyRank(candidate: NearbyCandidate): number {
  return candidate.relativeMoeBps === null
    ? Number.MAX_SAFE_INTEGER
    : candidate.relativeMoeBps;
}

function compareByCostThenDistance(
  a: NearbyCandidate,
  b: NearbyCandidate,
): number {
  return (
    a.monthlyDeltaCents - b.monthlyDeltaCents ||
    a.distanceMiles - b.distanceMiles ||
    uncertaintyRank(a) - uncertaintyRank(b) ||
    (a.placeId < b.placeId ? -1 : a.placeId > b.placeId ? 1 : 0)
  );
}

/**
 * Sorts by monthly delta, then distance, then uncertainty, with a
 * deterministic id tiebreak. Groups whose deltas fall within the
 * similar-cost band of the group's cheapest member are re-ordered by
 * distance (then uncertainty, then id), because ranking near-identical
 * estimates by a few dollars would be false precision.
 */
export function sortNearby<T extends NearbyCandidate>(
  candidates: readonly T[],
): T[] {
  const byCost = [...candidates].sort(compareByCostThenDistance);
  const sorted: T[] = [];
  let index = 0;
  while (index < byCost.length) {
    const leader = byCost[index]!;
    let end = index + 1;
    while (
      end < byCost.length &&
      byCost[end]!.monthlyDeltaCents - leader.monthlyDeltaCents <=
        SIMILAR_COST_BAND_CENTS
    ) {
      end += 1;
    }
    const group = byCost.slice(index, end);
    if (group.length > 1) {
      group.sort(
        (a, b) =>
          a.distanceMiles - b.distanceMiles ||
          uncertaintyRank(a) - uncertaintyRank(b) ||
          a.monthlyDeltaCents - b.monthlyDeltaCents ||
          (a.placeId < b.placeId ? -1 : a.placeId > b.placeId ? 1 : 0),
      );
    }
    sorted.push(...group);
    index = end;
  }
  return sorted;
}

export interface NearbySelection<T extends NearbyCandidate> {
  results: RankedNearby<T>[];
  /** Radius step that produced the results, in miles. */
  radiusMiles: number;
  /** True when even the maximum radius found too few lower-cost places. */
  exhausted: boolean;
}

export interface SelectNearbyOptions {
  originState: string;
  radiusStepsMiles?: readonly number[];
  minLowerCost?: number;
  maxResults?: number;
  /**
   * When set, only candidates at or below this monthly delta are
   * eligible at all (the nearby evidence method passes -$50/month,
   * so a row must be meaningfully lower-cost, never merely present).
   * Unset keeps the runtime behavior: every candidate inside the
   * chosen radius is ranked.
   */
  maxDeltaCents?: number;
}

/**
 * Widens the radius step by step until at least `minLowerCost`
 * lower-cost places are inside it, then ranks everything inside that
 * radius. Candidates with invalid distance or delta are dropped, not
 * ranked. The origin place itself must be excluded by the caller.
 */
export function selectNearby<T extends NearbyCandidate>(
  candidates: readonly T[],
  options: SelectNearbyOptions,
): NearbySelection<T> {
  const steps = options.radiusStepsMiles ?? NEARBY_RADIUS_STEPS_MILES;
  const minLowerCost = options.minLowerCost ?? NEARBY_MIN_LOWER_COST;
  const maxResults = options.maxResults ?? NEARBY_MAX_RESULTS;

  const usable = candidates.filter(
    (candidate) =>
      Number.isFinite(candidate.distanceMiles) &&
      candidate.distanceMiles >= 0 &&
      Number.isInteger(candidate.monthlyDeltaCents) &&
      (options.maxDeltaCents === undefined ||
        candidate.monthlyDeltaCents <= options.maxDeltaCents),
  );

  let radiusMiles = steps[steps.length - 1] ?? 0;
  let within: T[] = [];
  let exhausted = true;
  for (const step of steps) {
    within = usable.filter((candidate) => candidate.distanceMiles <= step);
    radiusMiles = step;
    const lowerCost = within.filter(
      (candidate) => candidate.monthlyDeltaCents < 0,
    ).length;
    if (lowerCost >= minLowerCost) {
      exhausted = false;
      break;
    }
  }

  const results = sortNearby(within)
    .slice(0, maxResults)
    .map((candidate): RankedNearby<T> => {
      const crossState = candidate.state !== options.originState;
      return {
        candidate,
        crossState,
        crossStateNote: crossState ? CROSS_STATE_NOTE : null,
      };
    });

  return { results, radiusMiles, exhausted };
}

export interface NearbyExpansionSelection<T extends NearbyCandidate> {
  /** Same-radius rows, cap NEARBY_MAX_RESULTS, originals first. */
  nearby: RankedNearby<T>[];
  /** Adaptive (or pinned) radius step for the nearby rows, in miles. */
  radiusMiles: number;
  /**
   * Append-only farther rows: strictly beyond radiusMiles, within
   * fartherRadiusMiles, cap NEARBY_FARTHER_MAX_RESULTS. Never merged
   * into or re-sorted with the nearby rows, however much cheaper.
   */
  farther: RankedNearby<T>[];
  /** Next radius step after radiusMiles; null at the maximum step. */
  fartherRadiusMiles: number | null;
  /** True when the radius found fewer than minLowerCost qualifying rows. */
  exhausted: boolean;
}

export interface SelectNearbyExpansionOptions {
  originState: string;
  radiusStepsMiles?: readonly number[];
  minLowerCost?: number;
  maxResults?: number;
  fartherMaxResults?: number;
  /** Minimum monthly saving for any listed row; defaults to $50. */
  minSavingCents?: number;
  /**
   * Pinned radius step from the stored snapshot. Real origins pin
   * their scenario radius so user-input recomputation changes deltas
   * and order inside each tier, never the tier boundaries: farther
   * rows cannot displace nearby rows when inputs shift. Unset adapts
   * the radius from the candidates themselves (sample seeds).
   */
  radiusMiles?: number;
}

/**
 * Nearby expansion selection (#128 research decision): at least $50
 * less a month, same-radius rows capped at five, then one labeled
 * farther tier of at most three rows from the next radius step.
 * Threshold lowering and user radius control were rejected; the
 * radius adapts (or is pinned from the snapshot) and is always
 * reported so copy can name it.
 */
export function selectNearbyExpansion<T extends NearbyCandidate>(
  candidates: readonly T[],
  options: SelectNearbyExpansionOptions,
): NearbyExpansionSelection<T> {
  const steps = options.radiusStepsMiles ?? NEARBY_RADIUS_STEPS_MILES;
  const minLowerCost = options.minLowerCost ?? NEARBY_MIN_LOWER_COST;
  const maxResults = options.maxResults ?? NEARBY_MAX_RESULTS;
  const fartherMaxResults =
    options.fartherMaxResults ?? NEARBY_FARTHER_MAX_RESULTS;
  const minSavingCents = options.minSavingCents ?? NEARBY_MIN_SAVING_CENTS;

  const usable = candidates.filter(
    (candidate) =>
      Number.isFinite(candidate.distanceMiles) &&
      candidate.distanceMiles >= 0 &&
      Number.isInteger(candidate.monthlyDeltaCents) &&
      candidate.monthlyDeltaCents <= -minSavingCents,
  );

  let radiusMiles = steps[steps.length - 1] ?? 0;
  if (
    options.radiusMiles !== undefined &&
    steps.includes(options.radiusMiles)
  ) {
    radiusMiles = options.radiusMiles;
  } else {
    for (const step of steps) {
      radiusMiles = step;
      const within = usable.filter(
        (candidate) => candidate.distanceMiles <= step,
      ).length;
      if (within >= minLowerCost) break;
    }
  }

  const rank = (rows: T[]): RankedNearby<T>[] =>
    rows.map((candidate): RankedNearby<T> => {
      const crossState = candidate.state !== options.originState;
      return {
        candidate,
        crossState,
        crossStateNote: crossState ? CROSS_STATE_NOTE : null,
      };
    });

  const withinRadius = usable.filter(
    (candidate) => candidate.distanceMiles <= radiusMiles,
  );
  const nearby = rank(sortNearby(withinRadius).slice(0, maxResults));
  const radiusIndex = steps.indexOf(radiusMiles);
  const fartherRadiusMiles =
    radiusIndex >= 0 && radiusIndex < steps.length - 1
      ? (steps[radiusIndex + 1] ?? null)
      : null;
  const farther =
    fartherRadiusMiles === null
      ? []
      : rank(
          sortNearby(
            usable.filter(
              (candidate) =>
                candidate.distanceMiles > radiusMiles &&
                candidate.distanceMiles <= fartherRadiusMiles,
            ),
          ).slice(0, fartherMaxResults),
        );

  return {
    nearby,
    radiusMiles,
    farther,
    fartherRadiusMiles: farther.length > 0 ? fartherRadiusMiles : null,
    exhausted: withinRadius.length < minLowerCost,
  };
}
