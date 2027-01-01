/**
 * Real ACS + FHFA source snapshot: parsers, CV gate, and backtest.
 *
 * This is the first slice that touches originator data. It is
 * deliberately non-displayed: it parses the public bulk files, joins
 * the six sample seed places to their county index, and backtests the
 * modelled-price method on non-overlapping ACS vintages. Nothing here
 * feeds `places.ts` or any API response; the runtime keeps serving
 * the labeled sample seeds until the method blockers in
 * `docs/backend/source-snapshot.md` are ratified.
 *
 * Sources (free, no account, no key):
 * - ACS 5-year table B25077 (median value, owner-occupied units) from
 *   the Census table-based summary file, pipe-delimited `.dat`.
 * - FHFA annual county HPI (all-transactions, developmental) from the
 *   county workbook, extracted offline to the CSV shape parsed here.
 *   The workbook conversion stays a manual offline step in this
 *   slice; no spreadsheet dependency is added to the runtime.
 */
import {
  evaluateEligibility,
  MOE_INDEXABLE_MAX_BPS,
  MOE_TOOL_ONLY_MAX_BPS,
  modeledPriceCents,
  type EligibilityStatus,
} from "./eligibility";
import type { LicenseRecord } from "./ingestion";

/** Census table for median home value; E001 estimate, M001 90% MOE. */
export const ACS_MEDIAN_VALUE_TABLE = "B25077";
export const ACS_DAT_HEADER = "GEO_ID|B25077_E001|B25077_M001";

/**
 * ACS annotation sentinels in the summary file. A negative estimate
 * means the value was suppressed or could not be computed; a negative
 * MOE means the margin could not be computed or is not applicable.
 * The top-coded estimate is a floor ("$2,000,000 or more"), not a
 * median, so it can never enter a modelled price.
 */
export const ACS_TOP_CODED_ESTIMATE_DOLLARS = 2_000_001;

export const ACS_LICENSE: LicenseRecord = {
  sourceId: "census-acs",
  licenseName: "Public domain (U.S. federal work, 17 U.S.C. 105)",
  licenseUrl: "https://www.census.gov/programs-surveys/acs",
  allowsStorage: true,
  allowsDisplay: true,
  attributionRequired: true,
  attributionText:
    "Source: U.S. Census Bureau, American Community Survey 5-year " +
    "estimates, table B25077. Modeled values are derived by Culdei " +
    "and are not endorsed or certified by the Census Bureau.",
  reviewedAt: "2026-12-31",
};

export const FHFA_LICENSE: LicenseRecord = {
  sourceId: "fhfa-hpi-county",
  licenseName:
    "Public domain (U.S. federal work); FHFA HPI trademarks reserved",
  licenseUrl: "https://www.fhfa.gov/faqs/hpi",
  allowsStorage: true,
  allowsDisplay: true,
  attributionRequired: true,
  attributionText:
    "Source: FHFA House Price Index (annual county, all-transactions, " +
    "developmental, not seasonally adjusted). This product uses FHFA " +
    "data but is neither endorsed nor certified by FHFA.",
  reviewedAt: "2026-12-31",
};

export interface AcsMedianRow {
  /** Seven-digit Census place GEOID, e.g. "3429220" for Hamburg, NJ. */
  geoid: string;
  estimateCents: number;
  /** 90% margin of error; null when Census could not publish one. */
  marginOfErrorCents: number | null;
}

export type SourceParseIssueCode =
  | "bad-header"
  | "invalid-geoid"
  | "malformed-row"
  | "duplicate-geoid"
  | "missing-geoid"
  | "suppressed-estimate"
  | "top-coded-estimate"
  | "missing-margin-of-error"
  | "duplicate-county-year"
  | "invalid-county-row"
  | "missing-hpi";

export interface SourceParseIssue {
  code: SourceParseIssueCode;
  message: string;
  geoid?: string;
}

export interface AcsParseResult {
  rows: AcsMedianRow[];
  issues: SourceParseIssue[];
}

const PLACE_GEOID = /^\d{7}$/;

/**
 * Parses the ACS table-based summary file for the wanted place
 * GEOIDs only. The national file carries every geography; filtering
 * first keeps suppressed tracts and block groups from flooding the
 * issue list, while a wanted place that is missing, suppressed, or
 * top-coded is always reported. Rows come back in wanted order so
 * the snapshot hash is deterministic.
 */
