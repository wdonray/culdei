/**
 * Builds data/pool-evidence.json: the any-ZIP coverage pool (#123).
 *
 * Pool: Census Gazetteer FUNCSTAT A (active incorporated) plus B
 * (partially consolidated city-county governments; Lafayette and
 * Baton Rouge, LA) plus F (consolidated-government balance
 * entities such as Indianapolis and Nashville-Davidson, which are
 * featured evidence places and must not regress) with a valid
 * ACS 2020-2024
 * B25077 median, relative MOE at most 30%, at least 500
 * owner-occupied units, a computable hybrid modelled price, and
 * resolved tax, insurance, and utilities anchors. ZIP resolution
 * uses the Census 2020 ZCTA relationship files (place and county):
 * a ZCTA intersecting qualifying pool places offers those places
 * (user choice when two or more, alphabetical, no preselect);
 * otherwise the largest-land-share county estimate, then the state
 * estimate, then honest uncovered. Land share is matching evidence
 * only, never population share and never a majority gate. ZCTAs
 * approximate ZIP areas; they are not USPS ZIPs, so PO-box,
 * military, and new ZIPs may have no ZCTA and stay uncovered.
 *
 * Sources are free public files cached outside the repo; the
 * snapshot records origin URLs, SHA-256, row counts, and license.
 * Compact tuple rows keep the committed file reviewable by schema
 * (column names are recorded in the snapshot) instead of repeating
 * keys 7,579 times.
 *
 * Run from the repo root:
 *   npx tsc scripts/build-pool-evidence.ts \
 *     --outDir $HOME/.cache/culdei-pool-build \
 *     --module commonjs --target es2022 --moduleResolution node \
 *     --esModuleInterop --skipLibCheck
 *   node $HOME/.cache/culdei-pool-build/scripts/build-pool-evidence.js [cacheDir]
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
  costDriverDeltas,
  haversineMiles,
  monthlyOwningCost,
  NEARBY_MIN_MONTHLY_SAVING_CENTS,
  NEARBY_POOL_MAX_RELATIVE_MOE_BPS,
  NEARBY_POOL_MIN_OWNER_OCCUPIED_UNITS,
  type MonthlyOwningCost,
} from "../server/utils/nearby-evidence";
import {
  NEARBY_CANDIDATE_POOL_PER_TIER,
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
import { licenseRecordFor } from "../shared/trust-contracts";
import {
  fetchOriginChecked,
  oldestRetrievedAt,
  sha256Hex,
  type FetchedOrigin,
} from "./origin-fetch";

const ACS_BASE =
  "https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData";
const ZCTA_BASE =
  "https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520";

const ORIGINS = {
  gazetteer: {
    file: "2024_Gaz_place_national.zip",
    url: "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_place_national.zip",
    vintage: "Census 2024 Gazetteer, place national file",
    sourceId: "census-gazetteer",
  },
  acsValue: {
    file: "acsdt5y2024-b25077.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25077.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25077",
    sourceId: "census-acs",
  },
  acsTenure: {
    file: "acsdt5y2024-b25003.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25003.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25003 (tenure)",
    sourceId: "census-acs",
  },
  acsTax: {
    file: "acsdt5y2024-b25103.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25103.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25103",
    sourceId: "census-acs",
  },
  acsInsurance: {
    file: "acsdt5y2024-b25141.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25141.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25141",
    sourceId: "census-acs",
  },
  acsElectricity: {
    file: "acsdt5y2024-b25132.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25132.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25132",
    sourceId: "census-acs",
  },
  acsGas: {
    file: "acsdt5y2024-b25133.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25133.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25133",
    sourceId: "census-acs",
  },
  acsWater: {
    file: "acsdt5y2024-b25134.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25134.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25134",
    sourceId: "census-acs",
  },
  acsOtherFuel: {
    file: "acsdt5y2024-b25135.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25135.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25135",
    sourceId: "census-acs",
  },
  fhfa: {
    file: "hpi_at_county.xlsx",
    url: "https://www.fhfa.gov/hpi/download/annual/hpi_at_county.xlsx",
    vintage:
      "FHFA annual county HPI, all-transactions, developmental, not " +
      "seasonally adjusted; workbook last updated March 31, 2026; " +
      "years through 2025",
    sourceId: "fhfa-hpi-county",
  },
  zctaPlace: {
    file: "tab20_zcta520_place20_natl.txt",
    url: `${ZCTA_BASE}/tab20_zcta520_place20_natl.txt`,
    vintage: "Census 2020 ZCTA-to-place relationship file",
    sourceId: "census-zcta-relationship",
  },
  zctaCounty: {
    file: "tab20_zcta520_county20_natl.txt",
    url: `${ZCTA_BASE}/tab20_zcta520_county20_natl.txt`,
    vintage: "Census 2020 ZCTA-to-county relationship file",
    sourceId: "census-zcta-relationship",
  },
} as const;
type OriginKey = keyof typeof ORIGINS;

const R_CPI_U_RS: Readonly<Record<number, number>> = {
  2020: 380.8,
  2021: 399.2,
  2022: 431.5,
  2023: 449.3,
  2024: 462.5,
};
const PERIOD_YEARS = [2020, 2021, 2022, 2023, 2024];
const CURRENT_HPI_YEAR = 2025;
const TAX_PLACE_MAX_RELATIVE_MOE_BPS = 1_500;
const INSURANCE_MAX_MEDIAN_BIN_RELATIVE_MOE_BPS = 3_000;
const UTILITIES_PLACE_MIN_OCCUPIED_UNITS = 5_000;
const UTILITIES_COMPONENT_MAX_MEDIAN_BIN_MOE_BPS = 3_000;
const TRASH_MONTHLY_CENTS = 2_300;
const INTERNET_MONTHLY_CENTS = 8_500;

/** State FIPS to abbreviation and name (50 states, DC, PR). */
const STATES: Readonly<Record<string, readonly [string, string]>> = {
  "01": ["AL", "Alabama"],
  "02": ["AK", "Alaska"],
  "04": ["AZ", "Arizona"],
  "05": ["AR", "Arkansas"],
  "06": ["CA", "California"],
  "08": ["CO", "Colorado"],
  "09": ["CT", "Connecticut"],
  "10": ["DE", "Delaware"],
  "11": ["DC", "District of Columbia"],
  "12": ["FL", "Florida"],
  "13": ["GA", "Georgia"],
  "15": ["HI", "Hawaii"],
  "16": ["ID", "Idaho"],
  "17": ["IL", "Illinois"],
  "18": ["IN", "Indiana"],
  "19": ["IA", "Iowa"],
  "20": ["KS", "Kansas"],
  "21": ["KY", "Kentucky"],
  "22": ["LA", "Louisiana"],
  "23": ["ME", "Maine"],
  "24": ["MD", "Maryland"],
  "25": ["MA", "Massachusetts"],
  "26": ["MI", "Michigan"],
  "27": ["MN", "Minnesota"],
  "28": ["MS", "Mississippi"],
  "29": ["MO", "Missouri"],
  "30": ["MT", "Montana"],
  "31": ["NE", "Nebraska"],
  "32": ["NV", "Nevada"],
  "33": ["NH", "New Hampshire"],
  "34": ["NJ", "New Jersey"],
  "35": ["NM", "New Mexico"],
  "36": ["NY", "New York"],
  "37": ["NC", "North Carolina"],
  "38": ["ND", "North Dakota"],
  "39": ["OH", "Ohio"],
  "40": ["OK", "Oklahoma"],
  "41": ["OR", "Oregon"],
  "42": ["PA", "Pennsylvania"],
  "44": ["RI", "Rhode Island"],
  "45": ["SC", "South Carolina"],
  "46": ["SD", "South Dakota"],
  "47": ["TN", "Tennessee"],
  "48": ["TX", "Texas"],
  "49": ["UT", "Utah"],
  "50": ["VT", "Vermont"],
  "51": ["VA", "Virginia"],
  "53": ["WA", "Washington"],
  "54": ["WV", "West Virginia"],
  "55": ["WI", "Wisconsin"],
  "56": ["WY", "Wyoming"],
  "72": ["PR", "Puerto Rico"],
};

