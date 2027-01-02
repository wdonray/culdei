/**
 * Builds data/nearby-evidence.json: the nearby lower-cost method
 * evidence for Hamburg plus the 44 launch candidates (ticket #128,
 * BE-007), including the per-origin candidate pool the runtime seed
 * ships for same-radius show-more and the farther tier. The pool
 * reaches display only through a published DynamoDB seed; until a
 * reseed publishes it, runtime serves the prior nearby rows or the
 * labeled sample seeds. The Hamburg nearby first three are unchanged.
 *
 * Method (docs/evidence/nearby.md): the candidate pool is every
 * active incorporated place (Census Gazetteer FUNCSTAT A+B+F) with a
 * valid ACS 2020-2024 median value at relative MOE at most 30%,
 * at least 500 owner-occupied units, a computable ratified hybrid
 * modelled price (ACS median trended by owner-unit-weighted county
 * FHFA HPI, period-average dollar-year anchor), and resolved
 * property-tax and insurance anchors under the ratified fallback
 * chains. Monthly owning cost uses one fixed scenario for every
 * place (server/utils/nearby-evidence.ts). Selection reuses
 * selectNearby: adaptive radius 10/25/50/75/100 miles until at
 * least three places at least $50/month lower are inside, ordered
 * by cost, then distance, then uncertainty. Cost and distance are
 * the only ranking inputs; no demographic, crime, school, or
 * context field is read.
 *
 * Sources are free public files, no account or key. Raw downloads
 * are cached outside the repo and never committed; the snapshot
 * records origin URLs, SHA-256, and row counts.
 *
 * Run from the repo root (TMPDIR under home on this VM; /tmp is a
 * small tmpfs):
 *   npx tsc scripts/build-nearby-evidence.ts \
 *     --outDir $HOME/.cache/culdei-nearby-build \
 *     --module commonjs --target es2022 --moduleResolution node \
 *     --esModuleInterop --skipLibCheck
 *   node $HOME/.cache/culdei-nearby-build/scripts/build-nearby-evidence.js [cacheDir]
 *
 * cacheDir defaults to $HOME/.cache/culdei-nearby. Files already in
 * the #122 refresh cache ($HOME/.cache/culdei-refresh/launch and
 * .../assumptions) are reused as-is; hashes are recorded either
 * way, so a stale cache cannot pass silently.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import {
  ACS_BINS,
  binsFromCounts,
  interpolatedMedian,
} from "../server/utils/assumptions-evidence";
import {
  NEARBY_MIN_MONTHLY_SAVING_CENTS,
  NEARBY_POOL_MAX_RELATIVE_MOE_BPS,
  NEARBY_POOL_MIN_OWNER_OCCUPIED_UNITS,
  NEARBY_SCENARIO,
  NEARBY_SHOWN_COUNT,
  costDriverDeltas,
  haversineMiles,
  monthlyOwningCost,
  type MonthlyOwningCost,
} from "../server/utils/nearby-evidence";
import {
  CROSS_STATE_NOTE,
  NEARBY_CANDIDATE_POOL_PER_TIER,
  NEARBY_FARTHER_MAX_RESULTS,
  NEARBY_MAX_RESULTS,
  NEARBY_MIN_LOWER_COST,
  NEARBY_RADIUS_STEPS_MILES,
  selectNearby,
  sortNearby,
  type NearbyCandidate,
} from "../server/utils/nearby";
import {
  ACS_TOP_CODED_ESTIMATE_DOLLARS,
  applyGrowthBps,
  levelRatioBps,
  parseFhfaCountyCsv,
  periodAverageLevel,
  relativeMarginOfErrorBps,
  type PeriodPartInput,
} from "../server/utils/source-snapshot";

const RETRIEVED_AT = "2027-01-01";
const ACS_BASE =
  "https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData";

const ORIGINS = {
  gazetteer: {
    file: "2024_Gaz_place_national.zip",
    url: "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_place_national.zip",
    vintage: "Census 2024 Gazetteer, place national file",
  },
  acsValue: {
    file: "acsdt5y2024-b25077.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25077.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25077",
  },
  acsTenure: {
    file: "acsdt5y2024-b25003.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25003.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25003 (tenure)",
  },
  acsTax: {
    file: "acsdt5y2024-b25103.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25103.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25103",
  },
  acsInsurance: {
    file: "acsdt5y2024-b25141.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25141.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25141",
  },
  fhfa: {
    file: "hpi_at_county.xlsx",
    url: "https://www.fhfa.gov/hpi/download/annual/hpi_at_county.xlsx",
    vintage:
      "FHFA annual county HPI, all-transactions, developmental, not " +
      "seasonally adjusted; workbook last updated March 31, 2026; " +
      "years through 2025",
  },
} as const;

/**
 * BLS R-CPI-U-RS annual averages 2020-2024, transcribed constants
 * shared with scripts/build-launch-evidence.ts (direct download
 * returns Access Denied; see docs/backend/source-snapshot.md).
 */
