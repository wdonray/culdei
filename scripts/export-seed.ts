/**
 * Exports DynamoDB seed items for snapshot v4 (#187 tiers over the v3 pool).
 *
 * Output defaults to ~/workspace/culdei-seed-v4/ (outside the repo;
 * the export is a load artifact, snapshots in data/ stay the source
 * of truth):
 *   items.jsonl.gz       one marshaled PutItem payload per line, gzipped
 *   publish-pointer.json the pointer item, written last
 *   manifest.json        counts, coverage, load order
 *   publish-seed.py      scripted publisher (PutItem, concurrent,
 *                        resumable, pointer last; the publisher IAM
 *                        policy allows PutItem and denies
 *                        BatchWriteItem, and ~52k items would need
 *                        ~2,100 batch files)
 *
 *   npm run data:export-seed [-- --out <dir>] [--validate-only]
 *
 * No credentials are read or written by this script.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  assertItemSize,
  assertNoPersonalFinanceFields,
  publishPointerToItem,
  type DynamoItem,
} from "../server/utils/dynamo";
import { marshalItem } from "../server/utils/dynamo-http";
import {
  buildSeedItems,
  EVIDENCE_SNAPSHOT_ID,
  PREVIOUS_EVIDENCE_SNAPSHOT_ID,
  type EvidenceSnapshots,
  type PoolEvidence,
} from "../server/utils/dynamo-seed";
import { validateSnapshot } from "../server/utils/evidence-refresh";

export const BATCH_WRITE_MAX = 25;

export function chunkItems<T>(
  items: readonly T[],
  size = BATCH_WRITE_MAX,
): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

export function batchWritePayload(
  tableName: string,
  items: readonly DynamoItem[],
): Record<string, unknown> {
  return {
    [tableName]: items.map((item) => ({
      PutRequest: { Item: marshalItem(item) },
    })),
  };
}

export function itemCountsByType(
  items: readonly DynamoItem[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    counts[item.itemType] = (counts[item.itemType] ?? 0) + 1;
  }
  return counts;
}

/**
 * Fail-closed export validation: exact counts against the pool
 * evidence, Hamburg golden anchors, ZIP 70506 Lafayette + Scott
 * choice, no personal-finance fields, item size guard.
 */