export function parseAcsMedianValueDat(
  text: string,
  wantedGeoids: readonly string[],
): AcsParseResult {
  const issues: SourceParseIssue[] = [];
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== ACS_DAT_HEADER) {
    return {
      rows: [],
      issues: [
        {
          code: "bad-header",
          message: `Expected ACS header "${ACS_DAT_HEADER}".`,
        },
      ],
    };
  }

  const wanted = new Map<string, string>();
  for (const geoid of wantedGeoids) {
    if (!PLACE_GEOID.test(geoid)) {
      issues.push({
        code: "invalid-geoid",
        message: `Place GEOID must be seven digits: ${geoid}`,
        geoid,
      });
    } else if (!wanted.has(geoid)) {
      wanted.set(geoid, `1600000US${geoid}`);
    }
  }
  const wantedGeoIds = new Map(
    [...wanted.entries()].map(([geoid, geoId]) => [geoId, geoid]),
  );

  const found = new Map<string, AcsMedianRow>();
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const fields = line.split("|");
    const geoid = fields[0] ? wantedGeoIds.get(fields[0]) : undefined;
    if (geoid === undefined) continue;
    if (found.has(geoid)) {
      issues.push({
        code: "duplicate-geoid",
        message: `Duplicate ACS row for place ${geoid}; first row kept.`,
        geoid,
      });
      continue;
    }
    if (fields.length !== 3) {
      issues.push({
        code: "malformed-row",
        message: `ACS row for place ${geoid} must have three fields.`,
        geoid,
      });
      continue;
    }
    const estimateDollars = Number(fields[1]);
    const moeDollars = Number(fields[2]);
    if (!Number.isInteger(estimateDollars) || !Number.isInteger(moeDollars)) {
      issues.push({
        code: "malformed-row",
        message: `ACS row for place ${geoid} has non-integer values.`,
        geoid,
      });
      continue;
    }
    if (estimateDollars <= 0) {
      issues.push({
        code: "suppressed-estimate",
        message: `ACS estimate for place ${geoid} is suppressed.`,
        geoid,
      });
      continue;
    }
    if (estimateDollars >= ACS_TOP_CODED_ESTIMATE_DOLLARS) {
      issues.push({
        code: "top-coded-estimate",
        message: `ACS estimate for place ${geoid} is top-coded, not a median.`,
        geoid,
      });
      continue;
    }
    let marginOfErrorCents: number | null = null;
    if (moeDollars < 0) {
      issues.push({
        code: "missing-margin-of-error",
        message: `ACS margin of error for place ${geoid} is not published.`,
        geoid,
      });
    } else {
      marginOfErrorCents = moeDollars * 100;
    }
    found.set(geoid, {
      geoid,
      estimateCents: estimateDollars * 100,
      marginOfErrorCents,
    });
  }

  const rows: AcsMedianRow[] = [];
  for (const geoid of wanted.keys()) {
    const row = found.get(geoid);
    if (row) {
      rows.push(row);
    } else if (
      !issues.some(
        (issue) =>
          issue.geoid === geoid &&
          (issue.code === "suppressed-estimate" ||
            issue.code === "top-coded-estimate" ||
            issue.code === "malformed-row"),
      )
    ) {
      issues.push({
        code: "missing-geoid",
        message: `No ACS place row found for ${geoid}.`,
        geoid,
      });
    }
  }
  return { rows, issues };
}

export interface FhfaCountyRow {
  state: string;
  county: string;
  /** Five-digit county FIPS, zero-padded. */
  countyFips: string;
  year: number;
  /** Published annual change in basis points; null when not reported. */
  annualChangeBps: number | null;
  /** Index points (native base year); a change measure, not money. */
  hpi: number;
  hpi1990Base: number | null;
  hpi2000Base: number | null;
}

export const FHFA_COUNTY_CSV_HEADER =
  "State,County,FIPS code,Year,Annual Change (%),HPI," +
  "HPI with 1990 base,HPI with 2000 base";

export interface FhfaParseResult {
  rows: FhfaCountyRow[];
  issues: SourceParseIssue[];
}

/** Minimal CSV field split: quoted fields and doubled quotes only. */
function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        field += '"';
        index += 1;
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

