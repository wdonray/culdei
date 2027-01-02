/**
 * Applies gated modeled quartile tier prices (#187) to
 * data/pool-evidence.json in place: appends
 * tierLowerCents, tierHigherCents, tierBand to every place,
 * county, and state tuple (nulls when the both-or-none MOE gate
 * in shared/price-tiers.ts suppresses the selector).
 *
 * Quartiles are ACS 2020-2024 B25076/B25078 published estimates
 * trended by the same frozen factor as each record's median.
 * Idempotent: rerunning recomputes the same three fields and
 * refreshes the two source manifest entries. Research and
 * coverage: docs/evidence/price-tiers-ux.md.
 *
 * Run from the repo root:
 *   npx tsc scripts/apply-price-tiers.ts \
 *     --outDir $HOME/.cache/culdei-tiers-build \
 *     --module commonjs --target es2022 --moduleResolution node \
 *     --esModuleInterop --skipLibCheck
 *   node $HOME/.cache/culdei-tiers-build/scripts/apply-price-tiers.js [cacheDir]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { modelledTierPrices } from "../shared/price-tiers";
import { licenseRecordFor } from "../shared/trust-contracts";
import { fetchOriginChecked } from "./origin-fetch";

const ACS_BASE =
  "https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData";
const ORIGINS = {
  acsLowerQuartile: {
    file: "acsdt5y2024-b25076.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25076.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25076",
    sourceId: "census-acs",
  },
  acsUpperQuartile: {
    file: "acsdt5y2024-b25078.dat",
    url: `${ACS_BASE}/acsdt5y2024-b25078.dat`,
    vintage: "ACS 2020-2024 5-year estimates, table B25078",
    sourceId: "census-acs",
  },
} as const;

type Tuple = (string | number | null)[];

function parseAcsDat(text: string): Map<string, [number, number]> {
  const rows = new Map<string, [number, number]>();
  for (const line of text.split("\n")) {
    const parts = line.trim().split("|");
    if (parts.length !== 3 || !parts[0]?.includes("US")) continue;
    const estimate = Number(parts[1]);
    const moe = Number(parts[2]);
    if (Number.isFinite(estimate) && Number.isFinite(moe)) {
      rows.set(parts[0], [estimate, moe]);
    }
  }
  return rows;
}

async function main(): Promise<void> {
  const cacheDir = process.argv[2] ?? join(homedir(), ".cache/culdei-tiers");
  const pool = JSON.parse(readFileSync("data/pool-evidence.json", "utf8")) as {
    columns: Record<string, string>;
    method: Record<string, string>;
    sources: Record<string, unknown>[];
    places: Tuple[];
    counties: Tuple[];
    states: Tuple[];
  };
  const fetched: Record<string, Awaited<ReturnType<typeof fetchOriginChecked>>> =
    {};
  const tables: Record<string, Map<string, [number, number]>> = {};
  for (const [key, origin] of Object.entries(ORIGINS)) {
    fetched[key] = await fetchOriginChecked(cacheDir, origin);
    tables[key] = parseAcsDat(fetched[key].buffer.toString("utf8"));
  }
  const lower = tables.acsLowerQuartile!;
  const higher = tables.acsUpperQuartile!;

  const apply = (
    rows: Tuple[],
    geoPrefix: string,
    medianCentsIndex: number,
    trendIndex: number,
    tierIndex: number,
  ): { available: number; indexable: number } => {
    let available = 0;
    let indexable = 0;
    for (const row of rows) {
      const geoId = `${geoPrefix}US${row[0]}`;
      const lo = lower.get(geoId);
      const hi = higher.get(geoId);
      const medianCents = row[medianCentsIndex] as number;
      const tiers =
        lo && hi
          ? modelledTierPrices(
              { estimateDollars: lo[0], moeDollars: lo[1] },
              // Median MOE is not part of the gate; the median
              // estimate anchors ordering only.
              { estimateDollars: medianCents / 100, moeDollars: 0 },
              { estimateDollars: hi[0], moeDollars: hi[1] },
              row[trendIndex] as number,
            )
          : null;
      row.length = tierIndex;
      row.push(
        tiers?.lowerCents ?? null,
        tiers?.higherCents ?? null,
        tiers?.band ?? null,
      );
      if (tiers) {
        available += 1;
        if (tiers.band === "indexable") indexable += 1;
      }
    }
    return { available, indexable };
  };

  const places = apply(pool.places, "1600000", 7, 12, 19);
  const counties = apply(pool.counties, "0500000", 4, 8, 15);
  const states = apply(pool.states, "0400000", 4, 8, 15);

  const suffix = ",tierLowerCents,tierHigherCents,tierBand";
  for (const key of ["places", "fallbacks"]) {
    if (!pool.columns[key]?.endsWith(suffix)) {
      pool.columns[key] = `${pool.columns[key]}${suffix}`;
    }
  }
  pool.method.priceTiers =
    "Lower/higher tier prices are ACS 2020-2024 B25076/B25078 " +
    "published quartile values trended by the same frozen factor " +
    "as the median, shown only when both quartiles pass the " +
    "both-or-none gate (present, uncapped, ordered around the " +
    "median, relative MOE at most 30%; indexable band at most " +
    "15%). Suppressed records carry nulls and no selector. " +
    "Coverage and backtest: docs/evidence/price-tiers-ux.md.";

  for (const [key, origin] of Object.entries(ORIGINS)) {
    const entry = {
      sourceId: origin.sourceId,
      source: key,
      vintage: origin.vintage,
      originUrl: origin.url,
      contentHash: fetched[key]!.sha256,
      originBytes: fetched[key]!.buffer.length,
      rowCount: tables[key]!.size,
      retrievedAt: fetched[key]!.retrievedAt,
      license: licenseRecordFor(origin.sourceId),
      retrievalMethod: fetched[key]!.retrievalMethod,
    };
    const index = pool.sources.findIndex((source) => source.source === key);
    if (index >= 0) pool.sources[index] = entry;
    else pool.sources.push(entry);
  }

  writeFileSync("data/pool-evidence.json", JSON.stringify(pool) + "\n");
  console.log(JSON.stringify({ places, counties, states }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