export function validateSeedItems(
  items: readonly DynamoItem[],
  pool?: PoolEvidence,
): string[] {
  const issues: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const key = `${item.pk}\u0000${item.sk}`;
    if (seen.has(key)) issues.push(`duplicate key ${item.pk} ${item.sk}`);
    seen.add(key);
    try {
      assertNoPersonalFinanceFields(item);
      assertItemSize(item);
    } catch (error) {
      issues.push((error as Error).message);
    }
  }
  const counts = itemCountsByType(items);
  const places = items.filter((item) => item.itemType === "place");
  const poolPlaces = places.filter((item) => item.geography === "place");
  const countyPlaces = places.filter((item) => item.geography === "county");
  const statePlaces = places.filter((item) => item.geography === "state");
  if (pool) {
    const expected: Record<string, number> = {
      place: pool.places.length + pool.counties.length + pool.states.length,
      nearby: pool.places.length,
      "zip-index": pool.zipIndex.length,
      "coverage-summary": 1,
      "launch-membership": 31,
      assumption: 6,
    };
    for (const [type, count] of Object.entries(expected)) {
      if (counts[type] !== count) {
        issues.push(
          `expected ${count} ${type} items, got ${counts[type] ?? 0}`,
        );
      }
    }
    if (poolPlaces.length !== pool.poolSize) {
      issues.push(
        `expected ${pool.poolSize} pool places, got ${poolPlaces.length}`,
      );
    }
    if (countyPlaces.length !== pool.coverage.countyRecords) {
      issues.push(
        `expected ${pool.coverage.countyRecords} county records, got ${countyPlaces.length}`,
      );
    }
    if (statePlaces.length !== pool.coverage.stateRecords) {
      issues.push(
        `expected ${pool.coverage.stateRecords} state records, got ${statePlaces.length}`,
      );
    }
    if ((counts["snapshot-manifest"] ?? 0) < pool.sources.length) {
      issues.push("pool source manifests missing");
    }
    if ((counts["name-index"] ?? 0) === 0) issues.push("name shards missing");
    if ((counts["geo-index"] ?? 0) === 0) issues.push("geo shards missing");
  }
  const hamburg = places.find((item) => item.placeId === "hamburg-nj");
  if (!hamburg) issues.push("hamburg-nj place missing");
  else {
    if (hamburg.zip !== "07419") issues.push("hamburg-nj zip missing");
    if (hamburg.modeledPriceCents !== 33_615_303) {
      issues.push("hamburg-nj modelled price moved from the golden");
    }
    if (hamburg.monthlyUtilitiesCents !== 40_872) {
      issues.push("hamburg-nj utilities moved from the golden");
    }
    if (hamburg.tierLowerCents !== 26_016_258 || hamburg.tierHigherCents !== 45_342_963) {
      issues.push("hamburg-nj tier prices moved from the golden");
    }
    if (hamburg.eligibilityStatus !== "tool-only") {
      issues.push("hamburg-nj must stay tool-only");
    }
  }
  const indexable = places.filter(
    (item) => item.eligibilityStatus === "indexable",
  );
  if (indexable.length !== 31) {
    issues.push(`expected 31 indexable-band places, got ${indexable.length}`);
  }
  for (const place of places) {
    if (typeof place.monthlyUtilitiesCents !== "number") {
      issues.push(`utilities missing for ${String(place.placeId)}`);
    }
    if (
      typeof place.priceRangeLowCents !== "number" ||
      typeof place.modeledPriceCents !== "number" ||
      typeof place.priceRangeHighCents !== "number" ||
      !(
        place.priceRangeLowCents < place.modeledPriceCents &&
        place.modeledPriceCents < place.priceRangeHighCents
      )
    ) {
      issues.push(`price range invalid for ${String(place.placeId)}`);
    }
    const tierFields = [place.tierLowerCents, place.tierHigherCents, place.tierBand];
    const tierPresent = tierFields.filter((v) => v !== null && v !== undefined).length;
    if (
      tierPresent !== 0 &&
      (tierPresent !== 3 ||
        typeof place.tierLowerCents !== "number" ||
        typeof place.tierHigherCents !== "number" ||
        typeof place.modeledPriceCents !== "number" ||
        !(place.tierLowerCents < place.modeledPriceCents && place.modeledPriceCents < place.tierHigherCents))
    ) {
      issues.push(`tier prices invalid for ${String(place.placeId)}`);
    }
    if (
      (place.geography === "county" || place.geography === "state") &&
      (place.gsi2pk !== undefined || place.eligibilityStatus !== "tool-only")
    ) {
      issues.push(
        `fallback record ${String(place.placeId)} must stay tool-only and out of browse indexes`,
      );
    }
  }
  const zip70506 = items.find((item) => item.sk === "ZIP#70506");
  if (!zip70506) {
    issues.push("ZIP 70506 resolution missing");
  } else {
    const candidates = Array.isArray(zip70506.candidates)
      ? (zip70506.candidates as { name?: string }[])
      : [];
    const names = candidates.map((candidate) => candidate.name);
    if (zip70506.kind !== "choice" || names.join(",") !== "Lafayette,Scott") {
      issues.push(
        `ZIP 70506 must offer Lafayette and Scott as a choice, got ${String(zip70506.kind)} ${names.join(",")}`,
      );
    }
    if (zip70506.attributionSourceId !== "census-zcta-relationship") {
      issues.push("ZIP 70506 attribution source missing");
    }
  }
  const hamburgNearby = items.find(
    (item) => item.itemType === "nearby" && item.originPlaceId === "hamburg-nj",
  );
  const hamburgRows = Array.isArray(hamburgNearby?.rows)
    ? (hamburgNearby.rows as { name?: string }[])
    : [];
  const firstThree = hamburgRows.slice(0, 3).map((row) => row.name);
  if (firstThree.join(",") !== "Matamoras,Port Jervis,Franklin") {
    issues.push(`hamburg nearby first three moved: ${firstThree.join(",")}`);
  }
  return issues;
}