function parseIndexValue(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === ".") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/**
 * Parses the FHFA annual county workbook sheet after offline
 * extraction to CSV. FHFA reports a missing index as "."; that row
 * is excluded with an issue instead of being substituted from a
 * neighboring county or year. Rows sort by county then year so the
 * snapshot hash does not depend on extraction order.
 */
export function parseFhfaCountyCsv(text: string): FhfaParseResult {
  const issues: SourceParseIssue[] = [];
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines[0]?.trim() !== FHFA_COUNTY_CSV_HEADER) {
    return {
      rows: [],
      issues: [
        {
          code: "bad-header",
          message: `Expected FHFA header "${FHFA_COUNTY_CSV_HEADER}".`,
        },
      ],
    };
  }

  const seen = new Set<string>();
  const rows: FhfaCountyRow[] = [];
  for (const line of lines.slice(1)) {
    const fields = splitCsvLine(line);
    if (fields.length !== 8) {
      issues.push({
        code: "invalid-county-row",
        message: `FHFA row must have eight fields: ${line}`,
      });
      continue;
    }
    const [
      state,
      county,
      fipsRaw,
      yearRaw,
      changeRaw,
      hpiRaw,
      base1990Raw,
      base2000Raw,
    ] = fields as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const countyFips = fipsRaw.trim().padStart(5, "0");
    const year = Number(yearRaw);
    if (
      !/^[A-Z]{2}$/.test(state.trim()) ||
      !county.trim() ||
      !/^\d{5}$/.test(countyFips) ||
      !Number.isInteger(year) ||
      year < 1975 ||
      year > 2100
    ) {
      issues.push({
        code: "invalid-county-row",
        message: `FHFA row has an invalid state, county, FIPS, or year: ${line}`,
      });
      continue;
    }
    const key = `${countyFips}-${year}`;
    if (seen.has(key)) {
      issues.push({
        code: "duplicate-county-year",
        message: `Duplicate FHFA row for county ${countyFips} year ${year}; first row kept.`,
      });
      continue;
    }
    seen.add(key);
    const hpi = parseIndexValue(hpiRaw);
    if (hpi === null || hpi <= 0) {
      issues.push({
        code: "missing-hpi",
        message: `FHFA index missing for county ${countyFips} year ${year}.`,
      });
      continue;
    }
    const annualChange = parseIndexValue(changeRaw);
    rows.push({
      state: state.trim(),
      county: county.trim(),
      countyFips,
      year,
      annualChangeBps:
        annualChange === null ? null : Math.round(annualChange * 100),
      hpi,
      hpi1990Base: parseIndexValue(base1990Raw),
      hpi2000Base: parseIndexValue(base2000Raw),
    });
  }

  rows.sort((a, b) =>
    a.countyFips === b.countyFips
      ? a.year - b.year
      : a.countyFips < b.countyFips
        ? -1
        : 1,
  );
  return { rows, issues };
}

/**
 * Coefficient of variation in basis points:
 * CV = (MOE90 / 1.645) / estimate. Ratified Jan 1, 2027 (#123,
 * 45-place evidence in `data/launch-evidence-snapshot.json`): CV is
 * a recorded diagnostic only, not a gate. The single uncertainty
 * gate is the relative MOE (MOE / estimate) in `eligibility.ts`,
 * which is stricter at the same numeric thresholds and matches the
 * displayed range, which propagates the MOE itself. The CV bands
 * below stay for the golden seed snapshot and diagnostics; their
 * labels must not be read as publish permission.
 */
export const CV_PUBLISH_MAX_BPS = 1_500;
export const CV_TOOL_ONLY_MAX_BPS = 3_000;

export function coefficientOfVariationBps(
  estimateCents: number,
  marginOfErrorCents: number | null,
): number | null {
  if (
    !Number.isInteger(estimateCents) ||
    estimateCents <= 0 ||
    marginOfErrorCents === null ||
    !Number.isInteger(marginOfErrorCents) ||
    marginOfErrorCents < 0
  ) {
    return null;
  }
  return Math.round((marginOfErrorCents * 10_000) / (1.645 * estimateCents));
}

export type CvBand = "publish-eligible" | "tool-only" | "excluded";

/** Missing MOE is excluded, never treated as zero uncertainty. */
export function cvBand(cvBps: number | null): CvBand {
  if (cvBps === null || cvBps > CV_TOOL_ONLY_MAX_BPS) return "excluded";
  return cvBps <= CV_PUBLISH_MAX_BPS ? "publish-eligible" : "tool-only";
}

