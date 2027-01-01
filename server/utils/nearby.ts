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
