/**
 * Builds data/launch-evidence-snapshot.json: the non-displayed
 * ACS/FHFA evidence snapshot for the 44 launch candidates plus
 * Hamburg (#123). Nothing it writes is displayed; runtime keeps
 * serving the labeled sample seeds in server/utils/places.ts.
 *
 * Sources are free public files, no account or key:
 * - Census 2024 Gazetteer place file (name -> GEOID resolution)
 * - ACS 5-year B25077 table-based summary files, 2015-2019 and
 *   2020-2024 (place medians; summary level 155 place-county parts
 *   enumerate each place's counties, so multi-county places are
 *   detected from the source, never assigned one county)
 * - ACS 5-year B25003 (tenure) summary files, both vintages:
 *   summary level 155 owner-occupied units per place-county part,
 *   the ratified multi-county weighting basis (#123 slice 2)
 * - BLS R-CPI-U-RS annual averages 2015-2024, transcribed below:
 *   direct download from bls.gov returned Access Denied on
 *   2027-01-01, so the ten values are recorded constants with
 *   their origin URL and a content hash, never silently fetched
 * - FHFA annual county HPI workbook (converted to the CSV shape
 *   parseFhfaCountyCsv expects, using only Node's zlib)
 *
 * Raw downloads are cached outside the repo and never committed;
 * the snapshot records origin URLs, SHA-256, and row counts.
 *
 * Run from the repo root:
 *   npx tsc scripts/build-launch-evidence.ts --outDir /tmp/culdei-evidence-build \
 *     --module commonjs --target es2022 --moduleResolution node \
 *     --esModuleInterop --skipLibCheck
 *   node /tmp/culdei-evidence-build/scripts/build-launch-evidence.js [cacheDir]
 *
 * cacheDir defaults to /tmp/culdei-evidence-cache. A file already
 * in the cache is reused as-is; its hash is recorded either way,
 * so a stale cache cannot pass silently.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { hashSnapshotRows } from "../server/utils/ingestion";
import { evaluateEligibility } from "../server/utils/eligibility";
import {
  ACS_LICENSE,
  applyGrowthBps,
  buildPlaceBacktest,
  coefficientOfVariationBps,
  cvBand,
  FHFA_LICENSE,
  levelRatioBps,
  parseAcsMedianValueDat,
  parseFhfaCountyCsv,
  periodAverageLevel,
  relativeMarginOfErrorBps,
  relativeMoeBand,
  signedErrorBps,
  weightedCountyGrowth,
  type AcsMedianRow,
  type CountyPartInput,
  type FhfaCountyRow,
  type PeriodPartInput,
} from "../server/utils/source-snapshot";

const ORIGINS = {
  acsBase: {
    file: "acsdt5y2019-b25077.dat",
    url: "https://www2.census.gov/programs-surveys/acs/summary_file/2019/prototype/5YRData/acsdt5y2019-b25077.dat",
    vintage: "ACS 2015-2019 5-year estimates, table B25077",
    snapshotId: "acs-b25077-2015-2019-launch-evidence",
  },
  acsValidation: {
    file: "acsdt5y2024-b25077.dat",
    url: "https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/acsdt5y2024-b25077.dat",
    vintage: "ACS 2020-2024 5-year estimates, table B25077",
    snapshotId: "acs-b25077-2020-2024-launch-evidence",
  },
  acsBaseTenure: {
    file: "acsdt5y2019-b25003.dat",
    url: "https://www2.census.gov/programs-surveys/acs/summary_file/2019/prototype/5YRData/acsdt5y2019-b25003.dat",
    vintage: "ACS 2015-2019 5-year estimates, table B25003 (tenure)",
    snapshotId: "acs-b25003-2015-2019-launch-evidence",
  },
  acsValidationTenure: {
    file: "acsdt5y2024-b25003.dat",
    url: "https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/acsdt5y2024-b25003.dat",
    vintage: "ACS 2020-2024 5-year estimates, table B25003 (tenure)",
    snapshotId: "acs-b25003-2020-2024-launch-evidence",
  },
  gazetteer: {
    file: "2024_Gaz_place_national.zip",
    url: "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_place_national.zip",
    vintage: "Census 2024 Gazetteer, place national file",
    snapshotId: "census-gazetteer-place-2024-launch-evidence",
  },
  fhfa: {
    file: "hpi_at_county.xlsx",
    url: "https://www.fhfa.gov/hpi/download/annual/hpi_at_county.xlsx",
    vintage:
      "FHFA annual county HPI, all-transactions, developmental, not " +
      "seasonally adjusted; workbook last updated March 31, 2026; " +
      "years through 2025",
    snapshotId: "fhfa-hpi-county-annual-2026-03-31-launch-evidence",
  },
} as const;

const GAZETTEER_LICENSE = {
  sourceId: "census-gazetteer",
  licenseName: "Public domain (U.S. federal work, 17 U.S.C. 105)",
  licenseUrl: "https://www.census.gov/programs-surveys/geography",
  allowsStorage: true,
  allowsDisplay: true,
  attributionRequired: true,
  attributionText:
    "Source: U.S. Census Bureau, 2024 Gazetteer place file. " +
    "Derived values are not endorsed or certified by the Census Bureau.",
  reviewedAt: "2027-01-01",
};

/**
 * BLS R-CPI-U-RS, all items, U.S. city average, not seasonally
 * adjusted, December 1977=100, annual averages. Transcribed
 * 2027-01-01 from the workbook at
 * https://www.bls.gov/cpi/research-series/r-cpi-u-rs-allitems.xlsx
 * (homepage last modified April 3, 2026) because direct download
 * from this environment returns an Access Denied page; the
 * snapshot records that retrieval method and hashes these rows.
 * Census uses R-CPI-U-RS annual averages to inflation-adjust
 * multiyear dollar values to the final period year.
 */
const R_CPI_U_RS_ANNUAL_AVERAGES: ReadonlyArray<{
  year: number;
  annualAverage: number;
}> = [
  { year: 2015, annualAverage: 348.3 },
  { year: 2016, annualAverage: 352.8 },
  { year: 2017, annualAverage: 360.3 },
  { year: 2018, annualAverage: 369.1 },
  { year: 2019, annualAverage: 375.8 },
  { year: 2020, annualAverage: 380.8 },
  { year: 2021, annualAverage: 399.2 },
  { year: 2022, annualAverage: 431.5 },
  { year: 2023, annualAverage: 449.3 },
  { year: 2024, annualAverage: 462.5 },
];

