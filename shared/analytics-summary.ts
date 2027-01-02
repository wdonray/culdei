/**
 * Public analytics summary contract (#233).
 *
 * Aggregate counts only, by construction: the builder accepts
 * named counters and drops everything else, so identifiers,
 * cookies, and finance amounts have no field to travel in. Unique
 * visitors are deliberately not counted: counting them would need
 * an identifier, and Culdei sets none. Same-origin collection is
 * on (#129); when the aggregate read is unavailable (storage
 * unconfigured or IAM not yet widened), the summary says so
 * honestly instead of showing fake zeros.
 */

export const ANALYTICS_RANGES = [
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "all", label: "All time" },
] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number]["id"];

/** Methodology lines shared by /analytics and the Privacy page. */
export const ANALYTICS_METHOD = [
  "Counts are aggregate only: page views by kind of page, results seen by broad band, and tab or share actions. Nothing identifies a person.",
  "No cookies, no visitor ID, and no fingerprinting. Unique visitors are not counted, because counting them would need an identifier.",
  "Budget, cash, and the place you typed are never part of a count. Counts expire after 400 days.",
  "Do Not Track and Global Privacy Control are honored: with either on, nothing is counted.",
] as const;

export interface AnalyticsCounts {
  pageViews: number;
  resultsSeen: number;
  resultTabs: number;
  shareActions: number;
}

export interface AnalyticsSummary {
  status: "unavailable" | "collecting";
  /** ISO date the summary was built. */
  asOf: string;
  ranges: Record<AnalyticsRange, AnalyticsCounts | null>;
}

function cleanCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function cleanCounts(input: unknown): AnalyticsCounts | null {
  if (typeof input !== "object" || input === null) return null;
  const source = input as Record<string, unknown>;
  return {
    pageViews: cleanCount(source.pageViews),
    resultsSeen: cleanCount(source.resultsSeen),
    resultTabs: cleanCount(source.resultTabs),
    shareActions: cleanCount(source.shareActions),
  };
}

/**
 * Build the public summary from untrusted aggregate input. Unknown
 * fields (ids, amounts, free text) are dropped, never echoed.
 */
export function buildAnalyticsSummary(
  input: unknown,
  now: Date = new Date(),
): AnalyticsSummary {
  const source =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>)
      : {};
  const rawRanges =
    typeof source.ranges === "object" && source.ranges !== null
      ? (source.ranges as Record<string, unknown>)
      : {};
  const ranges: Record<AnalyticsRange, AnalyticsCounts | null> = {
    "7d": cleanCounts(rawRanges["7d"]),
    "30d": cleanCounts(rawRanges["30d"]),
    all: cleanCounts(rawRanges.all),
  };
  const collecting =
    source.status === "collecting" &&
    Object.values(ranges).some((counts) => counts !== null);
  return {
    status: collecting ? "collecting" : "unavailable",
    asOf: now.toISOString().slice(0, 10),
    ranges: collecting ? ranges : { "7d": null, "30d": null, all: null },
  };
}

/** Count stored event names into the public funnel shape. */
export function countAnalyticsEvents(
  eventNames: readonly unknown[],
): AnalyticsCounts {
  const counts: AnalyticsCounts = {
    pageViews: 0,
    resultsSeen: 0,
    resultTabs: 0,
    shareActions: 0,
  };
  for (const name of eventNames) {
    if (name === "page_view") counts.pageViews += 1;
    else if (name === "result_view") counts.resultsSeen += 1;
    else if (name === "result_tab") counts.resultTabs += 1;
    else if (name === "share_action") counts.shareActions += 1;
  }
  return counts;
}