function main(): void {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf("--out");
  const outDir =
    outIndex >= 0 && args[outIndex + 1]
      ? args[outIndex + 1]!
      : join(homedir(), "workspace", "culdei-seed-v4");
  const tableName = process.env.CULDEI_DYNAMODB_TABLE ?? "culdei";
  const read = (name: string) =>
    JSON.parse(readFileSync(join(process.cwd(), "data", name), "utf8"));
  const snapshots: EvidenceSnapshots = {
    pool: read("pool-evidence.json"),
    launchEvidence: read("launch-evidence-snapshot.json"),
    launchSet: read("launch-set-proposal.json"),
    assumptions: read("assumptions-evidence.json"),
  };
  // Publish gate (#122): pool and launch snapshots must pass
  // schema, license-allowlist, and staleness validation before
  // any seed item is built. Validation failures cannot be
  // accepted away here.
  const gateIssues = [
    ...validateSnapshot("pool-evidence", snapshots.pool, new Date()),
    ...validateSnapshot(
      "launch-evidence",
      snapshots.launchEvidence,
      new Date(),
    ),
    ...validateSnapshot(
      "assumptions-evidence",
      snapshots.assumptions,
      new Date(),
    ),
  ];
  if (gateIssues.length > 0) {
    console.error(
      `Seed publish gate failed:\n- ${gateIssues
        .map((issue) => `[${issue.code}] ${issue.message}`)
        .join("\n- ")}`,
    );
    process.exit(1);
  }
  const items = buildSeedItems(snapshots);
  const issues = validateSeedItems(items, snapshots.pool);
  if (issues.length > 0) {
    console.error(`Seed validation failed:\n- ${issues.join("\n- ")}`);
    process.exit(1);
  }
  const pointer = publishPointerToItem({
    currentSnapshotId: EVIDENCE_SNAPSHOT_ID,
    previousSnapshotId: PREVIOUS_EVIDENCE_SNAPSHOT_ID,
    version: 3,
  });
  if (args.includes("--validate-only")) {
    console.log(
      `Seed valid: ${items.length} items, snapshot ${EVIDENCE_SNAPSHOT_ID}, ` +
        `coverage ${JSON.stringify(snapshots.pool.coverage)}.`,
    );
    return;
  }
  mkdirSync(outDir, { recursive: true });
  const itemsJsonl =
    items.map((item) => JSON.stringify(marshalItem(item))).join("\n") + "\n";
  // Integrity digest over the uncompressed payload; publish-seed.py
  // refuses to load an export whose bytes do not match.
  const itemsSha256 = createHash("sha256").update(itemsJsonl).digest("hex");
  writeFileSync(join(outDir, "items.jsonl.gz"), gzipSync(itemsJsonl));
  writeFileSync(
    join(outDir, "publish-pointer.json"),
    `${JSON.stringify(marshalItem(pointer), null, 1)}\n`,
  );
  copyFileSync(
    join(process.cwd(), "scripts", "publish-seed.py"),
    join(outDir, "publish-seed.py"),
  );
  writeFileSync(
    join(outDir, "manifest.json"),
    `${JSON.stringify(
      {
        snapshotId: EVIDENCE_SNAPSHOT_ID,
        tableName,
        itemCount: items.length,
        itemsSha256,
        itemCountsByType: itemCountsByType(items),
        zipCoverage: snapshots.pool.coverage,
        poolSize: snapshots.pool.poolSize,
        generatedFrom: [
          "data/pool-evidence.json",
          "data/launch-evidence-snapshot.json",
          "data/launch-set-proposal.json",
          "data/assumptions-evidence.json",
        ],
        previousSnapshotId: PREVIOUS_EVIDENCE_SNAPSHOT_ID,
        loadOrder:
          "python3 publish-seed.py --validate-only, then " +
          "python3 publish-seed.py (PutItem concurrent and " +
          "resumable, publish pointer last with version condition). " +
          "Rollback: python3 publish-seed.py --rollback.",
      },
      null,
      1,
    )}\n`,
  );
  console.log(
    `Exported ${items.length} items to ${outDir} ` +
      `(snapshot ${EVIDENCE_SNAPSHOT_ID}, pointer last via publish-seed.py).`,
  );
}

if (process.argv[1]?.includes("export-seed")) main();