/**
 * Relative margin of error in basis points: MOE90 / estimate. This
 * is the ratified uncertainty gate (Jan 1, 2027, #123): at the
 * 15%/30% thresholds it is stricter than the CV diagnostic by the
 * 1.645 factor, and it is the same quantity the displayed range
 * propagates, so the gate and the range cannot disagree.
 */
export function relativeMarginOfErrorBps(
  estimateCents: number,
  marginOfErrorCents: number | null,
): number | null {
  if (
    !Number.isInteger(estimateCents) ||
    estimateCents <= 0 ||
    marginOfErrorCents === null ||
    !Number.isInteger(marginOfErrorCents) ||
    marginOfErrorCents < 0
  ) {
    return null;
  }
  return Math.round((marginOfErrorCents * 10_000) / estimateCents);
}

export type RelativeMoeBand = "indexable" | "tool-only" | "ineligible";

/** Missing MOE is ineligible, never treated as zero uncertainty. */
export function relativeMoeBand(
  relativeMoeBps: number | null,
): RelativeMoeBand {
  if (relativeMoeBps === null || relativeMoeBps > MOE_TOOL_ONLY_MAX_BPS) {
    return "ineligible";
  }
  return relativeMoeBps <= MOE_INDEXABLE_MAX_BPS ? "indexable" : "tool-only";
}

export interface SnapshotPlace {
  placeId: string;
  geoid: string;
  /**
   * The single county whose FHFA index trends this place. Null when
   * the place spans counties: picking one silently would misstate
   * the trend, so the place is blocked until a weighted index or an
   * explicit exclusion is ratified.
   */
  countyFips: string | null;
  countyBlocker: string | null;
}

export type BacktestBlocker =
  | "multi-county-place"
  | "missing-acs-base"
  | "missing-acs-validation"
  | "missing-fhfa-year";

export interface PlaceBacktest {
  placeId: string;
  status: "backtested" | "blocked";
  blockers: BacktestBlocker[];
  /** CV of the validation-vintage ACS estimate, in basis points. */
  cvBps: number | null;
  cvBand: CvBand;
  /** Eligibility of the backtest observation, validation included. */
  eligibilityStatus: EligibilityStatus | null;
  /** Base ACS median trended to the validation midpoint. */
  backtestPredictedCents: number | null;
  /** Signed error vs the validation ACS median, in basis points. */
  backtestSignedErrorBps: number | null;
  /**
   * Validation ACS median trended to the current HPI year. Recorded
   * for method review only; never displayed by this slice.
   */
  modeledCurrentCents: number | null;
}

export interface BacktestInput {
  place: SnapshotPlace;
  acsBase: AcsMedianRow | undefined;
  acsValidation: AcsMedianRow | undefined;
  fhfaRows: readonly FhfaCountyRow[];
  /** Midpoint year of the base ACS period, e.g. 2017 for 2015-2019. */
  baseMidpointYear: number;
  /** Midpoint year of the validation ACS period, e.g. 2022. */
  validationMidpointYear: number;
  /** Latest FHFA year used for the non-displayed current model. */
  currentYear: number;
}

/**
 * Backtests one place: trend the base ACS median by county HPI
 * growth between period midpoints and compare with the later,
 * non-overlapping ACS median. The validation median is a survey
 * estimate, not a sale price, so the error is a method check, not
 * an accuracy claim.
 *
 * Vintage note (the inconsistency recorded in #123): `cvBps` here
 * describes the validation (current) vintage, while
 * `eligibilityStatus` evaluates the backtest observation, so its
 * relative-MOE gate uses the base vintage. Comparing those two
 * fields directly mixes vintages. Any display-gate decision must
 * compare CV and relative MOE on the same (current) vintage, as
 * `data/launch-evidence-snapshot.json` does per place.
 */
