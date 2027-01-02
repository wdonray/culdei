/**
 * Data freshness shown to users (#123, #131).
 *
 * The label is derived from the published snapshot manifest, never
 * from the clock and never hardcoded: `updatedAt` is the latest
 * manifest retrieval date in the snapshot that is actually serving,
 * and `vintages` names the newest Census ACS range and the FHFA
 * trend end year found in those manifests. A weekly refresh that
 * publishes a new snapshot therefore moves the label by itself; a
 * snapshot that does not move keeps its old date, honestly.
 *
 * Sample fallback has no manifest. It derives from the sample
 * seeds' own source label/date and is always worded as sample
 * data, never as an update.
 */

export interface DataFreshness {
  /**
   * ISO date (YYYY-MM-DD) the serving snapshot sources were
   * retrieved; sample seeds carry their month label instead.
   */
  updatedAt: string | null;
  /** Plain source vintages, e.g. ["Census ACS 2020-2024", "FHFA through 2025"]. */
  vintages: string[];
}

export interface ManifestFreshnessInput {
  sourceId?: unknown;
  vintage?: unknown;
  retrievedAt?: unknown;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function isoDatePart(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const [, year, month, day] = match;
  const parsed = new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day)),
  );
  if (
    parsed.getUTCFullYear() !== Number(year) ||
    parsed.getUTCMonth() !== Number(month) - 1 ||
    parsed.getUTCDate() !== Number(day)
  ) {
    return null;
  }
  return `${year}-${month}-${day}`;
}

/** "2027-01-01" -> "January 1, 2027" (UTC, no timezone drift). */
export function formatFreshnessDate(
  value: string | null | undefined,
): string | null {
  const iso = isoDatePart(value ?? "");
  if (iso) {
    const [year, month, day] = iso.split("-").map(Number);
    return `${MONTHS[(month as number) - 1]} ${day}, ${year}`;
  }
  // Sample seeds carry a month label such as "December 2026".
  if (value && /^[A-Z][a-z]+ \d{4}$/.test(value.trim())) return value.trim();
  return null;
}

function vintagesFromText(texts: string[]): string[] {
  let acs: { start: number; end: number } | null = null;
  let fhfaThrough: number | null = null;
  for (const text of texts) {
    for (const match of text.matchAll(/ACS\s+(\d{4})-(\d{4})/g)) {
      const candidate = { start: Number(match[1]), end: Number(match[2]) };
      // Backtest manifests carry older ACS ranges; the serving
      // vintage is the newest range, never the oldest.
      if (!acs || candidate.end > acs.end) acs = candidate;
    }
    if (/FHFA/i.test(text)) {
      for (const match of text.matchAll(/through\s+(\d{4})/gi)) {
        const year = Number(match[1]);
        if (fhfaThrough === null || year > fhfaThrough) fhfaThrough = year;
      }
    }
  }
  const vintages: string[] = [];
  if (acs) vintages.push(`Census ACS ${acs.start}-${acs.end}`);
  if (fhfaThrough !== null) vintages.push(`FHFA through ${fhfaThrough}`);
  return vintages;
}

/** Freshness from the published snapshot's manifest items. */
export function freshnessFromManifests(
  manifests: readonly ManifestFreshnessInput[],
): DataFreshness {
  const dates = manifests
    .map((manifest) => isoDatePart(manifest.retrievedAt))
    .filter((date): date is string => date !== null)
    .sort();
  return {
    updatedAt: dates.length ? (dates[dates.length - 1] as string) : null,
    vintages: vintagesFromText(
      manifests
        .map((manifest) => manifest.vintage)
        .filter((vintage): vintage is string => typeof vintage === "string"),
    ),
  };
}

/**
 * Freshness from a stored place's own source fields. Used for
 * sample seeds and any pre-manifest snapshot, so the words still
 * come from the data being shown rather than from code constants
 * in the UI.
 */
export function freshnessFromSource(
  sourceLabel: string,
  sourceDate: string,
): DataFreshness {
  return {
    updatedAt:
      isoDatePart(sourceDate) ??
      (/^[A-Z][a-z]+ \d{4}$/.test(sourceDate.trim())
        ? sourceDate.trim()
        : null),
    vintages: vintagesFromText([sourceLabel]),
  };
}

/**
 * The one plain freshness line, shared by the result screen, place
 * pages, and Places so the wording cannot drift between screens.
 * Returns null when there is nothing truthful to say; callers then
 * render no freshness claim at all rather than a guessed date.
 */
export function freshnessLabel(
  freshness: DataFreshness | null | undefined,
  dataMode: "real" | "sample",
  fallback?: { sourceLabel: string; sourceDate: string },
): string | null {
  const resolved =
    freshness && (freshness.updatedAt || freshness.vintages.length)
      ? freshness
      : fallback
        ? freshnessFromSource(fallback.sourceLabel, fallback.sourceDate)
        : null;
  if (!resolved) return null;
  const date = formatFreshnessDate(resolved.updatedAt ?? fallback?.sourceDate);
  if (dataMode === "sample") {
    return date ? `Sample data, ${date}` : "Sample data";
  }
  if (!date && resolved.vintages.length === 0) return null;
  const head = date ? `Data updated ${date}` : "Data sources";
  return resolved.vintages.length
    ? `${head} · ${resolved.vintages.join(" · ")}`
    : head;
}