const BLS_LICENSE = {
  sourceId: "bls-r-cpi-u-rs",
  licenseName: "Public domain (U.S. federal work, 17 U.S.C. 105)",
  licenseUrl: "https://www.bls.gov/cpi/research-series/r-cpi-u-rs-home.htm",
  allowsStorage: true,
  allowsDisplay: true,
  attributionRequired: true,
  attributionText:
    "Source: U.S. Bureau of Labor Statistics, Consumer Price Index " +
    "Retroactive Series (R-CPI-U-RS), annual averages. Derived " +
    "values are not endorsed or certified by BLS.",
  reviewedAt: "2027-01-01",
};

interface LaunchPlace {
  id: string;
  name: string;
  state: string;
  metroClass: string;
  status: string;
  launchReady: boolean;
}

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

async function fetchOrigin(
  cacheDir: string,
  origin: { file: string; url: string },
): Promise<Buffer> {
  const path = join(cacheDir, origin.file);
  if (existsSync(path)) return readFileSync(path);
  const response = await fetch(origin.url);
  if (!response.ok) {
    throw new Error(`Download failed ${response.status}: ${origin.url}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  writeFileSync(path, buffer);
  return buffer;
}

/** Minimal ZIP entry reader (stored + deflate), enough for Census/FHFA files. */
function readZipEntry(zip: Buffer, entryName: string): Buffer {
  // End of central directory record: scan back for its signature.
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0; i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a ZIP file: no end-of-directory.");
  const entries = zip.readUInt16LE(eocd + 10);
  let offset = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < entries; i += 1) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error("Corrupt ZIP central directory.");
    }
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const nameLength = zip.readUInt16LE(offset + 28);
    const extraLength = zip.readUInt16LE(offset + 30);
    const commentLength = zip.readUInt16LE(offset + 32);
    const localOffset = zip.readUInt32LE(offset + 42);
    const name = zip.toString("utf8", offset + 46, offset + 46 + nameLength);
    if (name === entryName) {
      const localNameLength = zip.readUInt16LE(localOffset + 26);
      const localExtraLength = zip.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = zip.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) return Buffer.from(compressed);
      if (method === 8) return inflateRawSync(compressed);
      throw new Error(`Unsupported ZIP method ${method} for ${entryName}.`);
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`ZIP entry not found: ${entryName}`);
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code)),
    )
    .replace(/&amp;/g, "&");
}

/** Converts the FHFA county workbook sheet to the CSV shape the parser expects. */
function fhfaWorkbookToCsv(xlsx: Buffer): {
  csv: string;
  dataRowCount: number;
} {
  const sharedXml = readZipEntry(xlsx, "xl/sharedStrings.xml").toString("utf8");
  const shared: string[] = [];
  for (const si of sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    const parts = [...(si[1] ?? "").matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(
      (match) => decodeXml(match[1] ?? ""),
    );
    shared.push(parts.join(""));
  }
  const sheetXml = readZipEntry(xlsx, "xl/worksheets/sheet1.xml").toString(
    "utf8",
  );
  const rows: string[][] = [];
  for (const rowMatch of sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const cell of (rowMatch[1] ?? "").matchAll(
      /<c r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g,
    )) {
      const column = (cell[1] ?? "").charCodeAt(0) - 65;
      const attrs = cell[2] ?? "";
      const value = /<v>([\s\S]*?)<\/v>/.exec(cell[3] ?? "")?.[1] ?? "";
      cells[column] =
        attrs.includes('t="s"') && value !== ""
          ? (shared[Number(value)] ?? "")
          : decodeXml(value);
    }
    rows.push(cells);
  }
  const headerIndex = rows.findIndex(
    (row) => row[0] === "State" && row[1] === "County",
  );
  if (headerIndex < 0) throw new Error("FHFA header row not found.");
  const quote = (value: string) =>
    /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  const dataRows = rows.slice(headerIndex + 1).filter((row) => row.length > 0);
  const csv = [rows[headerIndex] ?? [], ...dataRows]
    .map((row) =>
      Array.from({ length: 8 }, (_, i) => quote(row[i] ?? "")).join(","),
    )
    .join("\n");
  return { csv, dataRowCount: dataRows.length };
}

interface GazetteerPlace {
  usps: string;
  geoid: string;
  name: string;
}

function parseGazetteer(text: string): GazetteerPlace[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const header = (lines[0] ?? "").split("\t").map((field) => field.trim());
  const uspsAt = header.indexOf("USPS");
  const geoidAt = header.indexOf("GEOID");
  const nameAt = header.indexOf("NAME");
  if (uspsAt < 0 || geoidAt < 0 || nameAt < 0) {
    throw new Error(`Unexpected gazetteer header: ${lines[0]}`);
  }
  return lines.slice(1).map((line) => {
    const fields = line.split("\t").map((field) => field.trim());
    return {
      usps: fields[uspsAt] ?? "",
      geoid: fields[geoidAt] ?? "",
      name: fields[nameAt] ?? "",
    };
  });
}

/**
 * Strips the Census legal/statistical descriptor from a gazetteer
 * name: "Allentown city" -> "Allentown", "Hamburg borough" ->
 * "Hamburg", "Indianapolis city (balance)" -> "Indianapolis".
 * "Nashville-Davidson metropolitan government (balance)" stays
 * "Nashville-Davidson metropolitan government" and "Boise City
 * city" stays "Boise City"; those resolve by the unique-prefix
 * rule below and are flagged, never silently renamed.
 */
function normalizeGazetteerName(name: string): string {
  return name
    .replace(/\s*\(balance\)$/, "")
    .replace(
      /\s+(city|borough|village|town|CDP|municipality|corporation)$/,
      "",
    );
}

interface ResolvedPlace {
  place: LaunchPlace;
  geoid: string | null;
  gazetteerName: string | null;
  nameResolution: "exact" | "unique-prefix-alias" | "blocked-ambiguous";
}

function resolvePlace(
  place: LaunchPlace,
  gazetteer: GazetteerPlace[],
): ResolvedPlace {
  const inState = gazetteer.filter((entry) => entry.usps === place.state);
  const exact = inState.filter(
    (entry) => normalizeGazetteerName(entry.name) === place.name,
  );
  if (exact.length === 1) {
    return {
      place,
      geoid: exact[0]?.geoid ?? null,
      gazetteerName: exact[0]?.name ?? null,
      nameResolution: "exact",
    };
  }
  if (exact.length === 0) {
    const prefix = inState.filter((entry) =>
      normalizeGazetteerName(entry.name).startsWith(place.name),
    );
    if (prefix.length === 1) {
      return {
        place,
        geoid: prefix[0]?.geoid ?? null,
        gazetteerName: prefix[0]?.name ?? null,
        nameResolution: "unique-prefix-alias",
      };
    }
  }
  return {
    place,
    geoid: null,
    gazetteerName: null,
    nameResolution: "blocked-ambiguous",
  };
}

/**
 * Summary level 155 rows are place-county parts:
 * 1550000US + place GEOID (7) + county suffix (3). Their presence
 * enumerates a place's counties even when the part estimate itself
 * is suppressed. County FIPS is state FIPS + suffix.
 */
function placeCountyParts(acsText: string): Map<string, string[]> {
  const parts = new Map<string, Set<string>>();
  for (const line of acsText.split(/\r?\n/)) {
    if (!line.startsWith("1550000US")) continue;
    const geoId = line.split("|")[0] ?? "";
    const geoid = geoId.slice(9, 16);
    const countyFips = geoId.slice(9, 11) + geoId.slice(16, 19);
    if (!/^\d{7}$/.test(geoid) || !/^\d{5}$/.test(countyFips)) continue;
    const set = parts.get(geoid) ?? new Set<string>();
    set.add(countyFips);
    parts.set(geoid, set);
  }
  return new Map(
    [...parts.entries()].map(([geoid, set]) => [geoid, [...set].sort()]),
  );
}

export interface PartWeightRow {
  geoid: string;
  countyFips: string;
  /** B25003_E002 owner-occupied units in this place-county part. */
  ownerOccupiedUnits: number;
  ownerOccupiedMarginOfError: number | null;
}

/**
 * Owner-occupied units per place-county part from ACS table
 * B25003 (tenure): E001 total occupied, E002 owner-occupied,
 * E003 renter-occupied, each followed by its 90% MOE. Only
 * summary level 155 rows for wanted places are extracted. A part
 * with no row here is a missing weight and blocks the weighted
 * index; it is never treated as zero.
 */
function parsePartWeights(
  acsText: string,
  wantedGeoids: ReadonlySet<string>,
): PartWeightRow[] {
  const lines = acsText.split(/\r?\n/);
  const expectedHeader =
    "GEO_ID|B25003_E001|B25003_M001|B25003_E002|B25003_M002|" +
    "B25003_E003|B25003_M003";
  if (lines[0]?.trim() !== expectedHeader) {
    throw new Error(`Unexpected B25003 header: ${lines[0]}`);
  }
  const rows: PartWeightRow[] = [];
  for (const line of lines.slice(1)) {
    if (!line.startsWith("1550000US")) continue;
    const fields = line.split("|");
    const geoId = fields[0] ?? "";
    const geoid = geoId.slice(9, 16);
    if (!wantedGeoids.has(geoid)) continue;
    const countyFips = geoId.slice(9, 11) + geoId.slice(16, 19);
    const owner = Number(fields[3]);
    const ownerMoe = Number(fields[4]);
    if (!Number.isInteger(owner) || owner < 0) {
      throw new Error(`Invalid B25003 owner units for ${geoId}: ${line}`);
    }
    rows.push({
      geoid,
      countyFips,
      ownerOccupiedUnits: owner,
      ownerOccupiedMarginOfError:
        Number.isInteger(ownerMoe) && ownerMoe >= 0 ? ownerMoe : null,
    });
  }
  rows.sort((a, b) =>
    a.geoid === b.geoid
      ? a.countyFips < b.countyFips
        ? -1
        : 1
      : a.geoid < b.geoid
        ? -1
        : 1,
  );
  return rows;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

/** Nearest-rank percentile: the value at ceil(p * n) in sorted order. */
function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] ?? null;
}

/** Signed-error distribution for one dollar-year anchor. */
function anchorDistribution(signedErrorsBps: number[]) {
  const abs = signedErrorsBps.map((error) => Math.abs(error));
  return {
    count: signedErrorsBps.length,
    signedMedianBps: median(signedErrorsBps),
    signedMeanBps: signedErrorsBps.length
      ? Math.round(
          signedErrorsBps.reduce((sum, error) => sum + error, 0) /
            signedErrorsBps.length,
        )
      : null,
    medianAbsErrorBps: median(abs),
    p90AbsErrorBps: percentile(abs, 0.9),
    maxAbsErrorBps: abs.length ? Math.max(...abs) : null,
    within2000BpsCount: abs.filter((error) => error <= 2_000).length,
  };
}

function distribution(values: number[]) {
  return {
    count: values.length,
    medianAbsErrorBps: median(values),
    p90AbsErrorBps: percentile(values, 0.9),
    maxAbsErrorBps: values.length ? Math.max(...values) : null,
  };
}

async function main(): Promise<void> {
  const cacheDir = process.argv[2] ?? "/tmp/culdei-evidence-cache";
  mkdirSync(cacheDir, { recursive: true });
  const retrievedAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const launch = JSON.parse(
    readFileSync(join(process.cwd(), "data/launch-places.json"), "utf8"),
  ) as { places: LaunchPlace[] };

  const [
    acsBaseBuffer,
    acsValidationBuffer,
    acsBaseTenureBuffer,
    acsValidationTenureBuffer,
    gazetteerBuffer,
    fhfaBuffer,
  ] = await Promise.all([
    fetchOrigin(cacheDir, ORIGINS.acsBase),
    fetchOrigin(cacheDir, ORIGINS.acsValidation),
    fetchOrigin(cacheDir, ORIGINS.acsBaseTenure),
    fetchOrigin(cacheDir, ORIGINS.acsValidationTenure),
    fetchOrigin(cacheDir, ORIGINS.gazetteer),
    fetchOrigin(cacheDir, ORIGINS.fhfa),
  ]);
  const acsBaseText = acsBaseBuffer.toString("utf8");
  const acsValidationText = acsValidationBuffer.toString("utf8");
  const acsBaseTenureText = acsBaseTenureBuffer.toString("utf8");
  const acsValidationTenureText = acsValidationTenureBuffer.toString("utf8");
  const gazetteerText = readZipEntry(
    gazetteerBuffer,
    "2024_Gaz_place_national.txt",
  ).toString("utf8");
  const gazetteer = parseGazetteer(gazetteerText);

  const resolved = launch.places.map((place) => resolvePlace(place, gazetteer));
  const geoids = resolved
    .map((entry) => entry.geoid)
    .filter((geoid): geoid is string => geoid !== null);

  const acsBase = parseAcsMedianValueDat(acsBaseText, geoids);
  const acsValidation = parseAcsMedianValueDat(acsValidationText, geoids);
  const baseParts = placeCountyParts(acsBaseText);
  const validationParts = placeCountyParts(acsValidationText);
  const wantedGeoidSet = new Set(geoids);
  const basePartWeights = parsePartWeights(acsBaseTenureText, wantedGeoidSet);
  const validationPartWeights = parsePartWeights(
    acsValidationTenureText,
    wantedGeoidSet,
  );
  const weightKey = (geoid: string, countyFips: string) =>
    `${geoid}:${countyFips}`;
  const baseWeightByPart = new Map(
    basePartWeights.map((row) => [
      weightKey(row.geoid, row.countyFips),
      row.ownerOccupiedUnits,
    ]),
  );
  const validationWeightByPart = new Map(
    validationPartWeights.map((row) => [
      weightKey(row.geoid, row.countyFips),
      row.ownerOccupiedUnits,
    ]),
  );

  const { csv: fhfaCsv, dataRowCount: fhfaOriginRowCount } =
    fhfaWorkbookToCsv(fhfaBuffer);
  const fhfaAll = parseFhfaCountyCsv(fhfaCsv);
  const wantedCounties = new Set<string>();
  for (const entry of resolved) {
    if (!entry.geoid) continue;
    // Union of both vintages: a county present in only one vintage
    // (Houston's Waller County) still needs its HPI rows recorded.
    for (const county of validationParts.get(entry.geoid) ?? []) {
      wantedCounties.add(county);
    }
    for (const county of baseParts.get(entry.geoid) ?? []) {
      wantedCounties.add(county);
    }
  }
  // Every year 2015-2025: midpoint/final anchors need 2017/2019/
  // 2022/2024/2025 and the period-average hybrid needs all five
  // years of each ACS period.
  const fhfaRows: FhfaCountyRow[] = fhfaAll.rows.filter(
    (row) =>
      wantedCounties.has(row.countyFips) &&
      row.year >= 2015 &&
      row.year <= 2025,
  );
  const hpiByCountyYear = new Map(
    fhfaRows.map((row) => [`${row.countyFips}:${row.year}`, row.hpi]),
  );
  const hpiAt = (countyFips: string, year: number): number | null =>
    hpiByCountyYear.get(`${countyFips}:${year}`) ?? null;

  const baseByGeoid = new Map(acsBase.rows.map((row) => [row.geoid, row]));
  const validationByGeoid = new Map(
    acsValidation.rows.map((row) => [row.geoid, row]),
  );

  const places = resolved.map((entry) => {
    const counties = entry.geoid
      ? (validationParts.get(entry.geoid) ?? [])
      : [];
    const baseCounties = entry.geoid ? (baseParts.get(entry.geoid) ?? []) : [];
    const countySetChanged =
      JSON.stringify(counties) !== JSON.stringify(baseCounties);
    const single = counties.length === 1 ? (counties[0] ?? null) : null;
    return {
      placeId: entry.place.id,
      name: entry.place.name,
      state: entry.place.state,
      metroClass: entry.place.metroClass,
      geoid: entry.geoid,
      gazetteerName: entry.gazetteerName,
      nameResolution: entry.nameResolution,
      countyFips: single,
      countyFipsList: counties,
      countyFipsListBase: baseCounties,
      countyBlocker:
        entry.geoid === null
          ? "Place name did not resolve to exactly one gazetteer place in its state; blocked instead of guessed."
          : counties.length === 0
            ? "No ACS place-county part rows found; county not guessed."
            : counties.length > 1
              ? `Place spans counties ${counties.join(", ")}; no single county index may be picked silently, so the ratified owner-occupied-unit weighted county index is used (see multiCounty).`
              : null,
      countySetChangedBetweenVintages: countySetChanged,
    };
  });

  // Weighted-index part inputs. Base-vintage weights and county
  // set for backtest trends (no look-ahead), current-vintage
  // weights and set for current trends; see source-snapshot.ts.
  const growthParts = (
    geoid: string,
    counties: string[],
    weights: Map<string, number>,
    fromYear: number,
    toYear: number,
  ): CountyPartInput[] =>
    counties.map((countyFips) => ({
      countyFips,
      ownerOccupiedUnits: weights.get(weightKey(geoid, countyFips)) ?? null,
      hpiFrom: hpiAt(countyFips, fromYear),
      hpiTo: hpiAt(countyFips, toYear),
    }));
  const periodParts = (
    geoid: string,
    counties: string[],
    weights: Map<string, number>,
    years: number[],
  ): PeriodPartInput[] =>
    counties.map((countyFips) => ({
      countyFips,
      ownerOccupiedUnits: weights.get(weightKey(geoid, countyFips)) ?? null,
      annualHpi: years.map((year) => hpiAt(countyFips, year)),
    }));
  const cpiByYear = new Map(
    R_CPI_U_RS_ANNUAL_AVERAGES.map((row) => [row.year, row.annualAverage]),
  );
  const cpiFactors = (years: number[], finalYear: number | null): number[] =>
    years.map((year) =>
      finalYear === null
        ? 1
        : (cpiByYear.get(finalYear) ?? 1) / (cpiByYear.get(year) ?? 1),
    );
  const BASE_YEARS = [2015, 2016, 2017, 2018, 2019];
  const VALIDATION_YEARS = [2020, 2021, 2022, 2023, 2024];

  const results = places.map((place) => {
    const base: AcsMedianRow | undefined = place.geoid
      ? baseByGeoid.get(place.geoid)
      : undefined;
    const validation: AcsMedianRow | undefined = place.geoid
      ? validationByGeoid.get(place.geoid)
      : undefined;
    const backtest =
      place.geoid === null
        ? null
        : buildPlaceBacktest({
            place: {
              placeId: place.placeId,
              geoid: place.geoid,
              countyFips: place.countyFips,
              countyBlocker: place.countyBlocker,
            },
            acsBase: base,
            acsValidation: validation,
            fhfaRows,
            baseMidpointYear: 2017,
            validationMidpointYear: 2022,
            currentYear: 2025,
          });
    // Same-vintage (current, 2020-2024) uncertainty comparison: the
    // display-gate decision uses these two fields, never the
    // backtest observation's base-vintage eligibility.
    const cvBps = validation
      ? coefficientOfVariationBps(
          validation.estimateCents,
          validation.marginOfErrorCents,
        )
      : null;
    const relativeMoeBps = validation
      ? relativeMarginOfErrorBps(
          validation.estimateCents,
          validation.marginOfErrorCents,
        )
      : null;
    const cv = cvBand(cvBps);
    const moe = relativeMoeBand(relativeMoeBps);
    const cvRank = { "publish-eligible": 2, "tool-only": 1, excluded: 0 }[cv];
    const moeRank = { indexable: 2, "tool-only": 1, ineligible: 0 }[moe];
    const blockers: string[] = [...(backtest?.blockers ?? [])];
    if (place.geoid === null) blockers.push("name-ambiguous");
    if (place.geoid !== null && place.countyFipsList.length === 0) {
      blockers.push("missing-county-parts");
    }
    // Multi-county places: the interim midpoint backtest under the
    // ratified weighted index. Single-county places keep the
    // buildPlaceBacktest result untouched (golden continuity).
    const isMultiCounty = place.countyFipsList.length > 1;
    let status: string = backtest?.status ?? "blocked";
    let eligibilityStatus: string | null =
      backtest?.eligibilityStatus ?? null;
    let backtestPredictedCents = backtest?.backtestPredictedCents ?? null;
    let backtestSignedErrorBps = backtest?.backtestSignedErrorBps ?? null;
    let modeledCurrentCents = backtest?.modeledCurrentCents ?? null;
    if (isMultiCounty && place.geoid !== null && base && validation) {
      const backtestGrowth = weightedCountyGrowth(
        growthParts(
          place.geoid,
          place.countyFipsListBase,
          baseWeightByPart,
          2017,
          2022,
        ),
      );
      const currentGrowth = weightedCountyGrowth(
        growthParts(
          place.geoid,
          place.countyFipsList,
          validationWeightByPart,
          2022,
          2025,
        ),
      );
      const weightedBlockers = [
        ...backtestGrowth.blockers,
        ...currentGrowth.blockers,
      ];
      if (
        weightedBlockers.length === 0 &&
        backtestGrowth.growthBps !== null &&
        currentGrowth.growthBps !== null
      ) {
        status = "backtested";
        blockers.length = 0;
        backtestPredictedCents = applyGrowthBps(
          base.estimateCents,
          backtestGrowth.growthBps,
        );
        backtestSignedErrorBps = signedErrorBps(
          backtestPredictedCents,
          validation.estimateCents,
        );
        modeledCurrentCents = applyGrowthBps(
          validation.estimateCents,
          currentGrowth.growthBps,
        );
        // Synthetic index points 10000 -> growthBps preserves the
        // weighted ratio exactly for the eligibility bands.
        eligibilityStatus = evaluateEligibility({
          placeId: place.placeId,
          geography: "place",
          acsMedianCents: base.estimateCents,
          marginOfErrorCents: base.marginOfErrorCents,
          fhfaIndexAtAcs: 10_000,
          fhfaIndexCurrent: backtestGrowth.growthBps,
          validationMedianCents: validation.estimateCents,
        }).status;
      } else {
        status = "blocked";
        blockers.length = 0;
        blockers.push(...new Set(weightedBlockers));
      }
    }
    return {
      placeId: place.placeId,
      method: isMultiCounty ? "weighted-multi-county" : "single-county",
      status,
      blockers,
      cvBps,
      cvBand: cv,
      relativeMoeBps,
      relativeMoeBand: moe,
      gateDisagreement: cvRank !== moeRank,
      baseCvBps: base
        ? coefficientOfVariationBps(base.estimateCents, base.marginOfErrorCents)
        : null,
      baseRelativeMoeBps: base
        ? relativeMarginOfErrorBps(base.estimateCents, base.marginOfErrorCents)
        : null,
      eligibilityStatus,
      backtestPredictedCents,
      backtestSignedErrorBps,
      modeledCurrentCents,
    };
  });

  const backtested = results.filter((result) => result.status === "backtested");
  const absErrors = backtested.map((result) =>
    Math.abs(result.backtestSignedErrorBps ?? 0),
  );
  const byMetroClass: Record<string, ReturnType<typeof distribution>> = {};
  const byCvBand: Record<string, ReturnType<typeof distribution>> = {};
  for (const place of places) {
    const result = results.find((entry) => entry.placeId === place.placeId);
    if (!result || result.status !== "backtested") continue;
    const abs = Math.abs(result.backtestSignedErrorBps ?? 0);
    byMetroClass[place.metroClass] ??= distribution([]);
    byCvBand[result.cvBand] ??= distribution([]);
  }
  for (const [key, group] of [
    ...Object.entries(byMetroClass).map(
      ([key]) =>
        [
          key,
          backtested.filter(
            (result) =>
              places.find((place) => place.placeId === result.placeId)
                ?.metroClass === key,
          ),
        ] as const,
    ),
  ]) {
    byMetroClass[key] = distribution(
      group.map((result) => Math.abs(result.backtestSignedErrorBps ?? 0)),
    );
  }
  for (const band of ["publish-eligible", "tool-only", "excluded"]) {
    byCvBand[band] = distribution(
      backtested
        .filter((result) => result.cvBand === band)
        .map((result) => Math.abs(result.backtestSignedErrorBps ?? 0)),
    );
  }
  const blockerCounts: Record<string, number> = {};
  for (const result of results) {
    for (const blocker of result.blockers) {
      blockerCounts[blocker] = (blockerCounts[blocker] ?? 0) + 1;
    }
  }

  // Multi-county sensitivity: weighted vs largest-county-only vs
  // unweighted mean growth, backtest (base weights) and current
  // (current weights), plus base- vs current-weight backtest.
  const partDetail = (
    geoid: string,
    counties: string[],
    weights: Map<string, number>,
  ) => {
    const total = counties.reduce(
      (sum, countyFips) =>
        sum + (weights.get(weightKey(geoid, countyFips)) ?? 0),
      0,
    );
    return counties.map((countyFips) => {
      const ownerOccupiedUnits =
        weights.get(weightKey(geoid, countyFips)) ?? null;
      return {
        countyFips,
        ownerOccupiedUnits,
        shareBps:
          ownerOccupiedUnits === null || total <= 0
            ? null
            : Math.round((ownerOccupiedUnits * 10_000) / total),
        hpi2017: hpiAt(countyFips, 2017),
        hpi2022: hpiAt(countyFips, 2022),
        hpi2025: hpiAt(countyFips, 2025),
      };
    });
  };
  const multiCountyPlaces = places
    .filter((place) => place.countyFipsList.length > 1 && place.geoid)
    .map((place) => {
      const geoid = place.geoid as string;
      const backtestGrowth = weightedCountyGrowth(
        growthParts(geoid, place.countyFipsListBase, baseWeightByPart, 2017, 2022),
      );
      const backtestGrowthCurrentWeights = weightedCountyGrowth(
        growthParts(geoid, place.countyFipsList, validationWeightByPart, 2017, 2022),
      );
      const currentGrowth = weightedCountyGrowth(
        growthParts(geoid, place.countyFipsList, validationWeightByPart, 2022, 2025),
      );
      const diff = (a: number | null, b: number | null) =>
        a === null || b === null ? null : a - b;
      return {
        placeId: place.placeId,
        countySetChangedBetweenVintages:
          place.countySetChangedBetweenVintages,
        baseParts: partDetail(geoid, place.countyFipsListBase, baseWeightByPart),
        currentParts: partDetail(
          geoid,
          place.countyFipsList,
          validationWeightByPart,
        ),
        backtestGrowthBps: backtestGrowth.growthBps,
        backtestLargestOnlyGrowthBps: backtestGrowth.largestOnlyGrowthBps,
        backtestUnweightedGrowthBps: backtestGrowth.unweightedGrowthBps,
        backtestWeightedMinusLargestBps: diff(
          backtestGrowth.growthBps,
          backtestGrowth.largestOnlyGrowthBps,
        ),
        backtestWeightedMinusUnweightedBps: diff(
          backtestGrowth.growthBps,
          backtestGrowth.unweightedGrowthBps,
        ),
        backtestCurrentWeightsMinusBaseWeightsBps: diff(
          backtestGrowthCurrentWeights.growthBps,
          backtestGrowth.growthBps,
        ),
        backtestDroppedShareBps: backtestGrowth.droppedShareBps,
        backtestZeroWeightCountyFips: backtestGrowth.zeroWeightCountyFips,
        currentGrowthBps: currentGrowth.growthBps,
        currentLargestOnlyGrowthBps: currentGrowth.largestOnlyGrowthBps,
        currentUnweightedGrowthBps: currentGrowth.unweightedGrowthBps,
        currentWeightedMinusLargestBps: diff(
          currentGrowth.growthBps,
          currentGrowth.largestOnlyGrowthBps,
        ),
        currentWeightedMinusUnweightedBps: diff(
          currentGrowth.growthBps,
          currentGrowth.unweightedGrowthBps,
        ),
        currentDroppedShareBps: currentGrowth.droppedShareBps,
        currentZeroWeightCountyFips: currentGrowth.zeroWeightCountyFips,
        blockers: [...backtestGrowth.blockers, ...currentGrowth.blockers],
      };
    });

  // Dollar-year anchors on the same 45 places. Midpoint is the
  // interim method in backtest.results; the period-average hybrid
  // is ratified as the pending display method (see methodDecision)
  // and is not wired into runtime or modeledCurrentCents.
  const dollarYearPlaces = places
    .filter((place) => place.geoid)
    .map((place) => {
      const geoid = place.geoid as string;
      const base = baseByGeoid.get(geoid);
      const validation = validationByGeoid.get(geoid);
      const anchorGrowth = (fromYear: number, toYear: number) =>
        weightedCountyGrowth(
          growthParts(geoid, place.countyFipsListBase, baseWeightByPart, fromYear, toYear),
        ).growthBps;
      const baseLevel = periodAverageLevel(
        periodParts(geoid, place.countyFipsListBase, baseWeightByPart, BASE_YEARS),
        cpiFactors(BASE_YEARS, null),
      ).level;
      const baseLevelCpiAdjusted = periodAverageLevel(
        periodParts(geoid, place.countyFipsListBase, baseWeightByPart, BASE_YEARS),
        cpiFactors(BASE_YEARS, 2019),
      ).level;
      const validationLevel = periodAverageLevel(
        periodParts(geoid, place.countyFipsListBase, baseWeightByPart, VALIDATION_YEARS),
        cpiFactors(VALIDATION_YEARS, 2024),
      ).level;
      const growthByAnchor = {
        midpoint: anchorGrowth(2017, 2022),
        finalYear: anchorGrowth(2019, 2024),
        midpointToFinal: anchorGrowth(2017, 2024),
        periodAverageHybrid: levelRatioBps(validationLevel, baseLevel),
        periodAverageHybridBothCpiAdjusted: levelRatioBps(
          validationLevel,
          baseLevelCpiAdjusted,
        ),
      };
      const errorByAnchor = Object.fromEntries(
        Object.entries(growthByAnchor).map(([anchor, growthBps]) => [
          anchor,
          base && validation
            ? signedErrorBps(
                applyGrowthBps(base.estimateCents, growthBps),
                validation.estimateCents,
              )
            : null,
        ]),
      );
      // Current trend factors from the validation vintage to 2025
      // under each anchor, current-vintage weights and county set.
      const currentAnchorGrowth = (fromYear: number) =>
        weightedCountyGrowth(
          growthParts(geoid, place.countyFipsList, validationWeightByPart, fromYear, 2025),
        ).growthBps;
      const currentValidationLevel = periodAverageLevel(
        periodParts(geoid, place.countyFipsList, validationWeightByPart, VALIDATION_YEARS),
        cpiFactors(VALIDATION_YEARS, 2024),
      ).level;
      const weightedHpi2025 = (() => {
        let weightedSum = 0;
        let totalWeight = 0;
        for (const countyFips of place.countyFipsList) {
          const weight =
            validationWeightByPart.get(weightKey(geoid, countyFips)) ?? 0;
          const hpi = hpiAt(countyFips, 2025);
          if (weight > 0 && hpi !== null) {
            weightedSum += weight * hpi;
            totalWeight += weight;
          }
        }
        return totalWeight > 0 ? weightedSum / totalWeight : null;
      })();
      return {
        placeId: place.placeId,
        growthBpsByAnchor: growthByAnchor,
        signedErrorBpsByAnchor: errorByAnchor,
        currentGrowthBpsByAnchor: {
          midpoint: currentAnchorGrowth(2022),
          finalYear: currentAnchorGrowth(2024),
          periodAverageHybrid: levelRatioBps(
            weightedHpi2025,
            currentValidationLevel,
          ),
        },
      };
    });
  const anchorNames = [
    "midpoint",
    "finalYear",
    "midpointToFinal",
    "periodAverageHybrid",
    "periodAverageHybridBothCpiAdjusted",
  ] as const;
  const dollarYearSummary = Object.fromEntries(
    anchorNames.map((anchor) => [
      anchor,
      anchorDistribution(
        dollarYearPlaces
          .map(
            (entry) =>
              entry.signedErrorBpsByAnchor[anchor] as number | null,
          )
          .filter((error): error is number => error !== null),
      ),
    ]),
  );
  const currentFactorRatioBps = (anchor: "finalYear" | "periodAverageHybrid") =>
    median(
      dollarYearPlaces
        .map((entry) => {
          const midpoint = entry.currentGrowthBpsByAnchor.midpoint;
          const other = entry.currentGrowthBpsByAnchor[anchor];
          return midpoint && other
            ? Math.round((other / midpoint) * 10_000)
            : null;
        })
        .filter((value): value is number => value !== null),
    );

  const summary = {
    placeCount: places.length,
    backtestedCount: backtested.length,
    blockedCount: places.length - backtested.length,
    blockerCounts,
    multiCountyCount: places.filter((place) => place.countyFipsList.length > 1)
      .length,
    multiCountyBacktestedCount: results.filter(
      (result) =>
        result.method === "weighted-multi-county" &&
        result.status === "backtested",
    ).length,
    nameAmbiguousCount: places.filter((place) => place.geoid === null).length,
    aliasResolvedCount: places.filter(
      (place) => place.nameResolution === "unique-prefix-alias",
    ).length,
    countySetChangedCount: places.filter(
      (place) => place.countySetChangedBetweenVintages,
    ).length,
    gateDisagreementCount: results.filter((result) => result.gateDisagreement)
      .length,
    acsParseIssueCodes: {
      base: acsBase.issues.map((issue) => issue.code),
      validation: acsValidation.issues.map((issue) => issue.code),
    },
    fhfaMissingIndexRowCount: fhfaAll.issues.filter(
      (issue) => issue.code === "missing-hpi",
    ).length,
    backtestAbsError: distribution(absErrors),
    backtestSignedErrorMedianBps: median(
      backtested.map((result) => result.backtestSignedErrorBps ?? 0),
    ),
    backtestWithin2000BpsCount: absErrors.filter((error) => error <= 2_000)
      .length,
    byMetroClass,
    byCvBand,
    cvBpsRange: {
      min: Math.min(
        ...results.map((result) => result.cvBps ?? Number.POSITIVE_INFINITY),
      ),
      max: Math.max(...results.map((result) => result.cvBps ?? 0)),
    },
    relativeMoeBpsRange: {
      min: Math.min(
        ...results.map(
          (result) => result.relativeMoeBps ?? Number.POSITIVE_INFINITY,
        ),
      ),
      max: Math.max(...results.map((result) => result.relativeMoeBps ?? 0)),
    },
  };

  const gazetteerRows = places.map((place) => ({
    placeId: place.placeId,
    geoid: place.geoid,
    gazetteerName: place.gazetteerName,
    nameResolution: place.nameResolution,
    countyFipsList: place.countyFipsList,
  }));
  const lineCount = (text: string) =>
    text.split(/\r?\n/).filter((line) => line.trim() !== "").length - 1;

  const sources = [
    {
      snapshotId: ORIGINS.acsBase.snapshotId,
      sourceId: "census-acs",
      vintage: ORIGINS.acsBase.vintage,
      retrievedAt,
      originUrl: ORIGINS.acsBase.url,
      originFileSha256: sha256(acsBaseBuffer),
      originRowCount: lineCount(acsBaseText),
      contentHash: hashSnapshotRows(acsBase.rows),
      rowCount: acsBase.rows.length,
      schemaVersion: 1,
      license: ACS_LICENSE,
    },
    {
      snapshotId: ORIGINS.acsValidation.snapshotId,
      sourceId: "census-acs",
      vintage: ORIGINS.acsValidation.vintage,
      retrievedAt,
      originUrl: ORIGINS.acsValidation.url,
      originFileSha256: sha256(acsValidationBuffer),
      originRowCount: lineCount(acsValidationText),
      contentHash: hashSnapshotRows(acsValidation.rows),
      rowCount: acsValidation.rows.length,
      schemaVersion: 1,
      license: ACS_LICENSE,
    },
    {
      snapshotId: ORIGINS.acsBaseTenure.snapshotId,
      sourceId: "census-acs",
      vintage: ORIGINS.acsBaseTenure.vintage,
      retrievedAt,
      originUrl: ORIGINS.acsBaseTenure.url,
      originFileSha256: sha256(acsBaseTenureBuffer),
      originRowCount: lineCount(acsBaseTenureText),
      contentHash: hashSnapshotRows(basePartWeights),
      rowCount: basePartWeights.length,
      schemaVersion: 1,
      license: ACS_LICENSE,
    },
    {
      snapshotId: ORIGINS.acsValidationTenure.snapshotId,
      sourceId: "census-acs",
      vintage: ORIGINS.acsValidationTenure.vintage,
      retrievedAt,
      originUrl: ORIGINS.acsValidationTenure.url,
      originFileSha256: sha256(acsValidationTenureBuffer),
      originRowCount: lineCount(acsValidationTenureText),
      contentHash: hashSnapshotRows(validationPartWeights),
      rowCount: validationPartWeights.length,
      schemaVersion: 1,
      license: ACS_LICENSE,
    },
    {
      snapshotId: ORIGINS.gazetteer.snapshotId,
      sourceId: "census-gazetteer",
      vintage: ORIGINS.gazetteer.vintage,
      retrievedAt,
      originUrl: ORIGINS.gazetteer.url,
      originFileSha256: sha256(gazetteerBuffer),
      originRowCount: gazetteer.length,
      contentHash: hashSnapshotRows(gazetteerRows),
      rowCount: gazetteerRows.length,
      schemaVersion: 1,
      license: GAZETTEER_LICENSE,
    },
    {
      snapshotId: ORIGINS.fhfa.snapshotId,
      sourceId: "fhfa-hpi-county",
      vintage: ORIGINS.fhfa.vintage,
      retrievedAt,
      originUrl: ORIGINS.fhfa.url,
      originFileSha256: sha256(fhfaBuffer),
      originRowCount: fhfaOriginRowCount,
      contentHash: hashSnapshotRows(fhfaRows),
      rowCount: fhfaRows.length,
      schemaVersion: 1,
      license: FHFA_LICENSE,
    },
    {
      snapshotId: "bls-r-cpi-u-rs-annual-averages-2015-2024",
      sourceId: "bls-r-cpi-u-rs",
      vintage:
        "BLS R-CPI-U-RS all items annual averages 2015-2024 " +
        "(December 1977=100); workbook last modified April 3, 2026",
      retrievedAt,
      originUrl:
        "https://www.bls.gov/cpi/research-series/r-cpi-u-rs-allitems.xlsx",
      // Transcribed constants: direct download returned an Access
      // Denied page on 2027-01-01, so there is no origin file to
      // hash. originRowCount is the workbook's year rows
      // (1977-2025); rowCount is the extracted 2015-2024 rows.
      originFileSha256: null,
      retrievalMethod:
        "transcribed-annual-averages-direct-download-blocked",
      originRowCount: 49,
      contentHash: hashSnapshotRows([...R_CPI_U_RS_ANNUAL_AVERAGES]),
      rowCount: R_CPI_U_RS_ANNUAL_AVERAGES.length,
      schemaVersion: 1,
      license: BLS_LICENSE,
    },
  ];

  const snapshot = {
    schemaVersion: 1,
    status: "non-displayed-launch-evidence-only",
    runtimeDisplay: "sample-seeds-unchanged",
    retrievedAt,
    generatedBy:
      "scripts/build-launch-evidence.ts (see header for exact commands)",
    notes: [
      "Evidence for the 44 launch candidates plus Hamburg. Nothing here is displayed, wired into an API, page, or sitemap, or changes launchReady/status in data/launch-places.json.",
      "GEOID resolution: Census 2024 Gazetteer place file, exact normalized name in state, else unique-prefix alias flagged per place, else blocked. County resolution: ACS summary level 155 place-county part rows in each vintage; multi-county places use the ratified owner-occupied-unit weighted county index, never one picked county.",
      "Interim backtest (backtest.results) trends midpoint to midpoint for continuity with the golden snapshot. The ratified pending display method is the period-average hybrid in dollarYear; it changes modelled current values and is not wired into runtime, places.ts, or modeledCurrentCents in this slice.",
      "CV and relative MOE are compared on the same current (2020-2024) vintage per place. eligibilityStatus is the backtest observation and uses the base vintage; do not compare it directly with cvBps.",
      "Backtest validation is a later ACS survey estimate, not held-out sale prices. Error distribution is a method check, not an accuracy claim.",
    ],
    sources,
    places,
    acsBaseRows: acsBase.rows,
    acsValidationRows: acsValidation.rows,
    basePartWeightRows: basePartWeights,
    validationPartWeightRows: validationPartWeights,
    rCpiURsAnnualAverages: [...R_CPI_U_RS_ANNUAL_AVERAGES],
    fhfaRows,
    backtest: {
      baseVintage: "ACS 2015-2019 5-year",
      baseMidpointYear: 2017,
      validationVintage: "ACS 2020-2024 5-year",
      validationMidpointYear: 2022,
      currentYear: 2025,
      method:
        "Interim: trend the base ACS median by FHFA county HPI growth between ACS period midpoints (weighted county index for multi-county places, base-vintage owner-occupied weights); compare with the non-overlapping validation ACS median. Ratified pending display method: period-average hybrid, see dollarYear and methodDecision.",
      results,
    },
    multiCounty: {
      weightingBasis:
        "ACS B25003 owner-occupied housing units per summary level 155 place-county part, matching the B25077 median universe. Backtest trends use base-vintage weights and county set; current trends use current-vintage weights and set. Zero-weight parts contribute nothing; a positive-weight part with missing HPI may be dropped with renormalized weights only at or below 100 bps cumulative dropped share, recorded per place; above that, or with a missing weight, the place stays blocked.",
      places: multiCountyPlaces,
    },
    dollarYear: {
      censusBasis:
        "Census user note 2023-07 (https://www.census.gov/programs-surveys/acs/technical-documentation/user-notes/2023-07.html): starting with the 2022 releases, reported home values in 5-year estimates are inflation-adjusted with R-CPI-U-RS annual averages to the final period year (2020-2024 B25077 is in 2024 dollars); the 2015-2019 vintage predates that change and pools unadjusted nominal reported values. Census multiyear dollar FAQ: https://www.census.gov/help/topics/faq.are-dollar-estimates-adjusted-in-acs-multiyear-tables.html. A 5-year estimate is a period estimate, so the final year is a unit of account, not the price-level date.",
      anchors: {
        midpoint: "HPI 2017 to 2022 (interim method in backtest.results)",
        finalYear: "HPI 2019 to 2024",
        midpointToFinal: "HPI 2017 to 2024",
        periodAverageHybrid:
          "Ratio of period-average levels: mean 2020-2024 HPI scaled by R-CPI-U-RS 2024/year, over mean 2015-2019 HPI unadjusted (pre-2022 vintage). Current factor: HPI 2025 over the validation period level.",
        periodAverageHybridBothCpiAdjusted:
          "Sensitivity only: as periodAverageHybrid but the base period is also CPI-scaled to 2019, as if the pre-2022 vintage had been adjusted. Census documentation says it was not.",
      },
      summaryByAnchor: dollarYearSummary,
      currentFactorMedianRatioBps: {
        finalYearVsMidpoint: currentFactorRatioBps("finalYear"),
        periodAverageHybridVsMidpoint: currentFactorRatioBps(
          "periodAverageHybrid",
        ),
      },
      places: dollarYearPlaces,
    },
    summary,
    gateDecision: {
      ratifiedAt: "2027-01-01",
      decidedBy: "backend + product-manager + legal",
      formula: "relativeMoe = marginOfError90 / estimate",
      indexableMaxBps: 1_500,
      toolOnlyMaxBps: 3_000,
      cvRole: "diagnostic-only-not-a-gate",
      rationale:
        "On the same current vintage all 45 places pass both formulas with wide margin, so the distribution gives no evidence to loosen either threshold. Relative MOE is stricter by the 1.645 factor and is the quantity the displayed range propagates, so gate and range cannot disagree. CV stays recorded as a diagnostic.",
    },
    methodDecision: {
      ratifiedAt: "2027-01-01",
      decidedBy: "backend + product-manager + legal",
      multiCounty:
        "Owner-occupied-unit weighted county HPI growth, sum(weight_i * HPI ratio_i) with weights normalized; base-vintage weights for backtests, current-vintage weights for current estimates; zero-weight parts contribute nothing; missing-HPI parts droppable only at or below 100 bps cumulative share with the dropped share recorded; missing weight or material missing HPI stays blocked. Never pick one county.",
      dollarYear:
        "Period-average hybrid ratified on principle (what ACS dollars mean) with the error distribution as a check, not chosen to minimize error on this sample. Interim midpoint trending stays in backtest.results and runtime sample seeds; wiring the hybrid changes modelled current values, so it is a pending display-gate change, not applied in this slice.",
      pendingDisplayGateChange: true,
    },
    blockers: [
      "Weighted multi-county method and period-average dollar-year anchor are ratified as non-displayed evidence only; wiring them into displayed values is a pending display-gate change that changes modelled current values and needs the remaining gates below.",
      "Period-average hybrid approximations stay disclosed: pooled median treated as mean of annual levels, equal survey-year weights, owner-reported values assumed to track the FHFA repeat-sales index, and R-CPI-U-RS annual averages transcribed because BLS blocks automated workbook download and the series is not in the BLS public API; manual refresh runbook plus API cross-check in docs/backend/source-snapshot.md, and display needs a lawful automated retrieval or a ratified manual cadence.",
      "Backtest validation is a later ACS survey estimate, not held-out sale prices; no accuracy claim may be made from it.",
      "Automated download, extraction, validation, and diff review are built (npm run data:verify / data:refresh, #122); DynamoDB storage provisioning remains gated on Donray approval in #141.",
      "Tax, insurance, closing, utilities, and mortgage-rate inputs remain sample or assumption based; a real price alone does not widen what may be displayed.",
      "Census and FHFA attribution, including the FHFA non-endorsement notice, must be placed wherever a derived value is ever shown.",
      "SERP review, unique intros, and nearby coverage gates in data/launch-places.json are untouched by this snapshot; no candidate is launch-ready.",
    ],
  };

  const outPath = join(process.cwd(), "data/launch-evidence-snapshot.json");
  writeFileSync(outPath, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(
    `Wrote ${outPath}: ${summary.backtestedCount} backtested, ` +
      `${summary.blockedCount} blocked, ` +
      `${summary.gateDisagreementCount} gate disagreements.`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
