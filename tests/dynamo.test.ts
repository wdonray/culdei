import { readFileSync } from "node:fs";
import { join } from "node:path";
import dynalite from "dynalite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  analyticsEventItem,
  analyticsItem,
  assertNoPersonalFinanceFields,
  CuldeiRepository,
  estimateItemBytes,
  estimateMonthlyCost,
  InMemoryTransport,
  itemToPlace,
  keys,
  manifestToItem,
  MAX_ITEM_BYTES,
  placeToItem,
  type StoredPlace,
} from "../server/utils/dynamo";
import {
  DynamoHttpTransport,
  marshal,
  unmarshal,
} from "../server/utils/dynamo-http";
import {
  buildSeedItems,
  EVIDENCE_SNAPSHOT_ID,
} from "../server/utils/dynamo-seed";
import { hashSnapshotRows } from "../server/utils/ingestion";
import { findPlace } from "../server/utils/places";

function storedPlace(overrides: Partial<StoredPlace> = {}): StoredPlace {
  return {
    ...findPlace("hamburg-nj")!,
    snapshotId: "snap-1",
    eligibilityStatus: "tool-only",
    geography: "place",
    relativeMoeBps: null,
    monthlyUtilitiesCents: null,
    tierLowerCents: null,
    tierHigherCents: null,
    tierBand: null,
    ...overrides,
  };
}

describe("DynamoDB key design and mappers", () => {
  it("scopes snapshot-owned items under the snapshot partition", () => {
    expect(keys.place("snap-1", "hamburg-nj")).toEqual({
      pk: "SNAPSHOT#snap-1",
      sk: "PLACE#hamburg-nj",
    });
    expect(keys.nearby("snap-1", "hamburg-nj").sk).toBe("NEARBY#hamburg-nj");
    expect(keys.launch("snap-1", "phoenix-az").sk).toBe("LAUNCH#phoenix-az");
    expect(keys.publishPointer()).toEqual({
      pk: "POINTER#current",
      sk: "PUBLISH",
    });
    expect(keys.zipIndex("07419", "snap-1", "hamburg-nj")).toEqual({
      gsi1pk: "ZIP#07419",
      gsi1sk: "SNAP#snap-1#hamburg-nj",
    });
  });

  it("round-trips a place through its item without losing fields", () => {
    const place = storedPlace({
      relativeMoeBps: 1_800,
      geoid: "3430080",
      latMicrodegrees: 41_149_000,
      lonMicrodegrees: -74_574_000,
      ownerOccupiedUnits: 900,
    });
    expect(itemToPlace(placeToItem(place))).toEqual(place);
  });

  it("rejects corrupt stored items instead of guessing", () => {
    const item = placeToItem(storedPlace());
    expect(() => itemToPlace({ ...item, modeledPriceCents: 36.3 })).toThrow(
      /integer/,
    );
    expect(() => itemToPlace({ ...item, name: "" })).toThrow(/name/);
    expect(() => itemToPlace({ ...item, itemType: "config" })).toThrow(
      /not a place/,
    );
  });

  it("maps a manifest with its license record intact", () => {
    const item = manifestToItem({
      snapshotId: "snap-1",
      sourceId: "acs",
      vintage: "ACS 2020-2024 5-year",
      retrievedAt: "2026-12-30T00:00:00Z",
      originUrl: "https://www.census.gov/programs-surveys/acs",
      contentHash: hashSnapshotRows([{ placeId: "hamburg-nj" }]),
      rowCount: 1,
      schemaVersion: 1,
      license: null,
    });
    expect(item.pk).toBe("SNAPSHOT#snap-1");
    expect(item.sk).toBe("MANIFEST#acs");
    expect(item.license).toBeNull();
  });

  it("marshals and unmarshals DynamoDB JSON values losslessly", () => {
    const value = {
      s: "x",
      n: 372_700,
      neg: -73600,
      b: true,
      z: null,
      list: [1, "two", { deep: [3] }],
    };
    expect(unmarshal(marshal(value))).toEqual(value);
    expect(() => marshal(Number.NaN)).toThrow(/non-finite/);
  });
});

