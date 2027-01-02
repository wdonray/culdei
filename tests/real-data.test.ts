import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_REQUEST } from "#shared/contracts";
import { attributionIssues } from "#shared/trust-contracts";
import { calculatePlace } from "../server/utils/calculation";
import {
  CuldeiRepository,
  InMemoryTransport,
  publishPointerToItem,
} from "../server/utils/dynamo";
import {
  buildSeedItems,
  EVIDENCE_SNAPSHOT_ID,
  priceRange,
} from "../server/utils/dynamo-seed";
import {
  listCoveredPlaces,
  listStatePlaces,
  resolvePlace,
  runtimeDataConfig,
  searchRuntimePlaces,
  setRepositoryForTests,
} from "../server/utils/runtime-data";
import { findPlace } from "../server/utils/places";
import {
  batchWritePayload,
  chunkItems,
  validateSeedItems,
} from "../scripts/export-seed";

const read = (name: string) =>
  JSON.parse(readFileSync(join(process.cwd(), "data", name), "utf8"));

let seededRepoPromise: Promise<CuldeiRepository> | null = null;
function seededRepository(): Promise<CuldeiRepository> {
  // Seed v3 is 52k items; build once per file, share read-only.
  seededRepoPromise ??= buildSeededRepository();
  return seededRepoPromise;
}
async function buildSeededRepository(): Promise<CuldeiRepository> {
  const repo = new CuldeiRepository(new InMemoryTransport());
  const items = buildSeedItems({
    pool: read("pool-evidence.json"),
    launchEvidence: read("launch-evidence-snapshot.json"),
    launchSet: read("launch-set-proposal.json"),
    assumptions: read("assumptions-evidence.json"),
  });
  for (const item of items) await repo.putItem(item);
  await repo.publishSnapshot(EVIDENCE_SNAPSHOT_ID);
  return repo;
}

afterEach(() => setRepositoryForTests(null));