/** Minimal ZIP entry reader (stored + deflate), as in other builders. */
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
 * ACS table-based summary file rows for place (160), place-county
 * part (155), county (050), state (040), and national (010).
 * Columns are the numeric fields after GEO_ID in file order:
 * E001, M001, E002, M002, ... so estimate k is column 2*(k-1).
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

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

interface Anchor {
  cents: number;
  level: string;
}

interface PlaceCost {
  place: GazetteerPlace;
  id: string;
  acsMedianCents: number;
  relativeMoeBps: number;
  ownerOccupiedUnits: number;
  occupiedUnits: number;
  modelledPriceCents: number;
  trendFactorBps: number;
  annualTaxCents: number;
  taxLevel: string;
  annualInsuranceCents: number;
  insuranceLevel: string;
  monthlyUtilitiesCents: number;
  utilitiesLevel: string;
  monthly: MonthlyOwningCost;
}

interface FallbackRecord {
  geography: "county" | "state";
  fips: string;
  id: string;
  name: string;
  state: string;
  acsMedianCents: number;
  relativeMoeBps: number;
  ownerOccupiedUnits: number;
  modelledPriceCents: number;
  trendFactorBps: number;
  annualTaxCents: number;
  taxLevel: string;
  annualInsuranceCents: number;
  insuranceLevel: string;
  monthlyUtilitiesCents: number;
  utilitiesLevel: string;
}