describe("personal finance fields are never stored", () => {
  it("rejects budget and cash at any depth, in any casing", () => {
    expect(() =>
      assertNoPersonalFinanceFields({ monthlyBudgetCents: 350_000 }),
    ).toThrow(/never stored/);
    expect(() =>
      assertNoPersonalFinanceFields({ nested: [{ CashCents: 1 }] }),
    ).toThrow(/never stored/);
    expect(() =>
      assertNoPersonalFinanceFields({ modeledPriceCents: 36_300_000 }),
    ).not.toThrow();
  });

  it("enforces the rule in the repository write path", async () => {
    const repo = new CuldeiRepository(new InMemoryTransport());
    await expect(
      repo.putItem({
        ...keys.analytics("2026-12-31", "verdicts"),
        itemType: "analytics-aggregate",
        budgetCents: 350_000,
      }),
    ).rejects.toThrow(/never stored/);
    expect(await repo.queryByPartition("ANALYTICS#2026-12-31")).toEqual([]);
  });

  it("analytics event item: day partition, enum props, 400-day TTL", () => {
    const now = new Date("2027-01-02T12:00:00Z");
    const item = analyticsEventItem(
      {
        event: "result_view",
        props: { monthly_band: "stretch", cash_band: "ready" },
      },
      "2027-01-02",
      now.toISOString(),
      "abc123",
      now,
    );
    expect(item.pk).toBe("ANALYTICS#2027-01-02");
    expect(item.sk).toBe("EVENT#2027-01-02T12:00:00.000Z#abc123");
    expect(item.itemType).toBe("analytics-event");
    expect(item.event).toBe("result_view");
    expect(item.props).toEqual({
      monthly_band: "stretch",
      cash_band: "ready",
    });
    expect(item.expiresAt).toBe(
      Math.floor(now.getTime() / 1000) + 400 * 24 * 3600,
    );
    // cash_band the enum is allowed; amount-shaped fields still throw.
    expect(() =>
      assertNoPersonalFinanceFields({ props: { cash_band_cents: 1 } }),
    ).toThrow(/never stored/);
    expect(() =>
      assertNoPersonalFinanceFields({ props: { cash_band: "ready" } }),
    ).not.toThrow();
  });

  it("gives analytics and corrections a TTL, snapshots none", () => {
    const now = new Date("2027-01-01T00:00:00Z");
    const item = analyticsItem("2027-01-01", "verdicts", { stretch: 3 }, now);
    expect(item.expiresAt).toBeGreaterThan(now.getTime() / 1000);
    expect(placeToItem(storedPlace()).expiresAt).toBeUndefined();
  });
});

/**
 * The same repository suite runs against both transports. If
 * in-memory and dynalite ever disagree, this fails instead of
 * production finding out after provisioning.
 */
