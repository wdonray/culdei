/**
 * Held-out validation harness core (ticket #131).
 *
 * Pre-registered Jan 1, 2027 in
 * docs/evidence/validation-and-price-tiers.md: the hybrid modelled
 * price is frozen, the 45 evidence places are a tuning set reported
 * secondarily, and the primary sample is places outside them.
 *
 * Estimand: ACS B25077 is the median owner-estimated value of the
 * owner-occupied stock; a sale median is the median of homes that
 * transacted. A stable offset between them is a label/range finding,
 * not automatically a model failure, and no correction factor fitted
 * on a validation sample may be claimed on that same sample.
 *
 * Aggregates only. Loan-level, deed-level, address, and demographic
 * fields never enter this module or the repo.
 */

export interface ValidationObservation {
  /** Place GEOID or county FIPS, depending on track. */
  geographyId: string;
  /** Frozen modelled price, integer cents. */
  modelledCents: number;
  /** Held-out sale/purchase median, integer cents. */
  heldOutMedianCents: number;
  /** Transactions behind the held-out median. */
  transactionCount: number;
  /** True for the 45 tuning places; excluded from the primary sample. */
  tuningSet: boolean;
  /** Relative MOE of the modelled estimate, basis points. */
  relativeMoeBps: number | null;
}

/** Suppress thin medians: deed/Redfin n>=30, HMDA county n>=50. */
export const MIN_TRANSACTIONS = {
  deed: 30,
  hmdaCounty: 50,
  redfin: 30,
} as const;

export function isUsableObservation(
  obs: ValidationObservation,
  track: keyof typeof MIN_TRANSACTIONS,
): boolean {
  return (
    obs.modelledCents > 0 &&
    obs.heldOutMedianCents > 0 &&
    obs.transactionCount >= MIN_TRANSACTIONS[track]
  );
}

export interface ValidationSummary {
  count: number;
  /** Median of modelled/heldOut - 1, basis points. */
  signedMedianBps: number | null;
  /** Median absolute percentage difference, basis points. */
  medianAbsoluteBps: number | null;
  p90AbsoluteBps: number | null;
  within10PctShareBps: number | null;
  within20PctShareBps: number | null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : Math.round(((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2);
}

function percentile90(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(0.9 * sorted.length) - 1);
  return sorted[index] as number;
}

export function summarizeValidation(
  observations: ValidationObservation[],
  track: keyof typeof MIN_TRANSACTIONS,
  options: { includeTuningSet?: boolean } = {},
): ValidationSummary {
  const usable = observations.filter(
    (obs) =>
      isUsableObservation(obs, track) &&
      (options.includeTuningSet === true || !obs.tuningSet),
  );
  const signedBps = usable.map((obs) =>
    Math.round(
      ((obs.modelledCents - obs.heldOutMedianCents) / obs.heldOutMedianCents) *
        10_000,
    ),
  );
  const absoluteBps = signedBps.map((value) => Math.abs(value));
  const share = (limitBps: number): number | null =>
    usable.length === 0
      ? null
      : Math.round(
          (absoluteBps.filter((value) => value <= limitBps).length /
            usable.length) *
            10_000,
        );
  return {
    count: usable.length,
    signedMedianBps: median(signedBps),
    medianAbsoluteBps: median(absoluteBps),
    p90AbsoluteBps: percentile90(absoluteBps),
    within10PctShareBps: share(1_000),
    within20PctShareBps: share(2_000),
  };
}

/** Strata fixed before results are seen; never re-cut after. */
export function moeBand(
  relativeMoeBps: number | null,
): "indexable" | "tool-only" | "unknown" {
  if (relativeMoeBps === null) return "unknown";
  if (relativeMoeBps <= 1_500) return "indexable";
  if (relativeMoeBps <= 3_000) return "tool-only";
  return "unknown";
}

/** Median of transaction prices in cents; null when empty. */
export function medianCents(values: number[]): number | null {
  const usable = values.filter((value) => value > 0);
  return usable.length === 0 ? null : median(usable);
}

/**
 * Allegheny County MUNIDESC to Census place name. Pittsburgh wards
 * aggregate to Pittsburgh; borough suffixes drop. Ambiguous township
 * names that collide with a same-name borough elsewhere in PA
 * (Indiana) return null rather than a silent wrong match.
 */
export function alleghenyPlaceName(munidesc: string): string | null {
  const name = munidesc.trim();
  if (name.includes("PITTSBURGH")) return "Pittsburgh";
  if (name === "Indiana") return null;
  return name
    .replace(/ Boro$/, "")
    .replace(/^Mt\./, "Mount")
    .replace(/St\./g, "Saint");
}

/**
 * Redfin Data Center track (#131, Jan 2, 2027).
 *
 * Legal gate, recorded before any download: Redfin Data Center
 * downloads are free for NON-COMMERCIAL use only, with attribution
 * to Redfin. Culdei currently has no ads, affiliate links, paid
 * placements, or other monetization, and this track is internal
 * validation only: aggregates are stored, raw rows are never
 * persisted or redistributed, and no Redfin figure is displayed,
 * blended into the model, or used for an accuracy claim. If
 * monetization ever starts, this track must be removed (evidence
 * file, script, and summaries) unless Redfin gives written
 * commercial permission first. Outbound Redfin links stay excluded
 * under the settled link matrix; attribution here is text only.
 */
export const REDFIN_ATTRIBUTION =
  "Source: Redfin Data Center (non-commercial use, with attribution to Redfin). Aggregates are Culdei calculations.";
export const REDFIN_LEGAL_GATE =
  "Non-commercial internal validation only, with attribution. " +
  "If monetization ever starts, remove this track or get written " +
  "Redfin commercial permission first. No raw redistribution, " +
  "no display, no blending, no accuracy claim.";

export interface RedfinMedianRow {
  /** "City" or "County" as published. */
  regionType: string;
  /** e.g. "Phoenix, AZ" or "Maricopa County, AZ". */
  regionName: string;
  periodBegin: string;
  periodEnd: string;
  /** Homes sold behind the median; null when Redfin reports NA. */
  homesSold: number | null;
  /** Median sale price, integer cents; null when NA. */
  medianSalePriceCents: number | null;
  lastUpdated: string;
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i] as string;
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      fields.push(field);
      field = "";
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields;
}