export function buildPlaceBacktest(input: BacktestInput): PlaceBacktest {
  const { place, acsBase, acsValidation } = input;
  const blockers: BacktestBlocker[] = [];
  if (place.countyFips === null) blockers.push("multi-county-place");
  if (!acsBase) blockers.push("missing-acs-base");
  if (!acsValidation) blockers.push("missing-acs-validation");

  const cvBps = acsValidation
    ? coefficientOfVariationBps(
        acsValidation.estimateCents,
        acsValidation.marginOfErrorCents,
      )
    : null;

  const hpiAt = (year: number): number | null =>
    input.fhfaRows.find(
      (row) => row.countyFips === place.countyFips && row.year === year,
    )?.hpi ?? null;
  const hpiBase = place.countyFips ? hpiAt(input.baseMidpointYear) : null;
  const hpiValidation = place.countyFips
    ? hpiAt(input.validationMidpointYear)
    : null;
  const hpiCurrent = place.countyFips ? hpiAt(input.currentYear) : null;
  if (
    place.countyFips !== null &&
    (hpiBase === null || hpiValidation === null || hpiCurrent === null)
  ) {
    blockers.push("missing-fhfa-year");
  }

  if (
    blockers.length > 0 ||
    !acsBase ||
    !acsValidation ||
    hpiBase === null ||
    hpiValidation === null ||
    hpiCurrent === null
  ) {
    return {
      placeId: place.placeId,
      status: "blocked",
      blockers,
      cvBps,
      cvBand: cvBand(cvBps),
      eligibilityStatus: null,
      backtestPredictedCents: null,
      backtestSignedErrorBps: null,
      modeledCurrentCents: null,
    };
  }

  const predicted = modeledPriceCents(
    acsBase.estimateCents,
    hpiBase,
    hpiValidation,
  );
  const eligibility = evaluateEligibility({
    placeId: place.placeId,
    geography: "place",
    acsMedianCents: acsBase.estimateCents,
    marginOfErrorCents: acsBase.marginOfErrorCents,
    fhfaIndexAtAcs: hpiBase,
    fhfaIndexCurrent: hpiValidation,
    validationMedianCents: acsValidation.estimateCents,
  });

  return {
    placeId: place.placeId,
    status: "backtested",
    blockers,
    cvBps,
    cvBand: cvBand(cvBps),
    eligibilityStatus: eligibility.status,
    backtestPredictedCents: predicted,
    backtestSignedErrorBps:
      predicted === null
        ? null
        : Math.round(
            ((predicted - acsValidation.estimateCents) * 10_000) /
              acsValidation.estimateCents,
          ),
    modeledCurrentCents: modeledPriceCents(
      acsValidation.estimateCents,
      hpiValidation,
      hpiCurrent,
    ),
  };
}

/**
 * Multi-county weighted index and dollar-year period-average anchor
 * (ratified Jan 1, 2027, #123 slice 2; non-displayed evidence only).
 *
 * Weighting basis: owner-occupied housing units in each
 * place-county part (ACS table B25003, summary level 155), because
 * B25077's median is over owner-occupied units; population would
 * weight renters and children who are not in that universe, and a
 * value weight would need the suppressed part medians. Backtests
 * use base-vintage weights (no look-ahead; the weights describe the
 * same population as the base median); a current estimate uses
 * current-vintage weights for the same reason. A county set that
 * changes between vintages (Houston added Waller County) is
 * handled by construction: each vintage's parts and weights are
 * used only for that vintage's trend, and a part present in only
 * one vintage contributes only there.
 */
export interface CountyPartInput {
  countyFips: string;
  /** Owner-occupied units in the part; null when no weight row. */
  ownerOccupiedUnits: number | null;
  hpiFrom: number | null;
  hpiTo: number | null;
}

export type WeightedGrowthBlocker =
  | "missing-part-weight"
  | "invalid-part-weight"
  | "missing-part-hpi"
  | "zero-total-weight";

/**
 * A part with positive weight but missing HPI may be dropped, with
 * weights renormalized over the rest, only when the cumulative
 * dropped share is at most this many basis points of total weight.
 * Above it the place stays blocked: dropping a material part would
 * silently reassign its homes to other counties' trends. The
 * dropped share is always recorded, never hidden.
 */
export const MISSING_HPI_DROP_MAX_SHARE_BPS = 100;

export interface WeightedGrowth {
  /** Weighted HPI ratio in basis points (10000 = no growth). */
  growthBps: number | null;
  blockers: WeightedGrowthBlocker[];
  /** Share of total weight dropped for missing HPI, in bps. */
  droppedShareBps: number;
  includedCountyFips: string[];
  /** Parts with exactly zero owner-occupied units; no contribution. */
  zeroWeightCountyFips: string[];
  largestCountyFips: string | null;
  /** Sensitivity: growth using only the largest-weight part. */
  largestOnlyGrowthBps: number | null;
  /** Sensitivity: unweighted mean growth over positive-weight parts. */
  unweightedGrowthBps: number | null;
}

