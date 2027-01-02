/**
 * Seeds a LOCAL DynamoDB (dynalite) with evidence snapshot items
 * and moves the publish pointer (ticket #125). Non-displayed.
 *
 * Refuses non-local endpoints: real provisioning is gated on
 * Donray approval in #141 and is a runbook step, not this script.
 *
 * Run dynalite first (throwaway, or the devDependency):
 *   npx dynalite --port 8000
 * Then:
 *   npm run data:seed-local
 * Env: DYNAMO_ENDPOINT (default http://127.0.0.1:8000),
 *      DYNAMO_TABLE (default culdei)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CuldeiRepository } from "../server/utils/dynamo";
import { DynamoHttpTransport } from "../server/utils/dynamo-http";
import {
  buildSeedItems,
  EVIDENCE_SNAPSHOT_ID,
  type EvidenceSnapshots,
} from "../server/utils/dynamo-seed";

async function main(): Promise<void> {
  const endpoint = process.env.DYNAMO_ENDPOINT ?? "http://127.0.0.1:8000";
  const host = new URL(endpoint).hostname;
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error(
      `Refusing non-local endpoint ${endpoint}: provisioning is gated on #141.`,
    );
  }
  const read = (name: string) =>
    JSON.parse(readFileSync(join(process.cwd(), "data", name), "utf8"));
  const snapshots: EvidenceSnapshots = {
    pool: read("pool-evidence.json"),
    launchEvidence: read("launch-evidence-snapshot.json"),
    launchSet: read("launch-set-proposal.json"),
    assumptions: read("assumptions-evidence.json"),
  };
  const transport = new DynamoHttpTransport({
    endpoint,
    region: "us-east-1",
    accessKeyId: "local-dummy-id-00001",
    secretAccessKey: "local-dummy-secret-0000000000000000001",
    tableName: process.env.DYNAMO_TABLE ?? "culdei",
  });
  await transport.createTable();
  const repo = new CuldeiRepository(transport);
  const items = buildSeedItems(snapshots);
  // Seed v3 is 52k items: bounded concurrency, pointer still last.
  for (let index = 0; index < items.length; index += 25) {
    await Promise.all(
      items.slice(index, index + 25).map((item) => repo.putItem(item)),
    );
  }
  const published = await repo.publishSnapshot(EVIDENCE_SNAPSHOT_ID);
  const current = await repo.resolveCurrentSnapshot(new Date());
  console.log(
    `Seeded ${items.length} items, snapshot ${EVIDENCE_SNAPSHOT_ID}, ` +
      `publish ${published ? "moved" : "already current/racing"}, ` +
      `manifests ${current?.manifests.length ?? 0}, stale ${current?.stale}.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