function repositorySuite(
  name: string,
  makeRepo: () => Promise<CuldeiRepository>,
) {
  describe(name, () => {
    it("stores, reads, and searches places by ZIP and state", async () => {
      const repo = await makeRepo();
      await repo.putPlace(storedPlace());
      await repo.putPlace(
        storedPlace({
          ...findPlace("sussex-nj")!,
          snapshotId: "snap-1",
          eligibilityStatus: "tool-only",
          geography: "place",
          relativeMoeBps: null,
        }),
      );
      await repo.putPlace(
        storedPlace({
          ...findPlace("allentown-pa")!,
          snapshotId: "snap-1",
          eligibilityStatus: "tool-only",
          geography: "place",
          relativeMoeBps: null,
        }),
      );
      // Same place in another snapshot must not leak into snap-1 reads.
      await repo.putPlace(
        storedPlace({ snapshotId: "snap-2", modeledPriceCents: 1 }),
      );

      expect((await repo.getPlace("snap-1", "hamburg-nj"))?.name).toBe(
        "Hamburg",
      );
      expect(
        (await repo.getPlace("snap-1", "hamburg-nj"))?.modeledPriceCents,
      ).toBe(36_300_000);
      expect(await repo.getPlace("snap-1", "nowhere")).toBeNull();
      expect(
        (await repo.searchPlacesByZip("snap-1", "07419")).map((p) => p.id),
      ).toEqual(["hamburg-nj"]);
      const nj = await repo.searchPlacesByState("snap-1", "NJ");
      expect(nj.map((place) => place.zip)).toEqual(["07419", "07461"]);
    });

    it("publishes, rolls back, and rejects concurrent publishers", async () => {
      const repo = await makeRepo();
      expect(await repo.getPublishState()).toBeNull();
      expect(await repo.publishSnapshot("snap-1")).toBe(true);
      expect((await repo.getPublishState())?.currentSnapshotId).toBe("snap-1");

      // Two publishers racing from the same version: exactly one wins.
      const version = (await repo.getPublishState())!.version;
      const [a, b] = await Promise.all([
        repo.putPublishState(
          {
            currentSnapshotId: "snap-2",
            previousSnapshotId: "snap-1",
            version: version + 1,
          },
          version,
        ),
        repo.putPublishState(
          {
            currentSnapshotId: "snap-3",
            previousSnapshotId: "snap-1",
            version: version + 1,
          },
          version,
        ),
      ]);
      expect([a, b].filter(Boolean)).toHaveLength(1);

      expect(await repo.rollbackSnapshot()).toBe(true);
      expect((await repo.getPublishState())?.currentSnapshotId).toBe("snap-1");
    });

    it("resolves current snapshot and flags stale or missing manifests", async () => {
      const repo = await makeRepo();
      await repo.putItem(
        manifestToItem({
          snapshotId: "snap-1",
          sourceId: "acs",
          vintage: "ACS 2020-2024 5-year",
          retrievedAt: "2026-12-31T00:00:00Z",
          originUrl: "https://example.test/acs",
          contentHash: "abc",
          rowCount: 10,
          schemaVersion: 1,
          license: null,
        }),
      );
      await repo.publishSnapshot("snap-1");
      const fresh = await repo.resolveCurrentSnapshot(
        new Date("2027-06-01T00:00:00Z"),
      );
      expect(fresh?.missing).toBe(false);
      expect(fresh?.stale).toBe(false);
      const stale = await repo.resolveCurrentSnapshot(
        new Date("2028-06-01T00:00:00Z"),
      );
      expect(stale?.stale).toBe(true);

      await repo.publishSnapshot("snap-ghost");
      const missing = await repo.resolveCurrentSnapshot(new Date());
      expect(missing?.missing).toBe(true);
    });

    it("stores nearby rows and launch membership per snapshot", async () => {
      const repo = await makeRepo();
      await repo.putNearby({
        snapshotId: "snap-1",
        originPlaceId: "hamburg-nj",
        radiusMiles: 25,
        rows: [
          {
            geoid: "4248000",
            name: "Matamoras",
            state: "PA",
            distanceTenthsMile: 164,
            monthlyOwningCents: 231_800,
            monthlyDeltaCents: -73_600,
            priceDriverCents: -29_900,
            taxDriverCents: -36_600,
            insuranceDriverCents: 0,
            maintenanceDriverCents: -7_100,
            modeledPriceCents: 24_000_000,
            relativeMoeBps: 900,
          },
        ],
      });
      const nearby = await repo.getNearby("snap-1", "hamburg-nj");
      expect(nearby?.rows[0]?.name).toBe("Matamoras");
      expect(nearby?.fartherRadiusMiles).toBeNull();
      expect(await repo.getNearby("snap-1", "nowhere")).toBeNull();

      const { launchMembershipToItem } = await import("../server/utils/dynamo");
      await repo.putItem(launchMembershipToItem("snap-1", "phoenix-az", 2));
      await repo.putItem(
        launchMembershipToItem("snap-1", "colorado-springs-co", 1),
      );
      expect(await repo.listLaunchSet("snap-1")).toEqual([
        { placeId: "colorado-springs-co", rank: 1 },
        { placeId: "phoenix-az", rank: 2 },
      ]);
    });
  });
}

repositorySuite(
  "in-memory repository",
  async () => new CuldeiRepository(new InMemoryTransport()),
);