export function weightedCountyGrowth(
  parts: readonly CountyPartInput[],
): WeightedGrowth {
  const blockers: WeightedGrowthBlocker[] = [];
  const zeroWeightCountyFips: string[] = [];
  let totalWeight = 0;
  for (const part of parts) {
    if (part.ownerOccupiedUnits === null) {
      if (!blockers.includes("missing-part-weight")) {
        blockers.push("missing-part-weight");
      }
    } else if (
      !Number.isInteger(part.ownerOccupiedUnits) ||
      part.ownerOccupiedUnits < 0
    ) {
      if (!blockers.includes("invalid-part-weight")) {
        blockers.push("invalid-part-weight");
      }
    } else {
      totalWeight += part.ownerOccupiedUnits;
      if (part.ownerOccupiedUnits === 0) {
        zeroWeightCountyFips.push(part.countyFips);
      }
    }
  }
  const empty: WeightedGrowth = {
    growthBps: null,
    blockers,
    droppedShareBps: 0,
    includedCountyFips: [],
    zeroWeightCountyFips,
    largestCountyFips: null,
    largestOnlyGrowthBps: null,
    unweightedGrowthBps: null,
  };
  if (blockers.length > 0) return empty;
  if (totalWeight <= 0) {
    return { ...empty, blockers: ["zero-total-weight"] };
  }

  const positive = parts.filter((part) => (part.ownerOccupiedUnits ?? 0) > 0);
  const usable = positive.filter(
    (part) =>
      part.hpiFrom !== null &&
      part.hpiTo !== null &&
      part.hpiFrom > 0 &&
      part.hpiTo > 0,
  );
  const droppedWeight = positive
    .filter((part) => !usable.includes(part))
    .reduce((sum, part) => sum + (part.ownerOccupiedUnits ?? 0), 0);
  const droppedShareBps = Math.round((droppedWeight * 10_000) / totalWeight);
  if (droppedWeight > 0 && droppedShareBps > MISSING_HPI_DROP_MAX_SHARE_BPS) {
    return { ...empty, blockers: ["missing-part-hpi"], droppedShareBps };
  }
  if (usable.length === 0) {
    return { ...empty, blockers: ["missing-part-hpi"], droppedShareBps };
  }

  const includedWeight = usable.reduce(
    (sum, part) => sum + (part.ownerOccupiedUnits ?? 0),
    0,
  );
  const weightedRatio =
    usable.reduce(
      (sum, part) =>
        sum +
        (part.ownerOccupiedUnits ?? 0) *
          ((part.hpiTo ?? 0) / (part.hpiFrom ?? 1)),
      0,
    ) / includedWeight;
  const largest = usable.reduce((best, part) =>
    (part.ownerOccupiedUnits ?? 0) > (best.ownerOccupiedUnits ?? 0)
      ? part
      : best,
  );
  const unweightedRatio =
    usable.reduce(
      (sum, part) => sum + (part.hpiTo ?? 0) / (part.hpiFrom ?? 1),
      0,
    ) / usable.length;
  return {
    growthBps: Math.round(weightedRatio * 10_000),
    blockers: [],
    droppedShareBps,
    includedCountyFips: usable.map((part) => part.countyFips),
    zeroWeightCountyFips,
    largestCountyFips: largest.countyFips,
    largestOnlyGrowthBps: Math.round(
      ((largest.hpiTo ?? 0) / (largest.hpiFrom ?? 1)) * 10_000,
    ),
    unweightedGrowthBps: Math.round(unweightedRatio * 10_000),
  };
}

/** Applies a growth ratio in basis points to integer cents. */
export function applyGrowthBps(
  cents: number,
  growthBps: number | null,
): number | null {
  if (!Number.isInteger(cents) || cents <= 0 || growthBps === null) {
    return null;
  }
  if (!Number.isInteger(growthBps) || growthBps <= 0) return null;
  return Math.round((cents * growthBps) / 10_000);
}

