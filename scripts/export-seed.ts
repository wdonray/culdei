/**
 * Exports DynamoDB seed items as batch-write-ready JSON chunks
 * (tickets #140/#141). Output defaults to ~/workspace/culdei-seed/
 * (outside the repo; the export is a load artifact, snapshots in
 * data/ stay the source of truth). Each chunk file is a complete
 * `aws dynamodb batch-write-item --request-items` payload with at
 * most 25 PutRequests. The publish pointer is exported separately
 * and must be written last, after every chunk succeeds.
 *
 *   npm run data:export-seed [-- --out <dir>] [--validate-only]
 *
 * No credentials are read or written by this script.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
} from "../server/utils/dynamo-seed";

export const BATCH_WRITE_MAX = 25;

export function chunkItems<T>(items: readonly T[], size = BATCH_WRITE_MAX): T[][] {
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

export function validateSeedItems(items: readonly DynamoItem[]): string[] {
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
  const places = items.filter((item) => item.itemType === "place");
  if (places.length !== 45) issues.push(`expected 45 places, got ${places.length}`);
  const hamburg = places.find((item) => item.placeId === "hamburg-nj");
  if (!hamburg) issues.push("hamburg-nj place missing");
  else if (hamburg.zip !== "07419") issues.push("hamburg-nj zip missing");
  const manifests = items.filter(
    (item) => item.itemType === "snapshot-manifest",
  );
  if (manifests.length !== 7)
    issues.push(`expected 7 manifests, got ${manifests.length}`);
  const launch = items.filter((item) => item.itemType === "launch-membership");
  if (launch.length !== 31)
    issues.push(`expected 31 launch memberships, got ${launch.length}`);
  const assumptions = items.filter((item) => item.itemType === "assumption");
  if (assumptions.length !== 6)
    issues.push(`expected 6 assumptions, got ${assumptions.length}`);
  const indexable = places.filter(
    (item) => item.eligibilityStatus === "indexable",
  );
  if (indexable.length !== 31)
    issues.push(`expected 31 indexable-band places, got ${indexable.length}`);
  if (hamburg?.eligibilityStatus !== "tool-only")
    issues.push("hamburg-nj must stay tool-only");
  for (const place of places) {
    if (typeof place.monthlyUtilitiesCents !== "number")
      issues.push(`utilities missing for ${String(place.placeId)}`);
    if (
      typeof place.priceRangeLowCents !== "number" ||
      typeof place.modeledPriceCents !== "number" ||
      typeof place.priceRangeHighCents !== "number" ||
      !(
        place.priceRangeLowCents < place.modeledPriceCents &&
        place.modeledPriceCents < place.priceRangeHighCents
      )
    )
      issues.push(`price range invalid for ${String(place.placeId)}`);
  }
  // Nearby expansion (#128): every origin ships a candidate pool
  // beyond the displayed top five, and Hamburg (radius 25) must
  // carry farther-annulus rows or the farther tier cannot render.
  const nearbyItems = items.filter((item) => item.itemType === "nearby");
  if (nearbyItems.length !== 45)
    issues.push(`expected 45 nearby items, got ${nearbyItems.length}`);
  for (const item of nearbyItems) {
    const rows = Array.isArray(item.rows) ? item.rows : [];
    if (rows.length < 3)
      issues.push(`nearby pool too small for ${String(item.originPlaceId)}`);
  }
  const hamburgNearby = nearbyItems.find(
    (item) => item.originPlaceId === "hamburg-nj",
  );
  const hamburgRows = Array.isArray(hamburgNearby?.rows)
    ? (hamburgNearby.rows as { distanceTenthsMile?: unknown }[])
    : [];
  if (
    !hamburgRows.some(
      (row) =>
        typeof row.distanceTenthsMile === "number" &&
        row.distanceTenthsMile > 250 &&
        row.distanceTenthsMile <= 500,
    )
  ) {
    issues.push("hamburg-nj nearby pool has no farther-tier rows");
  }
  return issues;
}

function main(): void {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf("--out");
  const outDir =
    outIndex >= 0 && args[outIndex + 1]
      ? args[outIndex + 1]!
      : join(homedir(), "workspace", "culdei-seed");
  const tableName = process.env.CULDEI_DYNAMODB_TABLE ?? "culdei";
  const read = (name: string) =>
    JSON.parse(readFileSync(join(process.cwd(), "data", name), "utf8"));
  const snapshots: EvidenceSnapshots = {
    nearby: read("nearby-evidence.json"),
    launchEvidence: read("launch-evidence-snapshot.json"),
    launchSet: read("launch-set-proposal.json"),
    assumptions: read("assumptions-evidence.json"),
  };
  const items = buildSeedItems(snapshots);
  const issues = validateSeedItems(items);
  if (issues.length > 0) {
    console.error(`Seed validation failed:\n- ${issues.join("\n- ")}`);
    process.exit(1);
  }
  const pointer = publishPointerToItem({
    currentSnapshotId: EVIDENCE_SNAPSHOT_ID,
    previousSnapshotId: PREVIOUS_EVIDENCE_SNAPSHOT_ID,
    version: 2,
  });
  if (args.includes("--validate-only")) {
    console.log(
      `Seed valid: ${items.length} items, snapshot ${EVIDENCE_SNAPSHOT_ID}.`,
    );
    return;
  }
  mkdirSync(outDir, { recursive: true });
  const chunks = chunkItems(items);
  chunks.forEach((chunk, index) => {
    const name = `batch-${String(index + 1).padStart(2, "0")}.json`;
    writeFileSync(
      join(outDir, name),
      `${JSON.stringify(batchWritePayload(tableName, chunk), null, 1)}\n`,
    );
  });
  writeFileSync(
    join(outDir, "publish-pointer.json"),
    `${JSON.stringify(
      batchWritePayload(tableName, [pointer]),
      null,
      1,
    )}\n`,
  );
  writeFileSync(
    join(outDir, "manifest.json"),
    `${JSON.stringify(
      {
        snapshotId: EVIDENCE_SNAPSHOT_ID,
        tableName,
        itemCount: items.length,
        chunkCount: chunks.length,
        chunkMaxItems: BATCH_WRITE_MAX,
        generatedFrom: [
          "data/nearby-evidence.json",
          "data/launch-evidence-snapshot.json",
          "data/launch-set-proposal.json",
          "data/assumptions-evidence.json",
        ],
        previousSnapshotId: PREVIOUS_EVIDENCE_SNAPSHOT_ID,
        loadOrder:
          "batch-*.json in order, verify UnprocessedItems empty, then publish-pointer.json last",
      },
      null,
      1,
    )}\n`,
  );
  console.log(
    `Exported ${items.length} items in ${chunks.length} chunks to ${outDir} ` +
      `(snapshot ${EVIDENCE_SNAPSHOT_ID}, pointer last).`,
  );
}

if (process.argv[1]?.includes("export-seed")) main();