describe("real-data display wiring (#140/#141)", () => {
  it(
    "computes the Hamburg real-data golden from the seeded snapshot",
    { timeout: 60_000 },
    async () => {
      setRepositoryForTests(await seededRepository());
      const resolved = await resolvePlace("hamburg-nj");
      expect(resolved?.place.dataMode).toBe("real");
      expect(resolved?.place.modeledPriceCents).toBe(33_615_303);
      expect(resolved?.place.priceRangeLowCents).toBe(30_673_964);
      expect(resolved?.place.priceRangeHighCents).toBe(36_556_642);
      expect(resolved?.place.monthlyUtilitiesCents).toBe(40_872);

      expect(resolved?.nearbyRadiusMiles).toBe(25);
      const result = calculatePlace(
        resolved!.place,
        DEFAULT_REQUEST,
        resolved!.nearbyPool,
        { nearbyRadiusMiles: resolved!.nearbyRadiusMiles },
      );
      expect(result.dataMode).toBe("real");
      // Golden pinned Jan 1, 2027: hybrid price $336,153, tax $8,553,
      // county insurance $1,130.27, PMI matrix, utilities basket $408.72.
      expect(result.owningMonthlyCents).toBe(REAL_HAMBURG.owning);
      expect(result.lenderMonthlyCents).toBe(REAL_HAMBURG.lender);
      expect(result.minimumCashCents).toBe(REAL_HAMBURG.minimumCash);
      expect(result.utilitiesCents).toBe(40_872);
      expect(result.assumptions.pmiBps).toBe(REAL_HAMBURG.pmiBps);
      expect(result.verdictBand).toBe(REAL_HAMBURG.verdict);
      expect(
        attributionIssues(
          ["census-acs", "fhfa-hpi-county"],
          result.attribution.join(" "),
        ),
      ).toEqual([]);
      expect(result.nearby.map((row) => row.place.name)).toEqual([
        "Matamoras",
        "Port Jervis",
        "Franklin",
      ]);
      for (const row of result.nearby) {
        const driverSum =
          row.drivers.priceCents +
          row.drivers.taxCents +
          row.drivers.insuranceCents +
          row.drivers.pmiCents +
          row.drivers.maintenanceCents;
        expect(driverSum).toBe(row.monthlyDeltaCents);
      }
      expect(result.nearby[0]?.distanceMiles).toBe(16.4);
      // Farther tier (#128): append-only 25-to-50-mile annulus, cap
      // three, $50 threshold, never displacing the nearby originals
      // even though every farther row is cheaper than Franklin.
      expect(result.nearbyRadiusMiles).toBe(25);
      expect(result.fartherRadiusMiles).toBe(50);
      expect(result.farther.map((row) => row.place.name)).toEqual([
        "Bangor",
        "Honesdale",
        "Monticello",
      ]);
      for (const row of result.farther) {
        expect(row.distanceMiles).toBeGreaterThan(25);
        expect(row.distanceMiles).toBeLessThanOrEqual(50);
        expect(row.monthlyDeltaCents).toBeLessThanOrEqual(-5_000);
        expect(result.nearby.map((near) => near.place.id)).not.toContain(
          row.place.id,
        );
      }
      // Middletown ships in the pool but saves under $50 at these
      // inputs, so the threshold keeps it out of both tiers.
      expect(
        [...result.nearby, ...result.farther].map((row) => row.place.name),
      ).not.toContain("Middletown");
    },
  );

  it(
    "serves no farther tier from a legacy nearby item",
    { timeout: 60_000 },
    async () => {
      const repo = new CuldeiRepository(new InMemoryTransport());
      const items = buildSeedItems({
        pool: read("pool-evidence.json"),
        launchEvidence: read("launch-evidence-snapshot.json"),
        launchSet: read("launch-set-proposal.json"),
        assumptions: read("assumptions-evidence.json"),
      });
      // Legacy shape: no farther radius, rows only inside 25 miles.
      const hamburgNearby = items.find(
        (item) =>
          item.itemType === "nearby" && item.originPlaceId === "hamburg-nj",
      )!;
      hamburgNearby.fartherRadiusMiles = null;
      hamburgNearby.rows = (
        hamburgNearby.rows as { distanceTenthsMile: number }[]
      ).filter((row) => row.distanceTenthsMile <= 250);
      for (const item of items) await repo.putItem(item);
      await repo.publishSnapshot(EVIDENCE_SNAPSHOT_ID);
      setRepositoryForTests(repo);
      const resolved = await resolvePlace("hamburg-nj");
      const result = calculatePlace(
        resolved!.place,
        DEFAULT_REQUEST,
        resolved!.nearbyPool,
        { nearbyRadiusMiles: resolved!.nearbyRadiusMiles },
      );
      // Graceful before the reseed publishes: same nearby first
      // three, no farther button data, criteria still truthful.
      expect(result.nearby.map((row) => row.place.name)).toEqual([
        "Matamoras",
        "Port Jervis",
        "Franklin",
      ]);
      expect(result.farther).toEqual([]);
      expect(result.fartherRadiusMiles).toBeNull();
    },
  );

  it("keeps the sample golden when Dynamo is unconfigured", async () => {
    setRepositoryForTests(null);
    const resolved = await resolvePlace("hamburg-nj");
    expect(resolved?.place.dataMode).toBe("sample");
    const result = calculatePlace(
      resolved!.place,
      DEFAULT_REQUEST,
      resolved!.nearbyPool,
    );
    expect(result.owningMonthlyCents).toBe(372_746);
    expect(result.lenderMonthlyCents).toBe(327_371);
    expect(result.minimumCashCents).toBe(3_510_830);
    expect(result.utilitiesCents).toBe(28_500);
    expect(result.attribution).toEqual([]);
    expect(findPlace("hamburg-nj")?.modeledPriceCents).toBe(36_300_000);
  });

  it("falls back to sample when the snapshot is stale or missing", async () => {
    const repo = await seededRepository();
    setRepositoryForTests(repo);
    const stale = await resolvePlace(
      "hamburg-nj",
      new Date("2028-06-01T00:00:00Z"),
    );
    expect(stale?.place.dataMode).toBe("sample");

    const empty = new CuldeiRepository(new InMemoryTransport());
    await empty.putItem(
      publishPointerToItem({
        currentSnapshotId: "evidence-missing",
        previousSnapshotId: null,
        version: 1,
      }),
    );
    setRepositoryForTests(empty);
    const missing = await resolvePlace("hamburg-nj");
    expect(missing?.place.dataMode).toBe("sample");
    expect(await resolvePlace("phoenix-az")).toBeNull();
  });

  it("searches real places by ZIP, name, and city-state", async () => {
    setRepositoryForTests(await seededRepository());
    expect((await searchRuntimePlaces("07419")).places[0]?.id).toBe(
      "hamburg-nj",
    );
    expect((await searchRuntimePlaces("Phoenix, AZ")).places[0]?.id).toBe(
      "phoenix-az",
    );
    expect((await searchRuntimePlaces("phoenix")).places[0]?.dataMode).toBe(
      "real",
    );
    const az = await searchRuntimePlaces("AZ");
    expect(az.places.length).toBeGreaterThan(0);
    expect(az.total).toBeGreaterThan(az.places.length);
  });

  it("lists covered summary with featured separate from coverage", async () => {
    setRepositoryForTests(await seededRepository());
    const covered = await listCoveredPlaces();
    expect(covered.dataMode).toBe("real");
    expect(covered.totalPlaces).toBe(7_579);
    expect(covered.totalStates).toBeGreaterThan(30);
    expect(covered.states.reduce((sum, entry) => sum + entry.count, 0)).toBe(
      7_579,
    );
    expect(covered.featuredIds).toHaveLength(31);
    expect(covered.featuredIds).not.toContain("hamburg-nj");
    expect(covered.featured).toHaveLength(31);
    const nj = await listStatePlaces("NJ");
    expect(nj.places).toHaveLength(50);
    expect(nj.nextCursor).not.toBeNull();
  });

  it("sample fallback lists only sample seeds, no featured", async () => {
    setRepositoryForTests(null);
    const covered = await listCoveredPlaces();
    expect(covered.dataMode).toBe("sample");
    expect(covered.totalPlaces).toBe(6);
    expect(covered.featuredIds).toEqual([]);
    expect(covered.featured).toEqual([]);
  });

  it("defaults to provisioned table when role credentials exist", () => {
    expect(runtimeDataConfig({})).toBeNull();
    expect(runtimeDataConfig({ CULDEI_DYNAMODB_TABLE: "culdei" })).toBeNull();
    const creds = { AWS_ACCESS_KEY_ID: "id", AWS_SECRET_ACCESS_KEY: "secret" };
    // Amplify env is build-time only: Lambda role creds alone enable real data.
    const defaulted = runtimeDataConfig(creds);
    expect(defaulted?.tableName).toBe("culdei");
    expect(defaulted?.region).toBe("us-east-1");
    expect(defaulted?.endpoint).toBe(
      "https://dynamodb.us-east-1.amazonaws.com",
    );
    // Explicit env overrides table and region.
    const overridden = runtimeDataConfig({
      ...creds,
      CULDEI_DYNAMODB_TABLE: "other-table",
      CULDEI_DYNAMODB_REGION: "us-west-2",
    });
    expect(overridden?.tableName).toBe("other-table");
    expect(overridden?.endpoint).toBe(
      "https://dynamodb.us-west-2.amazonaws.com",
    );
    // Explicit disable forces labeled sample even with credentials.
    for (const off of ["off", "OFF", "none", "disabled"]) {
      expect(
        runtimeDataConfig({ ...creds, CULDEI_DYNAMODB_TABLE: off }),
      ).toBeNull();
    }
    const config = runtimeDataConfig({
      CULDEI_DYNAMODB_TABLE: "culdei",
      AWS_ACCESS_KEY_ID: "id",
      AWS_SECRET_ACCESS_KEY: "secret",
      AWS_SESSION_TOKEN: "token",
    });
    expect(config?.endpoint).toBe("https://dynamodb.us-east-1.amazonaws.com");
    expect(config?.sessionToken).toBe("token");
    // Mis-set region or endpoint never receives signed requests.
    expect(
      runtimeDataConfig({ ...creds, CULDEI_DYNAMODB_REGION: "evil.com/x" }),
    ).toBeNull();
    expect(
      runtimeDataConfig({
        ...creds,
        CULDEI_DYNAMODB_ENDPOINT: "https://example.com",
      }),
    ).toBeNull();
    expect(
      runtimeDataConfig({
        ...creds,
        CULDEI_DYNAMODB_ENDPOINT: "http://localhost:8000",
      })?.endpoint,
    ).toBe("http://localhost:8000");
  });

  it(
    "exports batch-write chunks of at most 25 with pointer separate",
    { timeout: 60_000 },
    () => {
      const items = buildSeedItems({
        pool: read("pool-evidence.json"),
        launchEvidence: read("launch-evidence-snapshot.json"),
        launchSet: read("launch-set-proposal.json"),
        assumptions: read("assumptions-evidence.json"),
      });
      expect(validateSeedItems(items)).toEqual([]);
      const chunks = chunkItems(items);
      expect(chunks.every((chunk) => chunk.length <= 25)).toBe(true);
      expect(chunks.flat()).toHaveLength(items.length);
      const payload = batchWritePayload("culdei", chunks[0]!);
      const requests = payload.culdei as { PutRequest: { Item: unknown } }[];
      expect(requests).toHaveLength(25);
      expect(JSON.stringify(payload)).not.toMatch(/budget|cash/i);
    },
  );

  it("propagates the ACS margin of error through the trend factor", () => {
    expect(priceRange(28_090_000, 875, 11_967)).toEqual({
      lowCents: 30_673_964,
      highCents: 36_556_642,
    });
  });
});

// Filled from the first computed run and pinned; see test above.
const REAL_HAMBURG = {
  owning: 348_349,
  lender: 306_330,
  minimumCash: 3_324_871,
  pmiBps: 60,
  verdict: "fits-but-tight",
};