/** Signed error of a prediction against an actual, in basis points. */
export function signedErrorBps(
  predictedCents: number | null,
  actualCents: number,
): number | null {
  if (predictedCents === null || actualCents <= 0) return null;
  return Math.round(((predictedCents - actualCents) * 10_000) / actualCents);
}

/**
 * Dollar-year period-average level for one ACS 5-year vintage.
 *
 * What ACS dollars mean (Census Bureau, "Home Value Estimates in
 * Current Dollars", user note 2023-07,
 * https://www.census.gov/programs-surveys/acs/technical-documentation/user-notes/2023-07.html
 * and the multiyear dollar FAQ,
 * https://www.census.gov/help/topics/faq.are-dollar-estimates-adjusted-in-acs-multiyear-tables.html):
 * starting with the 2022 releases, reported home values in a
 * 5-year estimate are inflation-adjusted with R-CPI-U-RS annual
 * averages to the final period year, so 2020-2024 B25077 is in
 * 2024 dollars. The 2015-2019 vintage predates that change: its
 * pooled reported values are unadjusted nominal dollars. In both
 * vintages the estimate is a period estimate over five pooled
 * years, so the final year is a unit of account, not the date of
 * the price level, and the midpoint ignores the CPI conversion.
 * The principled anchor is therefore the period average below:
 * the mean over the five years of each year's HPI level, scaled
 * by CPI(final)/CPI(year) only for vintages Census adjusted.
 * Trending between vintages is the ratio of their period levels;
 * trending a CPI-adjusted vintage to a current year is
 * HPI(current) over its period level. Approximations, disclosed:
 * the pooled median is treated as the mean of annual levels, and
 * each survey year carries equal weight.
 */
export interface PeriodPartInput {
  countyFips: string;
  ownerOccupiedUnits: number | null;
  /** Annual HPI levels for the five period years, in year order. */
  annualHpi: readonly (number | null)[];
}

export interface PeriodLevel {
  /** Weighted period-average HPI level; null when blocked. */
  level: number | null;
  blockers: WeightedGrowthBlocker[];
  droppedShareBps: number;
  zeroWeightCountyFips: string[];
}

/**
 * cpiFactors[i] multiplies year i's HPI level: CPI(final)/CPI(year)
 * for a Census-adjusted vintage, or all ones for an unadjusted
 * vintage. Missing-HPI parts follow the same drop rule as
 * weightedCountyGrowth.
 */
export function periodAverageLevel(
  parts: readonly PeriodPartInput[],
  cpiFactors: readonly number[],
): PeriodLevel {
  const asGrowthParts: CountyPartInput[] = parts.map((part) => ({
    countyFips: part.countyFips,
    ownerOccupiedUnits: part.ownerOccupiedUnits,
    hpiFrom:
      part.annualHpi.length === cpiFactors.length &&
      part.annualHpi.every((value) => value !== null && value > 0)
        ? 1
        : null,
    hpiTo: 1,
  }));
  const gate = weightedCountyGrowth(asGrowthParts);
  if (gate.growthBps === null) {
    return {
      level: null,
      blockers: gate.blockers,
      droppedShareBps: gate.droppedShareBps,
      zeroWeightCountyFips: gate.zeroWeightCountyFips,
    };
  }
  const included = new Set(gate.includedCountyFips);
  let weightedSum = 0;
  let includedWeight = 0;
  for (const part of parts) {
    const weight = part.ownerOccupiedUnits ?? 0;
    if (weight <= 0 || !included.has(part.countyFips)) continue;
    const annualMean =
      part.annualHpi.reduce(
        (sum: number, value, index) =>
          sum + (value ?? 0) * (cpiFactors[index] ?? 1),
        0,
      ) / cpiFactors.length;
    weightedSum += weight * annualMean;
    includedWeight += weight;
  }
  return {
    level: includedWeight > 0 ? weightedSum / includedWeight : null,
    blockers: [],
    droppedShareBps: gate.droppedShareBps,
    zeroWeightCountyFips: gate.zeroWeightCountyFips,
  };
}

/** Ratio of two period levels (or a current HPI over a level), in bps. */
export function levelRatioBps(
  numerator: number | null,
  denominator: number | null,
): number | null {
  if (
    numerator === null ||
    denominator === null ||
    numerator <= 0 ||
    denominator <= 0
  ) {
    return null;
  }
  return Math.round((numerator / denominator) * 10_000);
}
