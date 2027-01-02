/**
 * Builds data/redfin-validation-evidence.json (#131): Redfin Data
 * Center median sale price validation track.
 *
 * Legal gate (see server/utils/validation.ts): Redfin Data Center
 * downloads are free for non-commercial use only, with attribution
 * to Redfin. Culdei is currently non-commercial (no ads, affiliate
 * links, or paid placements) and this is internal validation only.
 * If monetization ever starts, remove this track and its evidence
 * file or get written Redfin commercial permission first.
 *
 * The bulk city/county CSVs are streamed line by line from
 * Redfin's public download bucket; raw rows are never persisted.
 * Only summary aggregates (signed/median-absolute/p90/within-band
 * shares and match counts) are written: no per-place Redfin
 * medians, no raw redistribution, no display, no blending into
 * the model, and no accuracy claim. Tracks are reported side by
 * side with deed/HMDA, never merged.
 *
 * Matching: city rows match pool places by name+state, county rows
 * match pool county records by name+state; duplicate pool keys are
 * excluded rather than silently picked. Latest published period
 * per geography, homes sold >= 30, tuning places excluded from
 * the primary city summary (launch places reported separately).
 *
 * Run: npx tsc scripts/build-redfin-validation.ts --outDir
 *   $HOME/.cache/culdei-redfin-build --module commonjs
 *   --target es2022 --moduleResolution node --esModuleInterop
 *   --skipLibCheck && node
 *   $HOME/.cache/culdei-redfin-build/scripts/build-redfin-validation.js
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { get } from "node:https";
import {
  createRedfinMedianParser,
  moeBand,
  redfinRegionKey,
  summarizeValidation,
  REDFIN_ATTRIBUTION,
  REDFIN_LEGAL_GATE,
  type RedfinMedianRow,
  type ValidationObservation,
} from "../server/utils/validation";

const BASE =
  "https://redfin-public-data.s3.us-west-2.amazonaws.com/redfin_data_center/housing_market/monthly";

interface Modelled {
  id: string;
  modelledCents: number;
  relativeMoeBps: number;
  tuningSet: boolean;
  launch: boolean;
}

function loadModelled(kind: "places" | "counties"): Map<string, Modelled> {
  const pool = JSON.parse(readFileSync("data/pool-evidence.json", "utf8"));
  const launchSet = JSON.parse(
    readFileSync("data/launch-set-proposal.json", "utf8"),
  );
  const launchIds = new Set<string>(
    (launchSet.ranking ?? [])
      .filter(
        (entry: { disposition: string }) => entry.disposition === "proposed",
      )
      .map((entry: { placeId: string }) => entry.placeId),
  );
  const evidence = JSON.parse(
    readFileSync("data/launch-evidence-snapshot.json", "utf8"),
  );
  const tuningIds = new Set<string>(
    (evidence.places ?? []).map((place: { placeId?: string; id?: string }) =>
      String(place.placeId ?? place.id ?? ""),
    ),
  );
  const map = new Map<string, Modelled>();
  const duplicates = new Set<string>();
  for (const row of pool[kind] as unknown[][]) {
    const isPlace = kind === "places";
    const id = String(row[1]);
    const name = String(row[2]);
    const state = String(row[3]);
    const key = `${name.toLowerCase()}|${state}`;
    if (map.has(key)) duplicates.add(key);
    map.set(key, {
      id,
      modelledCents: Number(isPlace ? row[11] : row[7]),
      relativeMoeBps: Number(isPlace ? row[8] : row[5]),
      tuningSet: tuningIds.has(id),
      launch: launchIds.has(id),
    });
  }
  for (const key of duplicates) map.delete(key);
  return map;
}

interface StreamResult {
  rowsScanned: number;
  bytes: number;
  sha256: string;
  latestPeriodEnd: string;
  observations: ValidationObservation[];
  launchObservations: ValidationObservation[];
  matched: number;
}

function streamTrack(
  url: string,
  modelled: Map<string, Modelled>,
): Promise<StreamResult> {
  return new Promise((resolve, reject) => {
    get(url, (response) => {
      if (response.statusCode !== 200) {
        reject(
          new Error(
            `Redfin download failed: HTTP ${response.statusCode} ${url}`,
          ),
        );
        response.resume();
        return;
      }
      const hash = createHash("sha256");
      let bytes = 0;
      let rowsScanned = 0;
      let buffer = "";
      let parseLine: ((line: string) => RedfinMedianRow | null) | null = null;
      const latestByKey = new Map<string, RedfinMedianRow>();
      const handleLine = (line: string) => {
        if (!parseLine) {
          parseLine = createRedfinMedianParser(line);
          return;
        }
        rowsScanned += 1;
        const row = parseLine(line);
        if (!row || row.medianSalePriceCents === null || !row.homesSold) return;
        const key = redfinRegionKey(row.regionName);
        if (!key || !modelled.has(key)) return;
        const existing = latestByKey.get(key);
        if (!existing || row.periodEnd > existing.periodEnd) {
          latestByKey.set(key, row);
        }
      };
      response.on("data", (chunk: Buffer) => {
        hash.update(chunk);
        bytes += chunk.length;
        buffer += chunk.toString("utf8");
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          handleLine(buffer.slice(0, newline).replace(/\r$/, ""));
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
        }
      });
      response.on("end", () => {
        if (buffer.trim()) handleLine(buffer);
        const observations: ValidationObservation[] = [];
        const launchObservations: ValidationObservation[] = [];
        let latestPeriodEnd = "";
        for (const [key, row] of latestByKey) {
          const target = modelled.get(key) as Modelled;
          if (row.periodEnd > latestPeriodEnd) latestPeriodEnd = row.periodEnd;
          const observation: ValidationObservation = {
            geographyId: target.id,
            modelledCents: target.modelledCents,
            heldOutMedianCents: row.medianSalePriceCents as number,
            transactionCount: row.homesSold as number,
            tuningSet: target.tuningSet,
            relativeMoeBps: target.relativeMoeBps,
          };
          observations.push(observation);
          if (target.launch) launchObservations.push(observation);
        }
        resolve({
          rowsScanned,
          bytes,
          sha256: hash.digest("hex"),
          latestPeriodEnd,
          observations,
          launchObservations,
          matched: latestByKey.size,
        });
      });
      response.on("error", reject);
    }).on("error", reject);
  });
}

async function main(): Promise<void> {
  const city = await streamTrack(
    `${BASE}/all_cities.csv`,
    loadModelled("places"),
  );
  console.log(
    `city: scanned ${city.rowsScanned}, matched ${city.matched}, period ${city.latestPeriodEnd}`,
  );
  const county = await streamTrack(
    `${BASE}/all_counties.csv`,
    loadModelled("counties"),
  );
  console.log(
    `county: scanned ${county.rowsScanned}, matched ${county.matched}, period ${county.latestPeriodEnd}`,
  );
  const byBand = (observations: ValidationObservation[]) =>
    Object.fromEntries(
      (["indexable", "tool-only", "unknown"] as const).map((band) => [
        band,
        summarizeValidation(
          observations.filter((obs) => moeBand(obs.relativeMoeBps) === band),
          "redfin",
        ),
      ]),
    );
  const output = {
    schemaVersion: 1,
    issue: 131,
    retrievedAt: new Date().toISOString().slice(0, 10),
    attribution: REDFIN_ATTRIBUTION,
    legalGate: REDFIN_LEGAL_GATE,
    estimand:
      "Modelled median owner-stock value (ACS 2020-2024 trended with FHFA through 2025) vs Redfin median sale price of homes that transacted in the latest published period. Composition and timing differ; offset is a label/range finding, never an accuracy claim and never blended with deed/HMDA tracks.",
    sources: [
      {
        geography: "city",
        originUrl: `${BASE}/all_cities.csv`,
        period: "Rolling 3 months, latest published per city",
        latestPeriodEnd: city.latestPeriodEnd,
        rowsScanned: city.rowsScanned,
        originBytes: city.bytes,
        sha256: city.sha256,
        matchedPlaces: city.matched,
      },
      {
        geography: "county",
        originUrl: `${BASE}/all_counties.csv`,
        period: "Calendar month, latest published per county",
        latestPeriodEnd: county.latestPeriodEnd,
        rowsScanned: county.rowsScanned,
        originBytes: county.bytes,
        sha256: county.sha256,
        matchedCounties: county.matched,
      },
    ],
    filters:
      "Latest period per region, median sale price NSA present, homes sold >= 30, name+state match to pool, duplicate pool keys excluded, tuning places excluded from primary city summary.",
    summary: {
      cityPrimary: summarizeValidation(city.observations, "redfin"),
      cityIncludingTuning: summarizeValidation(city.observations, "redfin", {
        includeTuningSet: true,
      }),
      cityLaunchPlaces: summarizeValidation(city.launchObservations, "redfin", {
        includeTuningSet: true,
      }),
      cityByMoeBand: byBand(city.observations),
      county: summarizeValidation(county.observations, "redfin", {
        includeTuningSet: true,
      }),
    },
    claimBoundary:
      "Internal non-commercial validation only. No national accuracy percentage, no correction factor fitted or claimed, no Redfin figure displayed or blended into the model.",
  };
  writeFileSync(
    "data/redfin-validation-evidence.json",
    `${JSON.stringify(output, null, 2)}\n`,
  );
  console.log(JSON.stringify(output.summary, null, 2));
}

void main();