function redfinNumber(value: string | undefined): number | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "NA") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Parse Redfin Data Center housing-market CSV text (quoted fields,
 * NA for missing). Only the allowlisted aggregate columns are read:
 * period, region, homes sold, median sale price. Seasonally
 * adjusted rows are dropped because their median sale price is
 * not published (NSA only). Malformed/short rows are skipped,
 * never guessed.
 */
export function parseRedfinMedianCsv(text: string): RedfinMedianRow[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) return [];
  const parseLine = createRedfinMedianParser(lines[0] as string);
  return lines
    .slice(1)
    .map((line) => parseLine(line))
    .filter((row): row is RedfinMedianRow => row !== null);
}

/**
 * Streaming variant for the multi-hundred-MB bulk files: build the
 * parser from the header line once, then feed lines one at a time
 * so raw rows are never held or persisted whole.
 */
export function createRedfinMedianParser(
  headerLine: string,
): (line: string) => RedfinMedianRow | null {
  const header = parseCsvLine(headerLine).map((name) =>
    name.trim().toUpperCase(),
  );
  const column = (name: string) => header.indexOf(name);
  const idx = {
    lastUpdated: column("LAST UPDATED"),
    periodBegin: column("PERIOD BEGIN"),
    periodEnd: column("PERIOD END"),
    regionType: column("REGION TYPE"),
    regionName: column("REGION NAME"),
    adjusted: column("IS SEASONALLY ADJUSTED"),
    homesSold: column("HOMES SOLD"),
    median: column("MEDIAN SALE PRICE NSA ($)"),
  };
  if (
    idx.periodEnd < 0 ||
    idx.regionName < 0 ||
    idx.homesSold < 0 ||
    idx.median < 0
  ) {
    throw new Error("Redfin CSV is missing required aggregate columns.");
  }
  return (line: string) => {
    if (!line.trim()) return null;
    const fields = parseCsvLine(line);
    if (fields.length < header.length) return null;
    if (
      idx.adjusted >= 0 &&
      (fields[idx.adjusted] ?? "").trim().toLowerCase() === "true"
    ) {
      return null;
    }
    const medianDollars = redfinNumber(fields[idx.median]);
    return {
      regionType: (fields[idx.regionType] ?? "").trim(),
      regionName: (fields[idx.regionName] ?? "").trim(),
      periodBegin: (fields[idx.periodBegin] ?? "").trim(),
      periodEnd: (fields[idx.periodEnd] ?? "").trim(),
      homesSold: redfinNumber(fields[idx.homesSold]),
      medianSalePriceCents:
        medianDollars === null ? null : Math.round(medianDollars * 100),
      lastUpdated: (fields[idx.lastUpdated] ?? "").trim(),
    };
  };
}

/**
 * Match key for a Redfin region against pool places/counties:
 * "Phoenix, AZ" -> "phoenix|AZ"; county suffixes drop so
 * "Maricopa County, AZ" matches the pool county record name.
 * Ambiguity is the caller's problem: duplicate keys must be
 * excluded, never silently picked.
 */
export function redfinRegionKey(regionName: string): string | null {
  const match = regionName.trim().match(/^(.+),\s*([A-Z]{2})$/);
  if (!match) return null;
  const name = (match[1] as string)
    .replace(/\s+(County|Parish|Borough|Census Area|Municipality)$/i, "")
    .trim()
    .toLowerCase();
  return name ? `${name}|${match[2]}` : null;
}
