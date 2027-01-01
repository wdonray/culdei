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
import {
  ACS_LICENSE,
  buildPlaceBacktest,
  coefficientOfVariationBps,
  cvBand,
  FHFA_LICENSE,
  parseAcsMedianValueDat,
  parseFhfaCountyCsv,
  relativeMarginOfErrorBps,
  relativeMoeBand,
  type AcsMedianRow,
  type FhfaCountyRow,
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

  const [acsBaseBuffer, acsValidationBuffer, gazetteerBuffer, fhfaBuffer] =
    await Promise.all([
      fetchOrigin(cacheDir, ORIGINS.acsBase),
      fetchOrigin(cacheDir, ORIGINS.acsValidation),
      fetchOrigin(cacheDir, ORIGINS.gazetteer),
      fetchOrigin(cacheDir, ORIGINS.fhfa),
    ]);
  const acsBaseText = acsBaseBuffer.toString("utf8");
  const acsValidationText = acsValidationBuffer.toString("utf8");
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

  const { csv: fhfaCsv, dataRowCount: fhfaOriginRowCount } =
    fhfaWorkbookToCsv(fhfaBuffer);
  const fhfaAll = parseFhfaCountyCsv(fhfaCsv);
  const wantedCounties = new Set<string>();
  for (const entry of resolved) {
    if (!entry.geoid) continue;
    for (const county of validationParts.get(entry.geoid) ?? []) {
      wantedCounties.add(county);
    }
  }
  const fhfaRows: FhfaCountyRow[] = fhfaAll.rows.filter(
    (row) =>
      wantedCounties.has(row.countyFips) &&
      [2017, 2022, 2025].includes(row.year),
  );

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
      countyBlocker:
        entry.geoid === null
          ? "Place name did not resolve to exactly one gazetteer place in its state; blocked instead of guessed."
          : counties.length === 0
            ? "No ACS place-county part rows found; county not guessed."
            : counties.length > 1
              ? `Place spans counties ${counties.join(", ")}; no single county index may be picked silently.`
              : null,
      countySetChangedBetweenVintages: countySetChanged,
    };
  });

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
    return {
      placeId: place.placeId,
      status: backtest?.status ?? "blocked",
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
      eligibilityStatus: backtest?.eligibilityStatus ?? null,
      backtestPredictedCents: backtest?.backtestPredictedCents ?? null,
      backtestSignedErrorBps: backtest?.backtestSignedErrorBps ?? null,
      modeledCurrentCents: backtest?.modeledCurrentCents ?? null,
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

  const summary = {
    placeCount: places.length,
    backtestedCount: backtested.length,
    blockedCount: places.length - backtested.length,
    blockerCounts,
    multiCountyCount: places.filter((place) => place.countyFipsList.length > 1)
      .length,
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
      "GEOID resolution: Census 2024 Gazetteer place file, exact normalized name in state, else unique-prefix alias flagged per place, else blocked. County resolution: ACS summary level 155 place-county part rows in the 2020-2024 file; multi-county places are blocked, never assigned one county.",
      "CV and relative MOE are compared on the same current (2020-2024) vintage per place. eligibilityStatus is the backtest observation and uses the base vintage; do not compare it directly with cvBps.",
      "Backtest validation is a later ACS survey estimate, not held-out sale prices. Error distribution is a method check, not an accuracy claim.",
    ],
    sources,
    places,
    acsBaseRows: acsBase.rows,
    acsValidationRows: acsValidation.rows,
    fhfaRows,
    backtest: {
      baseVintage: "ACS 2015-2019 5-year",
      baseMidpointYear: 2017,
      validationVintage: "ACS 2020-2024 5-year",
      validationMidpointYear: 2022,
      currentYear: 2025,
      method:
        "Trend the base ACS median by FHFA county HPI growth between ACS period midpoints; compare with the non-overlapping validation ACS median.",
      results,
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
    blockers: [
      "Multi-county places need a ratified weighted county index or explicit exclusion before any displayed value; never pick one county silently.",
      "ACS dollar values are inflation-adjusted to the final period year while the trend starts at the period midpoint; the dollar-year treatment must be ratified before display. The signed backtest median is negative, consistent with that mismatch, and must not be corrected by an unratified fudge factor.",
      "Backtest validation is a later ACS survey estimate, not held-out sale prices; no accuracy claim may be made from it.",
      "Automated download, extraction, diff review, and storage are not built; DynamoDB provisioning remains gated on Donray approval in #141.",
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
