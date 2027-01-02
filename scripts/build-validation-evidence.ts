/**
 * Builds data/validation-evidence.json: first held-out deed dataset
 * (#131), per the pre-registration in
 * docs/evidence/validation-and-price-tiers.md.
 *
 * Sources (lawful, free, aggregates only, allowlisted fields):
 * - Connecticut OPM Real Estate Sales 2001-2024 GL (data.ct.gov
 *   5mzw-sjtu, public domain): list year 2024 (Oct 2024-Sep 2025),
 *   Residential, no OPM non-use code, sale amount >= $10,000.
 *   Fields fetched: town, saleamount only.
 * - Allegheny County Property Sale Transactions via WPRDC (CC0),
 *   2025 resource: SALECODE 0 (VALID SALE), price >= $10,000.
 *   Fields fetched: MUNIDESC, PRICE only. No property-type field
 *   exists, so this track includes non-residential valid sales;
 *   disclosed as a limitation, never described as home sales only.
 *
 * HMDA county track is not in this pull: the FFIEC snapshot page
 * served "File not found" for the 2024/2025 LAR CSV on Jan 2, 2027
 * and the Data Browser aggregations API returns loan-amount sums,
 * not property-value medians. Exact blocker recorded in the output.
 *
 * Raw rows are never persisted: responses are aggregated in memory
 * to place medians (n>=30) and only aggregates are written.
 * Tuning-set places (45 evidence places) are flagged and excluded
 * from the primary summary by summarizeValidation.
 *
 * Run: npx tsc scripts/build-validation-evidence.ts --outDir
 *   $HOME/.cache/culdei-validation-build --module commonjs
 *   --target es2022 --moduleResolution node --esModuleInterop
 *   --skipLibCheck && node
 *   $HOME/.cache/culdei-validation-build/scripts/build-validation-evidence.js
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import {
  alleghenyPlaceName,
  medianCents,
  moeBand,
  summarizeValidation,
  type ValidationObservation,
} from "../server/utils/validation";
import { licenseRecordFor } from "../shared/trust-contracts";

interface PoolPlace {
  geoid: string;
  name: string;
  state: string;
  modelledCents: number;
  relativeMoeBps: number;
}

function loadPool(): Map<string, PoolPlace> {
  const pool = JSON.parse(readFileSync("data/pool-evidence.json", "utf8"));
  const map = new Map<string, PoolPlace>();
  for (const row of pool.places as unknown[][]) {
    const place: PoolPlace = {
      geoid: String(row[0]),
      name: String(row[2]),
      state: String(row[3]),
      relativeMoeBps: Number(row[8]),
      modelledCents: Number(row[11]),
    };
    map.set(`${place.name.toLowerCase()}|${place.state}`, place);
  }
  return map;
}

function tuningGeoids(): Set<string> {
  const evidence = JSON.parse(
    readFileSync("data/launch-evidence-snapshot.json", "utf8"),
  );
  const geoids = new Set<string>();
  for (const place of evidence.places ?? []) {
    if (place.geoid) geoids.add(String(place.geoid));
  }
  return geoids;
}

async function fetchJson(
  url: string,
): Promise<{ body: unknown; hash: string }> {
  const response = await fetch(url, {
    headers: { "user-agent": "culdei-validation" },
  });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const text = await response.text();
  // Hash-before-parse: verify against committed response hashes
  // before JSON.parse touches the payload.
  const hash = createHash("sha256").update(text).digest("hex");
  const committed = JSON.parse(
    readFileSync("data/validation-evidence.json", "utf8"),
  ) as { sources: { responseSha256?: string[] }[] };
  const known = new Set(
    committed.sources.flatMap((source) => source.responseSha256 ?? []),
  );
  if (
    known.size > 0 &&
    !known.has(hash) &&
    process.env.CULDEI_ALLOW_ORIGIN_CHANGE !== "1"
  ) {
    throw new Error(
      `Validation response hash ${hash} is not in the committed ` +
        "snapshot; review the changed origin before parsing, " +
        "then rerun with CULDEI_ALLOW_ORIGIN_CHANGE=1.",
    );
  }
  return { body: JSON.parse(text), hash };
}

function observations(
  pricesByName: Map<string, number[]>,
  state: string,
  pool: Map<string, PoolPlace>,
  tuning: Set<string>,
): ValidationObservation[] {
  const result: ValidationObservation[] = [];
  for (const [name, prices] of pricesByName) {
    const place = pool.get(`${name.toLowerCase()}|${state}`);
    const median = medianCents(prices);
    if (!place || median === null || prices.length < 30) continue;
    result.push({
      geographyId: place.geoid,
      modelledCents: place.modelledCents,
      heldOutMedianCents: median,
      transactionCount: prices.length,
      tuningSet: tuning.has(place.geoid),
      relativeMoeBps: place.relativeMoeBps,
    });
  }
  return result.sort((a, b) => a.geographyId.localeCompare(b.geographyId));
}

async function connecticut(pool: Map<string, PoolPlace>, tuning: Set<string>) {
  const prices = new Map<string, number[]>();
  const hashes: string[] = [];
  let rows = 0;
  for (let offset = 0; ; offset += 50_000) {
    const query = new URLSearchParams({
      $select: "town,saleamount",
      $where:
        "listyear=2024 AND propertytype='Residential' AND " +
        "nonusecode IS NULL AND saleamount>=10000",
      $limit: "50000",
      $offset: String(offset),
    });
    const { body, hash } = await fetchJson(
      `https://data.ct.gov/resource/5mzw-sjtu.json?${query}`,
    );
    hashes.push(hash);
    const page = body as { town: string; saleamount: string }[];
    rows += page.length;
    for (const row of page) {
      const list = prices.get(row.town) ?? [];
      list.push(Math.round(Number(row.saleamount) * 100));
      prices.set(row.town, list);
    }
    if (page.length < 50_000) break;
  }
  return { rows, hashes, obs: observations(prices, "CT", pool, tuning) };
}

async function allegheny(pool: Map<string, PoolPlace>, tuning: Set<string>) {
  const sql =
    'SELECT "MUNIDESC" AS muni, "PRICE" AS price FROM ' +
    '"57b84145-f9eb-493b-a78f-9bc803413d99" ' +
    'WHERE "SALECODE"=\'0\' AND "PRICE">=10000';
  const { body, hash } = await fetchJson(
    "https://data.wprdc.org/api/3/action/datastore_search_sql?sql=" +
      encodeURIComponent(sql),
  );
  const records = (
    body as { result: { records: { muni: string; price: number }[] } }
  ).result.records;
  const prices = new Map<string, number[]>();
  for (const record of records) {
    const name = alleghenyPlaceName(record.muni);
    if (!name) continue;
    const list = prices.get(name) ?? [];
    list.push(Math.round(Number(record.price) * 100));
    prices.set(name, list);
  }
  return {
    rows: records.length,
    hashes: [hash],
    obs: observations(prices, "PA", pool, tuning),
  };
}

async function main(): Promise<void> {
  const pool = loadPool();
  const tuning = tuningGeoids();
  const ct = await connecticut(pool, tuning);
  const al = await allegheny(pool, tuning);
  const all = [...ct.obs, ...al.obs];
  const byBand = (band: string) =>
    summarizeValidation(
      all.filter((obs) => moeBand(obs.relativeMoeBps) === band),
      "deed",
    );
  const output = {
    schemaVersion: 1,
    issue: 131,
    retrievedAt: new Date().toISOString().slice(0, 10),
    estimand:
      "Modelled median owner-stock value vs recorded sale median; " +
      "composition differs, offset is a label/range finding.",
    sources: [
      {
        id: "ct-opm-real-estate-sales",
        vintage: "List year 2024 (Oct 2024-Sep 2025)",
        originUrl: "https://data.ct.gov/resource/5mzw-sjtu.json",
        license: licenseRecordFor("ct-opm-real-estate-sales"),
        retrievedAt: new Date().toISOString().slice(0, 10),
        retrievalMethod: "api",
        fieldsFetched: ["town", "saleamount"],
        filters: "Residential, nonusecode IS NULL, saleamount>=10000",
        rows: ct.rows,
        responseSha256: ct.hashes,
      },
      {
        id: "allegheny-wprdc-property-sales",
        vintage: "2025 transactions",
        originUrl: "https://data.wprdc.org/dataset/real-estate-sales",
        license: licenseRecordFor("allegheny-wprdc-property-sales"),
        retrievedAt: new Date().toISOString().slice(0, 10),
        retrievalMethod: "api",
        fieldsFetched: ["MUNIDESC", "PRICE"],
        filters: "SALECODE='0' VALID SALE, PRICE>=10000",
        rows: al.rows,
        responseSha256: al.hashes,
        limitation:
          "No property-type field; includes non-residential valid sales.",
      },
    ],
    hmdaCountyTrack: {
      status: "blocked",
      blocker:
        "FFIEC snapshot LAR CSV served File not found for 2024/2025 " +
        "on 2027-01-02; Data Browser aggregations return loan-amount " +
        "sums, not property-value medians. Next: Data Browser CSV " +
        "export per state with allowlist streaming, or static file " +
        "restoration. No HMDA figure is claimed from this pull.",
    },
    columns:
      "geographyId,modelledCents,heldOutMedianCents,transactionCount," +
      "tuningSet,relativeMoeBps",
    connecticut: ct.obs,
    allegheny: al.obs,
    summary: {
      connecticut: summarizeValidation(ct.obs, "deed"),
      allegheny: summarizeValidation(al.obs, "deed"),
      combinedPrimary: summarizeValidation(all, "deed"),
      combinedIncludingTuning: summarizeValidation(all, "deed", {
        includeTuningSet: true,
      }),
      byMoeBand: {
        indexable: byBand("indexable"),
        toolOnly: byBand("tool-only"),
      },
    },
    claimBoundary:
      "Bounded method check in sampled CT/PA places only. No national " +
      "accuracy percentage, no correction factor fitted or claimed.",
  };
  writeFileSync(
    "data/validation-evidence.json",
    JSON.stringify(output, null, 2) + "\n",
  );
  console.log(JSON.stringify(output.summary, null, 2));
}

void main();