const R_CPI_U_RS: Readonly<Record<number, number>> = {
  2020: 380.8,
  2021: 399.2,
  2022: 431.5,
  2023: 449.3,
  2024: 462.5,
};
const PERIOD_YEARS = [2020, 2021, 2022, 2023, 2024];
const CURRENT_HPI_YEAR = 2025;
/** Ratified place-level tax gate (docs/evidence/assumptions.md). */
const TAX_PLACE_MAX_RELATIVE_MOE_BPS = 1_500;
/** Ratified insurance median-bin gate (docs/evidence/assumptions.md). */
const INSURANCE_MAX_MEDIAN_BIN_RELATIVE_MOE_BPS = 3_000;

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

async function fetchOrigin(
  cacheDir: string,
  origin: { file: string; url: string },
): Promise<Buffer> {
  const candidates = [
    join(cacheDir, origin.file),
    join(homedir(), ".cache/culdei-refresh/launch", origin.file),
    join(homedir(), ".cache/culdei-refresh/assumptions", origin.file),
  ];
  for (const path of candidates) {
    if (existsSync(path)) return readFileSync(path);
  }
  const response = await fetch(origin.url, {
    headers: { "User-Agent": "Culdei evidence builder (culdei.com)" },
  });
  if (!response.ok) {
    throw new Error(`Download failed ${response.status}: ${origin.url}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  writeFileSync(join(cacheDir, origin.file), buffer);
  return buffer;
}

/** Minimal ZIP entry reader (stored + deflate), as in the launch builder. */
function readZipEntry(zip: Buffer, entryName: string): Buffer {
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
function fhfaWorkbookToCsv(xlsx: Buffer): string {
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
  return [rows[headerIndex] ?? [], ...dataRows]
    .map((row) =>
      Array.from({ length: 8 }, (_, i) => quote(row[i] ?? "")).join(","),
    )
    .join("\n");
}

interface GazetteerPlace {
  state: string;
  geoid: string;
  gazetteerName: string;
  name: string;
  funcstat: string;
  lat: number;
  lon: number;
}

function parseGazetteer(text: string): GazetteerPlace[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const header = (lines[0] ?? "").split("\t").map((field) => field.trim());
  const at = (name: string) => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`Gazetteer header missing ${name}`);
    return index;
  };
  const [usps, geoid, name, funcstat, lat, lon] = [
    at("USPS"),
    at("GEOID"),
    at("NAME"),
    at("FUNCSTAT"),
    at("INTPTLAT"),
    at("INTPTLONG"),
  ];
  return lines.slice(1).map((line) => {
    const fields = line.split("\t").map((field) => field.trim());
    const gazetteerName = fields[name] ?? "";
    return {
      state: fields[usps] ?? "",
      geoid: fields[geoid] ?? "",
      gazetteerName,
      name: gazetteerName
        .replace(/\s*\(balance\)$/, "")
        .replace(
          /\s+(metropolitan government|unified government|consolidated government|metro government)$/,
          "",
        )
        .replace(
          /\s+(city|borough|village|town|CDP|municipality|corporation)$/,
          "",
        ),
      funcstat: fields[funcstat] ?? "",
      lat: Number(fields[lat]),
      lon: Number(fields[lon]),
    };
  });
}

/**
 * Reads an ACS table-based summary file, keeping only the summary
 * levels this builder uses: place (160), place-county part (155),
 * county (050), state (040), and national (010). Keys are the
 * GEO_ID suffix after "US"; values are the numeric columns.
 */
function parseAcsDat(text: string): Map<string, number[]> {
  const rows = new Map<string, number[]>();
  const lines = text.split("\n");
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const fields = line.trim().split("|");
    const geoId = fields[0] ?? "";
    if (!/^(160|155|050|040|010)/.test(geoId)) continue;
    rows.set(
      geoId,
      fields.slice(1).map((field) => Number(field)),
    );
  }
  return rows;
}

interface PlaceCost {
  place: GazetteerPlace;
  acsMedianCents: number;
  relativeMoeBps: number;
  ownerOccupiedUnits: number;
  modelledPriceCents: number;
  trendFactorBps: number;
  annualTaxCents: number;
  taxLevel: string;
  annualInsuranceCents: number;
  insuranceLevel: string;
  monthly: MonthlyOwningCost;
}

interface Anchor {
  annualCents: number;
  level: string;
}

async function main(): Promise<void> {
  const cacheDir = process.argv[2] ?? join(homedir(), ".cache/culdei-nearby");
  mkdirSync(cacheDir, { recursive: true });

  const buffers: Record<keyof typeof ORIGINS, Buffer> = {
    gazetteer: await fetchOrigin(cacheDir, ORIGINS.gazetteer),
    acsValue: await fetchOrigin(cacheDir, ORIGINS.acsValue),
    acsTenure: await fetchOrigin(cacheDir, ORIGINS.acsTenure),
    acsTax: await fetchOrigin(cacheDir, ORIGINS.acsTax),
    acsInsurance: await fetchOrigin(cacheDir, ORIGINS.acsInsurance),
    fhfa: await fetchOrigin(cacheDir, ORIGINS.fhfa),
  };

  const gazetteer = parseGazetteer(
    readZipEntry(buffers.gazetteer, "2024_Gaz_place_national.txt").toString(
      "utf8",
    ),
  );
  const valueRows = parseAcsDat(buffers.acsValue.toString("utf8"));
  const tenureRows = parseAcsDat(buffers.acsTenure.toString("utf8"));
  const taxRows = parseAcsDat(buffers.acsTax.toString("utf8"));
  const insuranceRows = parseAcsDat(buffers.acsInsurance.toString("utf8"));
  const fhfa = parseFhfaCountyCsv(fhfaWorkbookToCsv(buffers.fhfa));
  if (fhfa.rows.length === 0) throw new Error("No FHFA county rows parsed.");
  const hpiByCountyYear = new Map<string, number>();
  for (const row of fhfa.rows) {
    hpiByCountyYear.set(`${row.countyFips}:${row.year}`, row.hpi);
  }

  // Place-county parts with owner-occupied-unit weights (B25003
  // summary level 155; E002 is owner-occupied units).
  const partsByPlace = new Map<
    string,
    { countyFips: string; ownerOccupiedUnits: number }[]
  >();
  for (const [geoId, columns] of tenureRows) {
    if (!geoId.startsWith("155")) continue;
    const suffix = geoId.slice(9); // place GEOID (7) + county code (3)
    const placeGeoid = suffix.slice(0, 7);
    const countyFips = suffix.slice(0, 2) + suffix.slice(7, 10);
    const parts = partsByPlace.get(placeGeoid) ?? [];
    parts.push({ countyFips, ownerOccupiedUnits: columns[2] ?? 0 });
    partsByPlace.set(placeGeoid, parts);
  }

  const taxAnchorAt = (geoId: string): Anchor | null => {
    const row = taxRows.get(geoId);
    if (!row) return null;
    const [estimate, moe] = row;
    // Sentinel MOEs mark suppressed or top-coded medians.
    if (
      estimate === undefined ||
      estimate <= 0 ||
      moe === undefined ||
      moe < 0
    ) {
      return null;
    }
    return { annualCents: estimate * 100, level: geoId.slice(0, 3) };
  };
  const insuranceAnchorAt = (
    geoId: string,
  ): (Anchor & { medianBinRelativeMoeBps: number | null }) | null => {
    const row = insuranceRows.get(geoId);
    if (!row) return null;
    // With-mortgage bins are columns E003..E014 (estimates) with
    // MOEs interleaved; parseAcsDat keeps every column in order.
    const estimates: number[] = [];
    const moes: (number | null)[] = [];
    for (let bin = 0; bin < ACS_BINS.insuranceYearly.length; bin += 1) {
      estimates.push(row[4 + bin * 2] ?? 0);
      const moe = row[5 + bin * 2];
      moes.push(moe !== undefined && moe >= 0 ? moe : null);
    }
    const median = interpolatedMedian(
      binsFromCounts(ACS_BINS.insuranceYearly, estimates, moes),
    );
    if (!median || median.topCensored) return null;
    return {
      annualCents: median.cents,
      level: geoId.slice(0, 3),
      medianBinRelativeMoeBps: median.medianBinRelativeMoeBps,
    };
  };

  /**
   * Ratified fallback: place (gated), then county, then state, then
   * national. A multi-county place averages its county anchors by
   * owner-occupied-unit weight, labeled county-weighted; a county
   * anchor that is missing for a material part falls through to
   * state rather than silently reassigning that part.
   */
  const resolveAnchor = (
    place: GazetteerPlace,
    kind: "tax" | "insurance",
  ): Anchor | null => {
    const at = kind === "tax" ? taxAnchorAt : insuranceAnchorAt;
    const placeAnchor = at(`1600000US${place.geoid}`);
    if (placeAnchor) {
      const row =
        kind === "tax" ? taxRows.get(`1600000US${place.geoid}`) : undefined;
      const passes =
        kind === "tax"
          ? row !== undefined &&
            Math.round(((row[1] ?? 0) / (row[0] ?? 1)) * 10_000) <=
              TAX_PLACE_MAX_RELATIVE_MOE_BPS
          : (placeAnchor as { medianBinRelativeMoeBps?: number | null })
              .medianBinRelativeMoeBps != null &&
            ((placeAnchor as { medianBinRelativeMoeBps?: number | null })
              .medianBinRelativeMoeBps ?? Infinity) <=
              INSURANCE_MAX_MEDIAN_BIN_RELATIVE_MOE_BPS;
      if (passes)
        return { annualCents: placeAnchor.annualCents, level: "place" };
    }
    const parts = (partsByPlace.get(place.geoid) ?? []).filter(
      (part) => part.ownerOccupiedUnits > 0,
    );
    if (parts.length > 0) {
      let weighted = 0;
      let weight = 0;
      let complete = true;
      for (const part of parts) {
        const countyAnchor = at(`0500000US${part.countyFips}`);
        if (!countyAnchor) {
          complete = false;
          break;
        }
        weighted += countyAnchor.annualCents * part.ownerOccupiedUnits;
        weight += part.ownerOccupiedUnits;
      }
      if (complete && weight > 0) {
        return {
          annualCents: Math.round(weighted / weight),
          level: parts.length > 1 ? "county-weighted" : "county",
        };
      }
    }
    const stateAnchor = at(`0400000US${place.geoid.slice(0, 2)}`);
    if (stateAnchor)
      return { annualCents: stateAnchor.annualCents, level: "state" };
    const nationalAnchor = at("0100000US");
    if (nationalAnchor) {
      return { annualCents: nationalAnchor.annualCents, level: "national" };
    }
    return null;
  };

  const cpiFactors = PERIOD_YEARS.map(
    (year) => (R_CPI_U_RS[2024] ?? 1) / (R_CPI_U_RS[year] ?? 1),
  );

  const funnel = {
    gazetteerPlaces: gazetteer.length,
    activeIncorporated: 0,
    validAcsMedian: 0,
    relativeMoeWithin30: 0,
    ownerUnitsAtLeast500: 0,
    modelledPriceComputable: 0,
    anchorsResolved: 0,
  };

  // Cost records for every place that could enter any sensitivity
  // variant (active or statistical, any unit count); the ratified
  // pool is a filter over these, never a separate computation.
  const costs = new Map<string, PlaceCost>();
  for (const place of gazetteer) {
    const isActive = place.funcstat === "A" ||
      place.funcstat === "B" ||
      place.funcstat === "F";
    if (isActive) funnel.activeIncorporated += 1;
    if (!Number.isFinite(place.lat) || !Number.isFinite(place.lon)) continue;
    const value = valueRows.get(`1600000US${place.geoid}`);
    const estimateDollars = value?.[0];
    const moeDollars = value?.[1];
    if (
      estimateDollars === undefined ||
      estimateDollars <= 0 ||
      estimateDollars >= ACS_TOP_CODED_ESTIMATE_DOLLARS ||
      moeDollars === undefined ||
      moeDollars < 0
    ) {
      continue;
    }
    if (isActive) funnel.validAcsMedian += 1;
    const relativeMoeBps = relativeMarginOfErrorBps(
      estimateDollars * 100,
      moeDollars * 100,
    );
    if (relativeMoeBps === null) continue;
    if (isActive && relativeMoeBps <= NEARBY_POOL_MAX_RELATIVE_MOE_BPS) {
      funnel.relativeMoeWithin30 += 1;
    }
    const tenure = tenureRows.get(`1600000US${place.geoid}`);
    const ownerOccupiedUnits = tenure?.[2] ?? 0;
    if (
      isActive &&
      relativeMoeBps <= NEARBY_POOL_MAX_RELATIVE_MOE_BPS &&
      ownerOccupiedUnits >= NEARBY_POOL_MIN_OWNER_OCCUPIED_UNITS
    ) {
      funnel.ownerUnitsAtLeast500 += 1;
    }
    const parts = partsByPlace.get(place.geoid);
    if (!parts || parts.length === 0) continue;
    const periodParts: PeriodPartInput[] = parts.map((part) => ({
      countyFips: part.countyFips,
      ownerOccupiedUnits: part.ownerOccupiedUnits,
      annualHpi: PERIOD_YEARS.map(
        (year) => hpiByCountyYear.get(`${part.countyFips}:${year}`) ?? null,
      ),
    }));
    const periodLevel = periodAverageLevel(periodParts, cpiFactors);
    const currentLevel = periodAverageLevel(
      parts.map((part) => ({
        countyFips: part.countyFips,
        ownerOccupiedUnits: part.ownerOccupiedUnits,
        annualHpi: [
          hpiByCountyYear.get(`${part.countyFips}:${CURRENT_HPI_YEAR}`) ?? null,
        ],
      })),
      [1],
    );
    const trendFactorBps = levelRatioBps(currentLevel.level, periodLevel.level);
    const modelledPriceCents =
      trendFactorBps === null
        ? null
        : applyGrowthBps(estimateDollars * 100, trendFactorBps);
    if (modelledPriceCents === null || trendFactorBps === null) continue;
    if (
      isActive &&
      relativeMoeBps <= NEARBY_POOL_MAX_RELATIVE_MOE_BPS &&
      ownerOccupiedUnits >= NEARBY_POOL_MIN_OWNER_OCCUPIED_UNITS
    ) {
      funnel.modelledPriceComputable += 1;
    }
    const tax = resolveAnchor(place, "tax");
    const insurance = resolveAnchor(place, "insurance");
    if (!tax || !insurance) continue;
    if (
      isActive &&
      relativeMoeBps <= NEARBY_POOL_MAX_RELATIVE_MOE_BPS &&
      ownerOccupiedUnits >= NEARBY_POOL_MIN_OWNER_OCCUPIED_UNITS
    ) {
      funnel.anchorsResolved += 1;
    }
    costs.set(place.geoid, {
      place,
      acsMedianCents: estimateDollars * 100,
      relativeMoeBps,
      ownerOccupiedUnits,
      modelledPriceCents,
      trendFactorBps,
      annualTaxCents: tax.annualCents,
      taxLevel: tax.level,
      annualInsuranceCents: insurance.annualCents,
      insuranceLevel: insurance.level,
      monthly: monthlyOwningCost({
        modelledPriceCents,
        annualTaxCents: tax.annualCents,
        annualInsuranceCents: insurance.annualCents,
      }),
    });
  }

  interface PoolFilter {
    funcstats: readonly string[];
    minOwnerUnits: number;
  }
  const poolFor = (filter: PoolFilter): PlaceCost[] =>
    [...costs.values()]
      .filter(
        (cost) =>
          filter.funcstats.includes(cost.place.funcstat) &&
          cost.relativeMoeBps <= NEARBY_POOL_MAX_RELATIVE_MOE_BPS &&
          cost.ownerOccupiedUnits >= filter.minOwnerUnits,
      )
      .sort((a, b) => (a.place.geoid < b.place.geoid ? -1 : 1));

  const ratifiedPool = poolFor({
    funcstats: ["A", "B", "F"],
    minOwnerUnits: NEARBY_POOL_MIN_OWNER_OCCUPIED_UNITS,
  });

  const launchSnapshot = JSON.parse(
    readFileSync("data/launch-evidence-snapshot.json", "utf8"),
  ) as {
    places: { placeId: string; name: string; state: string; geoid: string }[];
  };
  const launchProposal = JSON.parse(
    readFileSync("data/launch-set-proposal.json", "utf8"),
  ) as { ranking: { placeId: string; disposition: string }[] };
  const dispositionByPlace = new Map(
    launchProposal.ranking.map((row) => [row.placeId, row.disposition]),
  );

  interface Candidate extends NearbyCandidate {
    cost: PlaceCost;
  }
  const candidatesFor = (
    origin: PlaceCost,
    pool: readonly PlaceCost[],
    deltaOf: (cost: PlaceCost) => number,
  ): Candidate[] => {
    const candidates: Candidate[] = [];
    for (const cost of pool) {
      if (cost.place.geoid === origin.place.geoid) continue;
      // Cheap bounding box before the haversine; 100 miles is the
      // largest radius step.
      if (Math.abs(cost.place.lat - origin.place.lat) > 1.6) continue;
      if (Math.abs(cost.place.lon - origin.place.lon) > 2.4) continue;
      const distanceMiles = haversineMiles(
        origin.place.lat,
        origin.place.lon,
        cost.place.lat,
        cost.place.lon,
      );
      if (distanceMiles > 100) continue;
      candidates.push({
        placeId: cost.place.geoid,
        state: cost.place.state,
        distanceMiles,
        monthlyDeltaCents: deltaOf(cost),
        relativeMoeBps: cost.relativeMoeBps,
        cost,
      });
    }
    return candidates;
  };

  const baseDelta =
    (origin: PlaceCost) =>
    (cost: PlaceCost): number =>
      cost.monthly.totalCents - origin.monthly.totalCents;

  const selectFor = (
    origin: PlaceCost,
    pool: readonly PlaceCost[],
    deltaOf: (cost: PlaceCost) => number,
    maxDeltaCents: number,
  ) =>
    selectNearby(candidatesFor(origin, pool, deltaOf), {
      originState: origin.place.state,
      maxDeltaCents,
    });

  const origins = launchSnapshot.places.map((entry) => {
    const cost = costs.get(entry.geoid);
    if (!cost) throw new Error(`Origin ${entry.placeId} has no cost record.`);
    return { entry, cost };
  });

  const coverageByCap = (
    pool: readonly PlaceCost[],
    maxDeltaCents: number,
  ): Record<string, number> => {
    const coverage: Record<string, number> = {};
    for (const cap of [25, 50, 75, 100]) {
      coverage[String(cap)] = origins.filter(({ cost }) => {
        const within = candidatesFor(cost, pool, baseDelta(cost)).filter(
          (candidate) =>
            candidate.distanceMiles <= cap &&
            candidate.monthlyDeltaCents <= maxDeltaCents,
        );
        return within.length >= NEARBY_MIN_LOWER_COST;
      }).length;
    }
    return coverage;
  };

  const adaptiveSummary = (pool: readonly PlaceCost[]) => {
    const radiusCounts: Record<string, number> = {};
    let withThreeShown = 0;
    for (const { cost } of origins) {
      const selection = selectFor(
        cost,
        pool,
        baseDelta(cost),
        -NEARBY_MIN_MONTHLY_SAVING_CENTS,
      );
      const key = selection.exhausted
        ? "exhausted"
        : String(selection.radiusMiles);
      radiusCounts[key] = (radiusCounts[key] ?? 0) + 1;
      if (selection.results.length >= NEARBY_SHOWN_COUNT) withThreeShown += 1;
    }
    return { radiusCounts, originsWithThreeShown: withThreeShown };
  };

  // Scenario sensitivity: shown-three overlap against the base
  // selection when one scenario input changes for every place.
  const shownThree = (
    deltaFor: (origin: PlaceCost) => (cost: PlaceCost) => number,
  ): Map<string, string[]> =>
    new Map(
      origins.map(({ entry, cost }) => [
        entry.placeId,
        selectFor(
          cost,
          ratifiedPool,
          deltaFor(cost),
          -NEARBY_MIN_MONTHLY_SAVING_CENTS,
        )
          .results.slice(0, NEARBY_SHOWN_COUNT)
          .map((result) => result.candidate.placeId),
      ]),
    );
  const baseShown = shownThree((origin) => baseDelta(origin));
  const overlapWithBase = (variant: Map<string, string[]>) => {
    let sameSet = 0;
    let sharedRows = 0;
    let totalRows = 0;
    for (const [placeId, geoids] of variant) {
      const base = baseShown.get(placeId) ?? [];
      if (
        geoids.length === base.length &&
        geoids.every((geoid) => base.includes(geoid))
      ) {
        sameSet += 1;
      }
      sharedRows += geoids.filter((geoid) => base.includes(geoid)).length;
      totalRows += base.length;
    }
    return {
      originsWithSameShownSet: sameSet,
      sharedShownRows: sharedRows,
      baseShownRows: totalRows,
    };
  };
  const scenarioDelta =
    (overrides: { downPaymentBps?: number; rateBps?: number }) =>
    (origin: PlaceCost) => {
      const originMonthly = monthlyOwningCost({
        modelledPriceCents: origin.modelledPriceCents,
        annualTaxCents: origin.annualTaxCents,
        annualInsuranceCents: origin.annualInsuranceCents,
        ...overrides,
      }).totalCents;
      return (cost: PlaceCost) =>
        monthlyOwningCost({
          modelledPriceCents: cost.modelledPriceCents,
          annualTaxCents: cost.annualTaxCents,
          annualInsuranceCents: cost.annualInsuranceCents,
          ...overrides,
        }).totalCents - originMonthly;
    };
  const priceOnlyDelta = (origin: PlaceCost) => (cost: PlaceCost) =>
    cost.monthly.principalAndInterestCents +
    cost.monthly.maintenanceCents -
    (origin.monthly.principalAndInterestCents +
      origin.monthly.maintenanceCents);

  const evidenceOnlyPool = origins.map(({ cost }) => cost);

  const originRecords = origins.map(({ entry, cost }) => {
    const allCandidates = candidatesFor(cost, ratifiedPool, baseDelta(cost));
    const selection = selectNearby(allCandidates, {
      originState: cost.place.state,
      maxDeltaCents: -NEARBY_MIN_MONTHLY_SAVING_CENTS,
    });
    const radiusIndex = NEARBY_RADIUS_STEPS_MILES.indexOf(
      selection.radiusMiles,
    );
    const fartherRadiusMiles =
      radiusIndex >= 0 && radiusIndex < NEARBY_RADIUS_STEPS_MILES.length - 1
        ? (NEARBY_RADIUS_STEPS_MILES[radiusIndex + 1] ?? null)
        : null;
    // Candidate pool shipped to runtime, stratified by tier so cheap
    // farther rows cannot crowd out same-radius reserves. Each tier
    // keeps its cheapest rows by the ratified order regardless of
    // the $50 scenario threshold, so a row that crosses the
    // threshold under user inputs is already shipped.
    const poolTier = (rows: Candidate[]): Candidate[] =>
      sortNearby(rows).slice(0, NEARBY_CANDIDATE_POOL_PER_TIER);
    const sameRadiusPool = poolTier(
      allCandidates.filter(
        (candidate) => candidate.distanceMiles <= selection.radiusMiles,
      ),
    );
    const fartherPool =
      fartherRadiusMiles === null
        ? []
        : poolTier(
            allCandidates.filter(
              (candidate) =>
                candidate.distanceMiles > selection.radiusMiles &&
                candidate.distanceMiles <= fartherRadiusMiles,
            ),
          );
    const rowFor = (
      candidate: Candidate,
      crossState: boolean,
      crossStateNote: string | null,
    ) => ({
      geoid: candidate.cost.place.geoid,
      name: candidate.cost.place.name,
      gazetteerName: candidate.cost.place.gazetteerName,
      state: candidate.cost.place.state,
      distanceTenthsMile: Math.round(candidate.distanceMiles * 10),
      monthlyOwningCents: candidate.cost.monthly.totalCents,
      monthlyDeltaCents: candidate.monthlyDeltaCents,
      drivers: costDriverDeltas(candidate.cost.monthly, cost.monthly),
      modelledPriceCents: candidate.cost.modelledPriceCents,
      relativeMoeBps: candidate.cost.relativeMoeBps,
      ownerOccupiedUnits: candidate.cost.ownerOccupiedUnits,
      taxLevel: candidate.cost.taxLevel,
      insuranceLevel: candidate.cost.insuranceLevel,
      crossState,
      crossStateNote,
    });
    const poolRowFor = (candidate: Candidate) => {
      const crossState = candidate.state !== cost.place.state;
      return rowFor(
        candidate,
        crossState,
        crossState ? CROSS_STATE_NOTE : null,
      );
    };
    return {
      placeId: entry.placeId,
      name: entry.name,
      state: entry.state,
      geoid: entry.geoid,
      disposition:
        entry.placeId === "hamburg-nj"
          ? "tool-only"
          : (dispositionByPlace.get(entry.placeId) ?? "unknown"),
      lat: Math.round(cost.place.lat * 1_000_000) / 1_000_000,
      lon: Math.round(cost.place.lon * 1_000_000) / 1_000_000,
      acsMedianCents: cost.acsMedianCents,
      relativeMoeBps: cost.relativeMoeBps,
      ownerOccupiedUnits: cost.ownerOccupiedUnits,
      modelledPriceCents: cost.modelledPriceCents,
      trendFactorBps: cost.trendFactorBps,
      annualTaxCents: cost.annualTaxCents,
      taxLevel: cost.taxLevel,
      annualInsuranceCents: cost.annualInsuranceCents,
      insuranceLevel: cost.insuranceLevel,
      monthlyOwning: cost.monthly,
      nearbyRadiusMiles: selection.radiusMiles,
      fartherRadiusMiles,
      exhausted: selection.exhausted,
      nearby: selection.results.map(
        ({ candidate, crossState, crossStateNote }) =>
          rowFor(candidate, crossState, crossStateNote),
      ),
      // Scenario farther tier (append-only, cap three) for evidence
      // and golden checks; runtime re-selects it from candidatePool
      // under user inputs.
      farther: fartherPool
        .filter(
          (candidate) =>
            candidate.monthlyDeltaCents <= -NEARBY_MIN_MONTHLY_SAVING_CENTS,
        )
        .slice(0, NEARBY_FARTHER_MAX_RESULTS)
        .map(poolRowFor),
      candidatePool: [...sameRadiusPool, ...fartherPool].map(poolRowFor),
    };
  });

  const proposed = originRecords.filter(
    (record) => record.disposition === "proposed",
  );
  const sourceRecord = (
    key: keyof typeof ORIGINS,
    rowCount: number,
    attribution: string,
  ) => ({
    source: key,
    vintage: ORIGINS[key].vintage,
    originUrl: ORIGINS[key].url,
    originFileSha256: sha256(buffers[key]),
    originBytes: buffers[key].length,
    rowCount,
    retrievedAt: RETRIEVED_AT,
    license: "Public domain (U.S. federal work, 17 U.S.C. 105). " + attribution,
  });

  const snapshot = {
    schemaVersion: 1,
    status: "non-displayed-evidence",
    runtimeDisplay:
      "Candidate pool reaches runtime only through the published " +
      "DynamoDB seed (snapshot evidence-2027-01-01-v3); until that " +
      "reseed publishes, runtime serves the prior nearby rows or " +
      "labeled sample seeds. Hamburg nearby first three unchanged.",
    issue: 128,
    retrievedAt: RETRIEVED_AT,
    generatedBy: "scripts/build-nearby-evidence.ts",
    method: {
      pool:
        "Active incorporated places (Gazetteer FUNCSTAT A plus B " +
        "partially consolidated and F consolidated-government " +
        "balance entities) with a " +
        "valid ACS 2020-2024 B25077 median, relative MOE at most " +
        "30%, at least 500 owner-occupied units (B25003), a " +
        "computable hybrid modelled price, and resolved tax and " +
        "insurance anchors. Census-designated places are excluded " +
        "in this version; see sensitivity.",
      modelledPrice:
        "ACS 2020-2024 median trended to FHFA county HPI 2025 by " +
        "the ratified period-average hybrid anchor, county growth " +
        "weighted by owner-occupied units per place-county part.",
      taxAnchor:
        "ACS B25103 median real estate taxes paid; place when its " +
        "relative MOE is at most 15%, else county (owner-unit " +
        "weighted across counties), state, national.",
      insuranceAnchor:
        "ACS B25141 with-mortgage interpolated median; place when " +
        "the median-bin count relative MOE is at most 30%, else " +
        "county (weighted), state, national.",
      monthlyComparison: {
        scenario: NEARBY_SCENARIO,
        includes:
          "Principal and interest, property tax, insurance, PMI " +
          "(zero at 20% down), maintenance. Utilities and HOA " +
          "excluded, matching the owning-before-utilities total.",
        rateNote:
          "721 bps is the sample editable estimate used as a fixed " +
          "scenario constant for every place, not a stored " +
          "published rate.",
      },
      distance:
        "Haversine great-circle miles between Gazetteer internal " +
        "points (INTPTLAT/INTPTLONG).",
      selection: {
        radiusStepsMiles: NEARBY_RADIUS_STEPS_MILES,
        minLowerCost: NEARBY_MIN_LOWER_COST,
        minMonthlySavingCents: NEARBY_MIN_MONTHLY_SAVING_CENTS,
        shownCount: NEARBY_SHOWN_COUNT,
        maxResultsWithReserves: NEARBY_MAX_RESULTS,
        fartherMaxResults: NEARBY_FARTHER_MAX_RESULTS,
        candidatePoolPerTier: NEARBY_CANDIDATE_POOL_PER_TIER,
        expansion:
          "Same-radius show more to the five cap first, then one " +
          "append-only farther tier (next radius step, cap three) " +
          "under its own heading; farther rows never displace or " +
          "re-sort into the nearby rows. Radius is pinned per " +
          "origin from this snapshot while deltas recompute from " +
          "user inputs. No threshold lowering, no radius control.",
        ordering:
          "Monthly delta, then distance inside a $25 similar-cost " +
          "band, then relative MOE, then GEOID. Cost and distance " +
          "only; context never changes order.",
      },
    },
    sources: [
      sourceRecord(
        "gazetteer",
        gazetteer.length,
        "Source: U.S. Census Bureau, 2024 Gazetteer place file.",
      ),
      sourceRecord(
        "acsValue",
        valueRows.size,
        "Source: U.S. Census Bureau, ACS 2020-2024 5-year estimates, table B25077.",
      ),
      sourceRecord(
        "acsTenure",
        tenureRows.size,
        "Source: U.S. Census Bureau, ACS 2020-2024 5-year estimates, table B25003.",
      ),
      sourceRecord(
        "acsTax",
        taxRows.size,
        "Source: U.S. Census Bureau, ACS 2020-2024 5-year estimates, table B25103.",
      ),
      sourceRecord(
        "acsInsurance",
        insuranceRows.size,
        "Source: U.S. Census Bureau, ACS 2020-2024 5-year estimates, table B25141.",
      ),
      sourceRecord(
        "fhfa",
        fhfa.rows.length,
        "Source: FHFA annual county HPI. This product uses FHFA " +
          "data but is neither endorsed nor certified by FHFA.",
      ),
    ],
    poolFunnel: funnel,
    poolSize: ratifiedPool.length,
    coverage: {
      originsTotal: origins.length,
      expandedPoolAtLeast50Lower: coverageByCap(
        ratifiedPool,
        -NEARBY_MIN_MONTHLY_SAVING_CENTS,
      ),
      expandedPoolAnyLower: coverageByCap(ratifiedPool, -1),
      evidenceOnlyPoolAtLeast50Lower: coverageByCap(
        evidenceOnlyPool,
        -NEARBY_MIN_MONTHLY_SAVING_CENTS,
      ),
      adaptiveRadius: adaptiveSummary(ratifiedPool),
      proposedLaunchSet: {
        origins: proposed.length,
        withThreeShown: proposed.filter(
          (record) => record.nearby.length >= NEARBY_SHOWN_COUNT,
        ).length,
        exhausted: proposed.filter((record) => record.exhausted).length,
      },
    },
    sensitivity: {
      ownerUnitThresholds: [250, 500, 1_000, 2_500].map((minOwnerUnits) => {
        const pool = poolFor({ funcstats: ["A", "B", "F"], minOwnerUnits });
        return {
          minOwnerUnits,
          poolSize: pool.length,
          coverageAt50Miles: coverageByCap(
            pool,
            -NEARBY_MIN_MONTHLY_SAVING_CENTS,
          )["50"],
          adaptive: adaptiveSummary(pool),
        };
      }),
      censusDesignatedPlacesIncluded: (() => {
        const pool = poolFor({
          funcstats: ["A", "B", "F", "S"],
          minOwnerUnits: NEARBY_POOL_MIN_OWNER_OCCUPIED_UNITS,
        });
        return {
          poolSize: pool.length,
          coverageAtLeast50Lower: coverageByCap(
            pool,
            -NEARBY_MIN_MONTHLY_SAVING_CENTS,
          ),
          adaptive: adaptiveSummary(pool),
        };
      })(),
      scenarioVariants: {
        threePercentDownWithPmi: overlapWithBase(
          shownThree(scenarioDelta({ downPaymentBps: 300 })),
        ),
        rateMinus100Bps: overlapWithBase(
          shownThree(scenarioDelta({ rateBps: 621 })),
        ),
        ratePlus100Bps: overlapWithBase(
          shownThree(scenarioDelta({ rateBps: 821 })),
        ),
        priceOnlyDrivers: overlapWithBase(shownThree(priceOnlyDelta)),
      },
    },
    origins: originRecords,
    blockers: [
      "Farther-tier display needs the v3 seed reseed published; " +
        "before it, runtime has no farther candidates and shows no " +
        "farther button. Held-out sale-price validation and " +
        "dollar-year trending for tax and insurance anchors remain " +
        "open display-gate items.",
      "Census-designated places are excluded from the pool in this " +
        "version; large suburban CDPs need a ratified inclusion " +
        "rule before display.",
      "Distance is straight-line between internal points, not " +
        "drive time; copy must say miles away, never minutes.",
      "The fixed scenario ranks places; a displayed list must " +
        "recompute deltas from the user budget, cash, and rate " +
        "inputs through the same ordering.",
    ],
  };

  writeFileSync(
    "data/nearby-evidence.json",
    JSON.stringify(snapshot, null, 2) + "\n",
  );
  const hamburg = originRecords.find(
    (record) => record.placeId === "hamburg-nj",
  );
  console.log(
    JSON.stringify(
      {
        poolSize: ratifiedPool.length,
        funnel,
        coverage: snapshot.coverage,
        hamburgRadius: hamburg?.nearbyRadiusMiles,
        hamburgNearby: hamburg?.nearby.map(
          (row) =>
            `${row.name}, ${row.state} ${row.distanceTenthsMile / 10}mi ` +
            `$${row.monthlyDeltaCents / 100}/mo`,
        ),
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