describe("dynalite repository (local DynamoDB parity)", () => {
  let server: ReturnType<typeof dynalite>;
  let endpoint: string;
  let tableCounter = 0;

  beforeAll(async () => {
    server = dynalite();
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    endpoint = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  repositorySuite("dynalite transport", async () => {
    tableCounter += 1;
    const transport = new DynamoHttpTransport({
      endpoint,
      region: "us-east-1",
      accessKeyId: "local-dummy-id-00001",
      secretAccessKey: "local-dummy-secret-0000000000000000001",
      tableName: `culdei-test-${tableCounter}`,
    });
    await transport.createTable();
    return new CuldeiRepository(transport);
  });
});

describe("evidence seed items and item sizes", () => {
  const read = (name: string) =>
    JSON.parse(readFileSync(join(process.cwd(), "data", name), "utf8"));
  const items = buildSeedItems({
    pool: read("pool-evidence.json"),
    launchEvidence: read("launch-evidence-snapshot.json"),
    launchSet: read("launch-set-proposal.json"),
    assumptions: read("assumptions-evidence.json"),
  });

  it("builds places, nearby, launch, assumptions, manifests", () => {
    const byType = (type: string) =>
      items.filter((item) => item.itemType === type).length;
    // Seed v3 (#123): pool + county/state fallback place records,
    // one ZIP item per ZCTA, summary/name/geo index shards.
    expect(byType("place")).toBe(10_019);
    expect(byType("nearby")).toBe(7_579);
    expect(byType("zip-index")).toBe(33_791);
    expect(byType("coverage-summary")).toBe(1);
    expect(byType("name-index")).toBe(225);
    expect(byType("geo-index")).toBe(728);
    expect(byType("launch-membership")).toBe(31);
    expect(byType("assumption")).toBeGreaterThanOrEqual(6);
    // 7 launch + 17 pool origins (incl. transcribed R-CPI/trash/internet).
    expect(byType("snapshot-manifest")).toBe(24);
    expect(items).toHaveLength(52_404);
    expect(items.every((item) => item.pk.includes(EVIDENCE_SNAPSHOT_ID))).toBe(
      true,
    );
    // Candidate pool shipping (#128): Hamburg nearby item carries
    // same-radius plus farther-annulus rows, beyond the top five.
    const hamburgNearby = items.find(
      (item) =>
        item.itemType === "nearby" && item.originPlaceId === "hamburg-nj",
    )!;
    expect(hamburgNearby.radiusMiles).toBe(25);
    expect(hamburgNearby.fartherRadiusMiles).toBe(50);
    const rows = hamburgNearby.rows as { distanceTenthsMile: number }[];
    expect(rows.length).toBeGreaterThan(5);
    expect(
      rows.some(
        (row) => row.distanceTenthsMile > 250 && row.distanceTenthsMile <= 500,
      ),
    ).toBe(true);
  });

  it(
    "keeps every real item far under the 400 KB limit",
    { timeout: 60_000 },
    () => {
      const sizes = items.map(estimateItemBytes);
      const max = Math.max(...sizes);
      expect(max).toBeLessThan(MAX_ITEM_BYTES / 20);
      const placeSizes = items
        .filter((item) => item.itemType === "place")
        .map(estimateItemBytes);
      const avgPlace =
        placeSizes.reduce((sum, n) => sum + n, 0) / placeSizes.length;
      expect(avgPlace).toBeLessThan(1024);
    },
  );

  it("cost model stays under $5/month at launch and spike traffic", () => {
    const launch = estimateMonthlyCost({
      poolPlaces: 7_570,
      avgPlaceItemBytes: 700,
      snapshotsRetained: 4,
      readsPerMonth: 100_000,
      publishWritesPerMonth: 7_570,
    });
    expect(launch.monthlyCents).toBeLessThan(500);
    const spike = estimateMonthlyCost({
      poolPlaces: 7_570,
      avgPlaceItemBytes: 700,
      snapshotsRetained: 4,
      readsPerMonth: 10_000_000,
      publishWritesPerMonth: 7_570 * 4,
    });
    // 10M reads/month is ~$0.63 of read units; storage is inside
    // the 25 GB free tier. Alarms + throttling cover abuse beyond.
    expect(spike.monthlyCents).toBeLessThan(500);
    expect(spike.storageGb).toBeLessThan(25);
  });
});