async function main(): Promise<void> {
  const cacheDir = process.argv[2] ?? join(homedir(), ".cache/culdei-nearby");
  mkdirSync(cacheDir, { recursive: true });
  const committed = JSON.parse(
    readFileSync("data/pool-evidence.json", "utf8"),
  ) as {
    sources: {
      source: string;
      contentHash?: string;
      retrievedAt?: string;
    }[];
  };
  const expectedByKey = new Map(
    committed.sources.map((source) => [source.source, source]),
  );
  const fetched = {} as Record<OriginKey, FetchedOrigin>;
  const buffers = {} as Record<OriginKey, Buffer>;
  for (const key of Object.keys(ORIGINS) as OriginKey[]) {
    const expected = expectedByKey.get(key);
    fetched[key] = await fetchOriginChecked(cacheDir, ORIGINS[key], {
      sha256: expected?.contentHash,
      retrievedAt: expected?.retrievedAt,
    });
    buffers[key] = fetched[key].buffer;
  }

  const gazetteer = parseGazetteer(
    readZipEntry(buffers.gazetteer, "2024_Gaz_place_national.txt").toString(
      "utf8",
    ),
  );
  const valueRows = parseAcsDat(buffers.acsValue.toString("utf8"));
  const tenureRows = parseAcsDat(buffers.acsTenure.toString("utf8"));
  const taxRows = parseAcsDat(buffers.acsTax.toString("utf8"));
  const insuranceRows = parseAcsDat(buffers.acsInsurance.toString("utf8"));
  const electricityRows = parseAcsDat(buffers.acsElectricity.toString("utf8"));
  const gasRows = parseAcsDat(buffers.acsGas.toString("utf8"));
  const waterRows = parseAcsDat(buffers.acsWater.toString("utf8"));
  const otherFuelRows = parseAcsDat(buffers.acsOtherFuel.toString("utf8"));
  const fhfa = parseFhfaCountyCsv(fhfaWorkbookToCsv(buffers.fhfa));
  if (fhfa.rows.length === 0) throw new Error("No FHFA county rows parsed.");
  const hpiByCountyYear = new Map<string, number>();
  for (const row of fhfa.rows) {
    hpiByCountyYear.set(`${row.countyFips}:${row.year}`, row.hpi);
  }

  const partsByPlace = new Map<
    string,
    { countyFips: string; ownerOccupiedUnits: number }[]
  >();
  for (const [geoId, columns] of tenureRows) {
    if (!geoId.startsWith("155")) continue;
    const suffix = geoId.slice(9);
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
    if (
      estimate === undefined ||
      estimate <= 0 ||
      moe === undefined ||
      moe < 0
    ) {
      return null;
    }
    return { cents: estimate * 100, level: geoId.slice(0, 3) };
  };
  const binnedMedianAt = (
    rows: Map<string, number[]>,
    geoId: string,
    edges: readonly (readonly [number, number | null])[],
    firstEstimateColumn: number,
  ) => {
    const row = rows.get(geoId);
    if (!row) return null;
    const estimates: number[] = [];
    const moes: (number | null)[] = [];
    for (let bin = 0; bin < edges.length; bin += 1) {
      estimates.push(row[(firstEstimateColumn - 1 + bin) * 2] ?? 0);
      const moe = row[(firstEstimateColumn - 1 + bin) * 2 + 1];
      moes.push(moe !== undefined && moe >= 0 ? moe : null);
    }
    return interpolatedMedian(binsFromCounts(edges, estimates, moes));
  };
  const insuranceAnchorAt = (geoId: string) => {
    const median = binnedMedianAt(
      insuranceRows,
      geoId,
      ACS_BINS.insuranceYearly,
      3,
    );
    if (!median || median.topCensored) return null;
    return {
      cents: median.cents,
      level: geoId.slice(0, 3),
      medianBinRelativeMoeBps: median.medianBinRelativeMoeBps,
    };
  };

  /** Place anchor: gated place, county (weighted), state, national. */
  const resolvePlaceAnchor = (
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
      if (passes) return { cents: placeAnchor.cents, level: "place" };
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
        weighted += countyAnchor.cents * part.ownerOccupiedUnits;
        weight += part.ownerOccupiedUnits;
      }
      if (complete && weight > 0) {
        return {
          cents: Math.round(weighted / weight),
          level: parts.length > 1 ? "county-weighted" : "county",
        };
      }
    }
    const stateAnchor = at(`0400000US${place.geoid.slice(0, 2)}`);
    if (stateAnchor) return { cents: stateAnchor.cents, level: "state" };
    const nationalAnchor = at("0100000US");
    if (nationalAnchor) {
      return { cents: nationalAnchor.cents, level: "national" };
    }
    return null;
  };

  /** County/state anchor: own geography, then state, then national. */
  const resolveFallbackAnchor = (
    geoId: string,
    stateFips: string,
    kind: "tax" | "insurance",
  ): Anchor | null => {
    const at = kind === "tax" ? taxAnchorAt : insuranceAnchorAt;
    const own = at(geoId);
    if (own) {
      return {
        cents: own.cents,
        level: geoId.startsWith("050") ? "county" : "state",
      };
    }
    if (!geoId.startsWith("040")) {
      const stateAnchor = at(`0400000US${stateFips}`);
      if (stateAnchor) return { cents: stateAnchor.cents, level: "state" };
    }
    const nationalAnchor = at("0100000US");
    if (nationalAnchor) {
      return { cents: nationalAnchor.cents, level: "national" };
    }
    return null;
  };

  /**
   * Utilities basket: electricity + gas-or-other-fuel + water/sewer
   * charged-household interpolated medians, plus national trash and
   * internet anchors. The fuel branch is gas when at least 25% of
   * occupied units at the primary geography are charged for gas
   * (gas service is present; the median is conditional on service),
   * otherwise other fuel (gas and other fuel are alternatives,
   * never summed). Each component resolves through the level chain;
   * a top-censored median is a floor, so it falls through to the
   * next geography, and only a national top-censored floor is used
   * as-is. Components whose median-bin count relative MOE exceeds
   * 30% also fall through.
   */
  const utilityComponent = (
    rows: Map<string, number[]>,
    edges: readonly (readonly [number, number | null])[],
    yearly: boolean,
    levels: readonly { geoId: string; level: string }[],
  ): Anchor | null => {
    let floor: Anchor | null = null;
    for (const { geoId, level } of levels) {
      const median = binnedMedianAt(rows, geoId, edges, 4);
      if (!median) continue;
      const monthlyCents = yearly
        ? Math.round(median.cents / 12)
        : median.cents;
      if (median.topCensored) {
        floor ??= { cents: monthlyCents, level };
        continue;
      }
      if (
        median.medianBinRelativeMoeBps !== null &&
        median.medianBinRelativeMoeBps >
          UTILITIES_COMPONENT_MAX_MEDIAN_BIN_MOE_BPS
      ) {
        continue;
      }
      return { cents: monthlyCents, level };
    }
    return floor;
  };
  const chargedShare = (
    rows: Map<string, number[]>,
    geoId: string,
    binCount: number,
  ): number => {
    const row = rows.get(geoId);
    if (!row) return 0;
    const occupied = row[0] ?? 0;
    if (occupied <= 0) return 0;
    let charged = 0;
    for (let bin = 0; bin < binCount; bin += 1) {
      charged += row[(3 + bin) * 2] ?? 0;
    }
    return charged / occupied;
  };
  const utilitiesBasket = (
    levels: readonly { geoId: string; level: string }[],
  ): Anchor | null => {
    const primary = levels[0];
    if (!primary) return null;
    const gasShare = chargedShare(
      gasRows,
      primary.geoId,
      ACS_BINS.gasMonthly.length,
    );
    const otherShare = chargedShare(
      otherFuelRows,
      primary.geoId,
      ACS_BINS.otherFuelYearly.length,
    );
    const useGas = gasShare >= 0.25 || gasShare >= otherShare;
    const electricity = utilityComponent(
      electricityRows,
      ACS_BINS.electricityMonthly,
      false,
      levels,
    );
    const fuel = useGas
      ? utilityComponent(gasRows, ACS_BINS.gasMonthly, false, levels)
      : utilityComponent(otherFuelRows, ACS_BINS.otherFuelYearly, true, levels);
    const water = utilityComponent(
      waterRows,
      ACS_BINS.waterSewerYearly,
      true,
      levels,
    );
    if (!electricity || !fuel || !water) return null;
    const depth = (level: string) =>
      levels.findIndex((entry) => entry.level === level);
    const coarsest = [electricity, fuel, water].sort(
      (a, b) => depth(b.level) - depth(a.level),
    )[0]!;
    return {
      cents:
        electricity.cents +
        fuel.cents +
        water.cents +
        TRASH_MONTHLY_CENTS +
        INTERNET_MONTHLY_CENTS,
      level: coarsest.level,
    };
  };

  const cpiFactors = PERIOD_YEARS.map(
    (year) => (R_CPI_U_RS[2024] ?? 1) / (R_CPI_U_RS[year] ?? 1),
  );
  const trendForParts = (
    parts: readonly { countyFips: string; ownerOccupiedUnits: number }[],
  ): number | null => {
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
    return levelRatioBps(currentLevel.level, periodLevel.level);
  };

  const trendForStateParts = (
    parts: readonly { countyFips: string; ownerOccupiedUnits: number }[],
  ): number | null => {
    const complete = parts.filter((part) =>
      [...PERIOD_YEARS, CURRENT_HPI_YEAR].every((year) => {
        const hpi = hpiByCountyYear.get(`${part.countyFips}:${year}`);
        return hpi !== undefined && hpi > 0;
      }),
    );
    const totalWeight = parts.reduce(
      (sum, part) => sum + part.ownerOccupiedUnits,
      0,
    );
    const completeWeight = complete.reduce(
      (sum, part) => sum + part.ownerOccupiedUnits,
      0,
    );
    if (totalWeight <= 0 || completeWeight / totalWeight < 0.9) return null;
    return trendForParts(complete);
  };

  // Launch ids are the stable public slugs for the 45 evidence
  // places; every other pool place slugs from name and state, with
  // the GEOID appended only on a collision.
  const launchSnapshot = JSON.parse(
    readFileSync("data/launch-evidence-snapshot.json", "utf8"),
  ) as { places: { placeId: string; geoid: string; name: string }[] };
  const launchIdByGeoid = new Map(
    launchSnapshot.places.map((entry) => [entry.geoid, entry.placeId]),
  );
  const launchNameByGeoid = new Map(
    launchSnapshot.places.map((entry) => [entry.geoid, entry.name]),
  );

  const funnel = {
    gazetteerPlaces: gazetteer.length,
    incorporatedAB: 0,
    validAcsMedian: 0,
    relativeMoeWithin30: 0,
    ownerUnitsAtLeast500: 0,
    modelledPriceComputable: 0,
    anchorsResolved: 0,
  };
  const pool: PlaceCost[] = [];
  for (const place of gazetteer) {
    const incorporated =
      place.funcstat === "A" ||
      place.funcstat === "B" ||
      place.funcstat === "F";
    if (incorporated) funnel.incorporatedAB += 1;
    if (!incorporated) continue;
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
    funnel.validAcsMedian += 1;
    const relativeMoeBps = relativeMarginOfErrorBps(
      estimateDollars * 100,
      moeDollars * 100,
    );
    if (relativeMoeBps === null) continue;
    if (relativeMoeBps <= NEARBY_POOL_MAX_RELATIVE_MOE_BPS) {
      funnel.relativeMoeWithin30 += 1;
    } else {
      continue;
    }
    const tenure = tenureRows.get(`1600000US${place.geoid}`);
    const ownerOccupiedUnits = tenure?.[2] ?? 0;
    const occupiedUnits = tenure?.[0] ?? 0;
    if (ownerOccupiedUnits >= NEARBY_POOL_MIN_OWNER_OCCUPIED_UNITS) {
      funnel.ownerUnitsAtLeast500 += 1;
    } else {
      continue;
    }
    const parts = partsByPlace.get(place.geoid);
    if (!parts || parts.length === 0) continue;
    const trendFactorBps = trendForParts(parts);
    const modelledPriceCents =
      trendFactorBps === null
        ? null
        : applyGrowthBps(estimateDollars * 100, trendFactorBps);
    if (modelledPriceCents === null || trendFactorBps === null) continue;
    funnel.modelledPriceComputable += 1;
    const tax = resolvePlaceAnchor(place, "tax");
    const insurance = resolvePlaceAnchor(place, "insurance");
    if (!tax || !insurance) continue;
    const primaryCounty = [...parts].sort(
      (a, b) => b.ownerOccupiedUnits - a.ownerOccupiedUnits,
    )[0]!;
    const utilityLevels = [
      ...(occupiedUnits >= UTILITIES_PLACE_MIN_OCCUPIED_UNITS
        ? [{ geoId: `1600000US${place.geoid}`, level: "place" }]
        : []),
      { geoId: `0500000US${primaryCounty.countyFips}`, level: "county" },
      { geoId: `0400000US${place.geoid.slice(0, 2)}`, level: "state" },
      { geoId: "0100000US", level: "national" },
    ];
    const utilities = utilitiesBasket(utilityLevels);
    if (!utilities) continue;
    funnel.anchorsResolved += 1;
    pool.push({
      place,
      id: "",
      acsMedianCents: estimateDollars * 100,
      relativeMoeBps,
      ownerOccupiedUnits,
      occupiedUnits,
      modelledPriceCents,
      trendFactorBps,
      annualTaxCents: tax.cents,
      taxLevel: tax.level,
      annualInsuranceCents: insurance.cents,
      insuranceLevel: insurance.level,
      monthlyUtilitiesCents: utilities.cents,
      utilitiesLevel: utilities.level,
      monthly: monthlyOwningCost({
        modelledPriceCents,
        annualTaxCents: tax.cents,
        annualInsuranceCents: insurance.cents,
      }),
    });
  }
  pool.sort(
    (a, b) =>
      a.place.state.localeCompare(b.place.state) ||
      a.place.name.localeCompare(b.place.name) ||
      a.place.geoid.localeCompare(b.place.geoid),
  );
  const usedIds = new Set<string>();
  for (const cost of pool) {
    const launchName = launchNameByGeoid.get(cost.place.geoid);
    if (launchName) cost.place.name = launchName;
    const launchId = launchIdByGeoid.get(cost.place.geoid);
    let id =
      launchId ??
      `${slugify(cost.place.name)}-${cost.place.state.toLowerCase()}`;
    if (usedIds.has(id)) id = `${id}-${cost.place.geoid}`;
    usedIds.add(id);
    cost.id = id;
  }
  const poolByGeoid = new Map(pool.map((cost) => [cost.place.geoid, cost]));

  // County and state fallback records. A county record is calculable
  // when its ACS median passes the same 30% MOE ceiling and its
  // county HPI trend computes; otherwise the state record serves.
  const countyNameByFips = new Map<string, string>();
  const zctaCountyParts = new Map<
    string,
    { countyFips: string; landPart: number; zctaLand: number }[]
  >();
  const parseRelationship = (
    text: string,
    onRow: (fields: string[]) => void,
  ): number => {
    const lines = text.replace(/^﻿/, "").split(/\r?\n/);
    let rows = 0;
    for (const line of lines.slice(1)) {
      if (!line.trim()) continue;
      rows += 1;
      onRow(line.split("|"));
    }
    return rows;
  };
  const zctaCountyRows = parseRelationship(
    buffers.zctaCounty.toString("utf8"),
    (fields) => {
      const zip = fields[1] ?? "";
      const countyFips = fields[9] ?? "";
      const countyName = fields[10] ?? "";
      if (countyFips && countyName) {
        countyNameByFips.set(countyFips, countyName);
      }
      if (!zip || !countyFips) return;
      const parts = zctaCountyParts.get(zip) ?? [];
      parts.push({
        countyFips,
        landPart: Number(fields[16] ?? 0),
        zctaLand: Number(fields[3] ?? 0),
      });
      zctaCountyParts.set(zip, parts);
    },
  );
  const zctaPlaceParts = new Map<
    string,
    { placeGeoid: string; landPart: number; zctaLand: number }[]
  >();
  const zctaPlaceRows = parseRelationship(
    buffers.zctaPlace.toString("utf8"),
    (fields) => {
      const zip = fields[1] ?? "";
      const placeGeoid = fields[9] ?? "";
      if (!zip || !placeGeoid) return;
      const parts = zctaPlaceParts.get(zip) ?? [];
      parts.push({
        placeGeoid,
        landPart: Number(fields[16] ?? 0),
        zctaLand: Number(fields[3] ?? 0),
      });
      zctaPlaceParts.set(zip, parts);
    },
  );

  const fallbackRecord = (
    geography: "county" | "state",
    fips: string,
  ): FallbackRecord | null => {
    const stateFips = geography === "county" ? fips.slice(0, 2) : fips;
    const stateEntry = STATES[stateFips];
    if (!stateEntry) return null;
    const [stateAbbr, stateName] = stateEntry;
    const geoId =
      geography === "county" ? `0500000US${fips}` : `0400000US${fips}`;
    const value = valueRows.get(geoId);
    const estimateDollars = value?.[0];
    const moeDollars = value?.[1];
    if (
      estimateDollars === undefined ||
      estimateDollars <= 0 ||
      estimateDollars >= ACS_TOP_CODED_ESTIMATE_DOLLARS ||
      moeDollars === undefined ||
      moeDollars < 0
    ) {
      return null;
    }
    const relativeMoeBps = relativeMarginOfErrorBps(
      estimateDollars * 100,
      moeDollars * 100,
    );
    if (
      relativeMoeBps === null ||
      relativeMoeBps > NEARBY_POOL_MAX_RELATIVE_MOE_BPS
    ) {
      return null;
    }
    const tenure = tenureRows.get(geoId);
    const ownerOccupiedUnits = tenure?.[2] ?? 0;
    let trendParts: { countyFips: string; ownerOccupiedUnits: number }[];
    if (geography === "county") {
      trendParts = [{ countyFips: fips, ownerOccupiedUnits }];
    } else {
      trendParts = [];
      for (const [countyGeoId, columns] of tenureRows) {
        if (!countyGeoId.startsWith("050")) continue;
        const countyFips = countyGeoId.slice(9);
        if (!countyFips.startsWith(stateFips)) continue;
        trendParts.push({
          countyFips,
          ownerOccupiedUnits: columns[2] ?? 0,
        });
      }
    }
    // State trend gate: counties with a complete HPI series must
    // cover at least 90% of owner-occupied units. The place-level
    // 100 bps dropped-share rule would make most state fallbacks
    // uncomputable over rural counties with no published index;
    // a state estimate is already labeled coarse, and 90%
    // coverage keeps the trend representative without inventing
    // county indexes.
    const trendFactorBps =
      geography === "state"
        ? trendForStateParts(trendParts)
        : trendForParts(trendParts);
    const modelledPriceCents =
      trendFactorBps === null
        ? null
        : applyGrowthBps(estimateDollars * 100, trendFactorBps);
    if (modelledPriceCents === null || trendFactorBps === null) return null;
    const tax = resolveFallbackAnchor(geoId, stateFips, "tax");
    const insurance = resolveFallbackAnchor(geoId, stateFips, "insurance");
    if (!tax || !insurance) return null;
    const utilities = utilitiesBasket([
      { geoId, level: geography },
      ...(geography === "county"
        ? [{ geoId: `0400000US${stateFips}`, level: "state" }]
        : []),
      { geoId: "0100000US", level: "national" },
    ]);
    if (!utilities) return null;
    return {
      geography,
      fips,
      id:
        geography === "county"
          ? `county-${fips}`
          : `state-${stateAbbr.toLowerCase()}`,
      name:
        geography === "county"
          ? (countyNameByFips.get(fips) ?? `${stateName} county`)
          : stateName,
      state: stateAbbr,
      acsMedianCents: estimateDollars * 100,
      relativeMoeBps,
      ownerOccupiedUnits,
      modelledPriceCents,
      trendFactorBps,
      annualTaxCents: tax.cents,
      taxLevel: tax.level,
      annualInsuranceCents: insurance.cents,
      insuranceLevel: insurance.level,
      monthlyUtilitiesCents: utilities.cents,
      utilitiesLevel: utilities.level,
    };
  };
  const countyCache = new Map<string, FallbackRecord | null>();
  const stateCache = new Map<string, FallbackRecord | null>();
  const countyRecord = (fips: string) => {
    if (!countyCache.has(fips)) {
      countyCache.set(fips, fallbackRecord("county", fips));
    }
    return countyCache.get(fips) ?? null;
  };
  const stateRecord = (fips: string) => {
    if (!stateCache.has(fips)) {
      stateCache.set(fips, fallbackRecord("state", fips));
    }
    return stateCache.get(fips) ?? null;
  };

  type ZipKind = "single" | "choice" | "county" | "state" | "uncovered";
  const zipIndex: [string, ZipKind, [string, number][]][] = [];
  const coverage = {
    zctaTotal: 0,
    single: 0,
    choice: 0,
    county: 0,
    state: 0,
    uncovered: 0,
  };
  const usedCounties = new Map<string, FallbackRecord>();
  const usedStates = new Map<string, FallbackRecord>();
  const allZips = [...zctaCountyParts.keys()].sort();
  for (const zip of allZips) {
    coverage.zctaTotal += 1;
    const placeParts = (zctaPlaceParts.get(zip) ?? [])
      .filter((part) => poolByGeoid.has(part.placeGeoid) && part.landPart > 0)
      .sort((a, b) => {
        const left = poolByGeoid.get(a.placeGeoid)!;
        const right = poolByGeoid.get(b.placeGeoid)!;
        return (
          left.place.name.localeCompare(right.place.name) ||
          left.place.state.localeCompare(right.place.state) ||
          a.placeGeoid.localeCompare(b.placeGeoid)
        );
      });
    const shareBps = (landPart: number, zctaLand: number) =>
      zctaLand > 0 ? Math.round((landPart / zctaLand) * 10_000) : 0;
    if (placeParts.length > 0) {
      const kind: ZipKind = placeParts.length === 1 ? "single" : "choice";
      coverage[kind] += 1;
      zipIndex.push([
        zip,
        kind,
        placeParts.map((part) => [
          part.placeGeoid,
          shareBps(part.landPart, part.zctaLand),
        ]),
      ]);
      continue;
    }
    const countyParts = [...(zctaCountyParts.get(zip) ?? [])].sort(
      (a, b) => b.landPart - a.landPart,
    );
    const primaryCounty = countyParts[0];
    const county = primaryCounty
      ? countyRecord(primaryCounty.countyFips)
      : null;
    if (county && primaryCounty) {
      coverage.county += 1;
      usedCounties.set(county.fips, county);
      zipIndex.push([
        zip,
        "county",
        [
          [
            county.fips,
            shareBps(primaryCounty.landPart, primaryCounty.zctaLand),
          ],
        ],
      ]);
      continue;
    }
    const stateFips = primaryCounty?.countyFips.slice(0, 2) ?? "";
    const state = stateFips ? stateRecord(stateFips) : null;
    if (state && primaryCounty) {
      coverage.state += 1;
      usedStates.set(state.fips, state);
      zipIndex.push([
        zip,
        "state",
        [
          [
            state.fips,
            shareBps(primaryCounty.landPart, primaryCounty.zctaLand),
          ],
        ],
      ]);
      continue;
    }
    coverage.uncovered += 1;
    zipIndex.push([zip, "uncovered", []]);
  }

  // Nearby candidate pools for every pool origin, grid-bucketed so
  // the build never compares all 7,579 x 7,579 pairs.
  const grid = new Map<string, PlaceCost[]>();
  const cellKey = (lat: number, lon: number) =>
    `${Math.floor(lat / 1.6)}:${Math.floor(lon / 2.4)}`;
  for (const cost of pool) {
    const key = cellKey(cost.place.lat, cost.place.lon);
    const bucket = grid.get(key) ?? [];
    bucket.push(cost);
    grid.set(key, bucket);
  }
  interface Candidate extends NearbyCandidate {
    cost: PlaceCost;
  }
  const nearby: [
    string,
    number,
    number,
    [string, number, number, number, number, number, number, number][],
  ][] = [];
  for (const origin of pool) {
    const candidates: Candidate[] = [];
    const latCell = Math.floor(origin.place.lat / 1.6);
    const lonCell = Math.floor(origin.place.lon / 2.4);
    for (let dLat = -1; dLat <= 1; dLat += 1) {
      for (let dLon = -1; dLon <= 1; dLon += 1) {
        for (const cost of grid.get(`${latCell + dLat}:${lonCell + dLon}`) ??
          []) {
          if (cost.place.geoid === origin.place.geoid) continue;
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
            monthlyDeltaCents:
              cost.monthly.totalCents - origin.monthly.totalCents,
            relativeMoeBps: cost.relativeMoeBps,
            cost,
          });
        }
      }
    }
    const selection = selectNearby(candidates, {
      originState: origin.place.state,
      maxDeltaCents: -NEARBY_MIN_MONTHLY_SAVING_CENTS,
    });
    const radiusIndex = NEARBY_RADIUS_STEPS_MILES.indexOf(
      selection.radiusMiles,
    );
    const fartherRadiusMiles =
      radiusIndex >= 0 && radiusIndex < NEARBY_RADIUS_STEPS_MILES.length - 1
        ? (NEARBY_RADIUS_STEPS_MILES[radiusIndex + 1] ?? 0)
        : 0;
    const tier = (rows: Candidate[]) =>
      sortNearby(rows).slice(0, NEARBY_CANDIDATE_POOL_PER_TIER);
    const poolRows = [
      ...tier(
        candidates.filter(
          (candidate) => candidate.distanceMiles <= selection.radiusMiles,
        ),
      ),
      ...(fartherRadiusMiles > 0
        ? tier(
            candidates.filter(
              (candidate) =>
                candidate.distanceMiles > selection.radiusMiles &&
                candidate.distanceMiles <= fartherRadiusMiles,
            ),
          )
        : []),
    ];
    nearby.push([
      origin.place.geoid,
      selection.radiusMiles,
      fartherRadiusMiles,
      poolRows.map((candidate) => {
        const drivers = costDriverDeltas(
          candidate.cost.monthly,
          origin.monthly,
        );
        return [
          candidate.cost.place.geoid,
          Math.round(candidate.distanceMiles * 10),
          candidate.cost.monthly.totalCents,
          candidate.monthlyDeltaCents,
          drivers.priceCents,
          drivers.taxCents,
          drivers.insuranceCents,
          drivers.maintenanceCents,
        ] as [string, number, number, number, number, number, number, number];
      }),
    ]);
  }

  const sourceRecord = (key: OriginKey, rowCount: number) => ({
    sourceId: ORIGINS[key].sourceId,
    source: key,
    vintage: ORIGINS[key].vintage,
    originUrl: ORIGINS[key].url,
    contentHash: fetched[key].sha256,
    originBytes: buffers[key].length,
    rowCount,
    retrievedAt: fetched[key].retrievedAt,
    retrievalMethod: fetched[key].retrievalMethod,
    license: licenseRecordFor(ORIGINS[key].sourceId),
  });
  const transcribedRecord = (
    source: string,
    sourceId: string,
    vintage: string,
    originUrl: string,
    values: unknown,
    rowCount: number,
  ) => ({
    sourceId,
    source,
    vintage,
    originUrl,
    contentHash: sha256Hex(Buffer.from(JSON.stringify(values))),
    rowCount,
    retrievedAt:
      expectedByKey.get(source)?.retrievedAt ??
      process.env.CULDEI_RETRIEVED_AT ??
      new Date().toISOString().slice(0, 10),
    retrievalMethod: "transcribed" as const,
    license: licenseRecordFor(sourceId),
  });

  const snapshot = {
    schemaVersion: 1,
    status: "seed-evidence",
    runtimeDisplay:
      "Reaches runtime only through the published DynamoDB seed " +
      "(snapshot evidence-2027-01-01-v3); before that reseed " +
      "publishes, runtime serves the v2 snapshot or labeled sample " +
      "seeds and ZIP coverage stays at the v2 level.",
    issue: 123,
    retrievedAt: oldestRetrievedAt(
      Object.values(fetched).map((origin) => origin.retrievedAt),
    ),
    generatedBy: "scripts/build-pool-evidence.ts",
    method: {
      pool:
        "Gazetteer FUNCSTAT A plus B (partially consolidated " +
        "city-county governments; Lafayette and Baton Rouge, LA) " +
        "plus F (consolidated-government balance entities such " +
        "as Indianapolis and Nashville-Davidson) with a valid " +
        "ACS 2020-2024 " +
        "B25077 median, relative MOE at most 30%, at least 500 " +
        "owner-occupied units (B25003), a computable hybrid " +
        "modelled price, and resolved tax, insurance, and " +
        "utilities anchors. Census-designated places are excluded.",
      modelledPrice:
        "ACS 2020-2024 median trended to FHFA county HPI 2025 by " +
        "the ratified period-average hybrid anchor, county growth " +
        "weighted by owner-occupied units per place-county part. " +
        "County records trend by their own county; state records " +
        "by owner-unit-weighted counties in the state (counties " +
        "with a complete HPI series must cover at least 90% of " +
        "owner-occupied units).",
      taxAnchor:
        "ACS B25103 median real estate taxes paid; place when its " +
        "relative MOE is at most 15%, else county (owner-unit " +
        "weighted across counties), state, national.",
      insuranceAnchor:
        "ACS B25141 with-mortgage interpolated median; place when " +
        "the median-bin count relative MOE is at most 30%, else " +
        "county (weighted), state, national. Top-censored medians " +
        "fall through.",
      utilities:
        "ACS B25132/B25133/B25134/B25135 charged-household " +
        "interpolated medians: electricity + gas-or-other-fuel " +
        "(gas when at least 25% of occupied units are charged " +
        "for gas at the primary geography, else other fuel; never " +
        "both) + water/sewer + $23 trash + $85 internet national " +
        "anchors. Place level only at 5,000+ occupied units, else " +
        "primary county, state, national, resolved per component; " +
        "top-censored or wide-MOE components fall through to the " +
        "next geography.",
      zipResolution:
        "Census 2020 ZCTA relationship files. A ZCTA intersecting " +
        "qualifying pool places (land part above zero) offers " +
        "those places alphabetically: one resolves by name, two " +
        "or more are a user choice with no preselect and no cost, " +
        "popularity, or land-share ordering. No pool place means " +
        "the largest-land-share county estimate, else the state " +
        "estimate, else honest uncovered. Land share only, never " +
        "population share, no majority gate, never a " +
        "nearest-place substitution, never a county wearing a " +
        "city name. ZIP is not ZCTA: PO-box, military, and new " +
        "ZIPs may have no ZCTA and stay uncovered.",
      nearby:
        "Per-origin candidate pool (up to eight same-radius plus " +
        "eight farther-annulus rows) under the ratified #128 " +
        "method, computed for every pool origin from pool " +
        "coordinates and scenario costs. County and state " +
        "fallback records carry no nearby list.",
      eligibility:
        "Pool, county, and state records are tool-only. The " +
        "eligibility indexable band on the 31 proposed launch " +
        "places is a data band fenced from page indexability: no " +
        "new place or ZIP pages, sitemap excludes places, " +
        "noindex unchanged.",
    },
    sources: [
      sourceRecord("gazetteer", gazetteer.length),
      sourceRecord("acsValue", valueRows.size),
      sourceRecord("acsTenure", tenureRows.size),
      sourceRecord("acsTax", taxRows.size),
      sourceRecord("acsInsurance", insuranceRows.size),
      sourceRecord("acsElectricity", electricityRows.size),
      sourceRecord("acsGas", gasRows.size),
      sourceRecord("acsWater", waterRows.size),
      sourceRecord("acsOtherFuel", otherFuelRows.size),
      sourceRecord("fhfa", fhfa.rows.length),
      sourceRecord("zctaPlace", zctaPlaceRows),
      sourceRecord("zctaCounty", zctaCountyRows),
      transcribedRecord(
        "rCpiURs",
        "bls-r-cpi-u-rs",
        "BLS R-CPI-U-RS annual averages 2020-2024, transcribed",
        "https://www.bls.gov/cpi/research-series/r-cpi-u-rs-home.htm",
        R_CPI_U_RS,
        Object.keys(R_CPI_U_RS).length,
      ),
      transcribedRecord(
        "trashSeed",
        "bls-ce",
        "BLS Consumer Expenditure Survey trash seed, transcribed 2027",
        "https://www.bls.gov/cex/",
        { trashMonthlyCents: TRASH_MONTHLY_CENTS },
        1,
      ),
      transcribedRecord(
        "internetSeed",
        "fcc-urs",
        "FCC Urban Rate Survey 2027 internet seed, transcribed",
        "https://www.fcc.gov/general/urban-rate-survey-data-resources",
        { internetMonthlyCents: INTERNET_MONTHLY_CENTS },
        1,
      ),
    ],
    poolFunnel: funnel,
    poolSize: pool.length,
    poolFuncstatB: pool
      .filter((cost) => cost.place.funcstat === "B")
      .map((cost) => `${cost.place.name}, ${cost.place.state}`),
    coverage: {
      ...coverage,
      countyRecords: usedCounties.size,
      stateRecords: usedStates.size,
      note:
        "Counts are over the 33,791 Census 2020 ZCTAs. USPS ZIPs " +
        "with no ZCTA (PO-box, military, new) are not in this " +
        "denominator and resolve uncovered at runtime.",
    },
    columns: {
      places:
        "geoid,id,name,state,funcstat,latMicrodegrees," +
        "lonMicrodegrees,acsMedianCents,relativeMoeBps," +
        "ownerOccupiedUnits,occupiedUnits,modelledPriceCents," +
        "trendFactorBps,annualTaxCents,taxLevel," +
        "annualInsuranceCents,insuranceLevel," +
        "monthlyUtilitiesCents,utilitiesLevel",
      fallbacks:
        "fips,id,name,state,acsMedianCents,relativeMoeBps," +
        "ownerOccupiedUnits,modelledPriceCents,trendFactorBps," +
        "annualTaxCents,taxLevel,annualInsuranceCents," +
        "insuranceLevel,monthlyUtilitiesCents,utilitiesLevel",
      zipIndex:
        "zip,kind(single|choice|county|state|uncovered)," +
        "candidates[[geoidOrFips,landShareBps]] alphabetical " +
        "for places",
      nearby:
        "originGeoid,radiusMiles,fartherRadiusMiles(0=none)," +
        "rows[[candidateGeoid,distanceTenthsMile," +
        "monthlyOwningCents,monthlyDeltaCents,priceDriverCents," +
        "taxDriverCents,insuranceDriverCents," +
        "maintenanceDriverCents]]",
    },
    places: pool.map((cost) => [
      cost.place.geoid,
      cost.id,
      cost.place.name,
      cost.place.state,
      cost.place.funcstat,
      Math.round(cost.place.lat * 1_000_000),
      Math.round(cost.place.lon * 1_000_000),
      cost.acsMedianCents,
      cost.relativeMoeBps,
      cost.ownerOccupiedUnits,
      cost.occupiedUnits,
      cost.modelledPriceCents,
      cost.trendFactorBps,
      cost.annualTaxCents,
      cost.taxLevel,
      cost.annualInsuranceCents,
      cost.insuranceLevel,
      cost.monthlyUtilitiesCents,
      cost.utilitiesLevel,
    ]),
    counties: [...usedCounties.values()]
      .sort((a, b) => a.fips.localeCompare(b.fips))
      .map((record) => [
        record.fips,
        record.id,
        record.name,
        record.state,
        record.acsMedianCents,
        record.relativeMoeBps,
        record.ownerOccupiedUnits,
        record.modelledPriceCents,
        record.trendFactorBps,
        record.annualTaxCents,
        record.taxLevel,
        record.annualInsuranceCents,
        record.insuranceLevel,
        record.monthlyUtilitiesCents,
        record.utilitiesLevel,
      ]),
    states: [...usedStates.values()]
      .sort((a, b) => a.fips.localeCompare(b.fips))
      .map((record) => [
        record.fips,
        record.id,
        record.name,
        record.state,
        record.acsMedianCents,
        record.relativeMoeBps,
        record.ownerOccupiedUnits,
        record.modelledPriceCents,
        record.trendFactorBps,
        record.annualTaxCents,
        record.taxLevel,
        record.annualInsuranceCents,
        record.insuranceLevel,
        record.monthlyUtilitiesCents,
        record.utilitiesLevel,
      ]),
    zipIndex,
    nearby,
  };

  writeFileSync("data/pool-evidence.json", JSON.stringify(snapshot) + "\n");
  const lafayette = pool.find((cost) => cost.place.geoid === "2240735");
  console.log(
    JSON.stringify(
      {
        poolSize: pool.length,
        funnel,
        funcstatB: snapshot.poolFuncstatB,
        coverage: snapshot.coverage,
        zip70506: zipIndex.find(([zip]) => zip === "70506"),
        lafayetteModelledCents: lafayette?.modelledPriceCents,
        hamburg: pool
          .filter((cost) => cost.id === "hamburg-nj")
          .map((cost) => ({
            modelled: cost.modelledPriceCents,
            tax: cost.annualTaxCents,
            insurance: cost.annualInsuranceCents,
            utilities: cost.monthlyUtilitiesCents,
            utilitiesLevel: cost.utilitiesLevel,
          })),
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
