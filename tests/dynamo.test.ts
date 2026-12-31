import { describe, expect, it } from "vitest";
import {
  assertNoPersonalFinanceFields,
  InMemoryRepository,
  itemToPlace,
  keys,
  manifestToItem,
  placeToItem,
  type StoredPlace,
} from "../server/utils/dynamo";
import { hashSnapshotRows } from "../server/utils/ingestion";
import { findPlace } from "../server/utils/places";

function storedPlace(overrides: Partial<StoredPlace> = {}): StoredPlace {
  return {
    ...findPlace("hamburg-nj")!,
    snapshotId: "acs-2020-2024-2026-12-31",
    eligibilityStatus: "tool-only",
    geography: "place",
    relativeMoeBps: null,
    ...overrides,
  };
}

describe("DynamoDB key design and mappers", () => {
  it("uses stable single-table keys and a search GSI", () => {
    expect(keys.place("hamburg-nj")).toEqual({
      pk: "PLACE#hamburg-nj",
      sk: "META",
    });
    expect(keys.publishPointer()).toEqual({
      pk: "POINTER#current",
      sk: "PUBLISH",
    });
    expect(keys.searchIndex("NJ", "07419", "hamburg-nj")).toEqual({
      gsi1pk: "STATE#NJ",
      gsi1sk: "ZIP#07419#hamburg-nj",
    });
  });

  it("round-trips a place through its item without losing fields", () => {
    const place = storedPlace({ relativeMoeBps: 1_800 });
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
    const rows = [{ placeId: "hamburg-nj" }];
    const item = manifestToItem({
      snapshotId: "snap-1",
      sourceId: "acs",
      vintage: "ACS 2020-2024 5-year",
      retrievedAt: "2026-12-30T00:00:00Z",
      originUrl: "https://www.census.gov/programs-surveys/acs",
      contentHash: hashSnapshotRows(rows),
      rowCount: 1,
      schemaVersion: 1,
      license: null,
    });
    expect(item.pk).toBe("SNAPSHOT#snap-1");
    expect(item.license).toBeNull();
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
    const repo = new InMemoryRepository();
    await expect(
      repo.putItem({
        ...keys.analytics("2026-12-31", "verdicts"),
        itemType: "analytics-aggregate",
        budgetCents: 350_000,
      }),
    ).rejects.toThrow(/never stored/);
    expect(await repo.queryByPartition("ANALYTICS#2026-12-31")).toEqual([]);
  });
});

describe("in-memory repository (local adapter)", () => {
  it("stores, reads, and searches places by state via the GSI keys", async () => {
    const repo = new InMemoryRepository();
    await repo.putPlace(storedPlace());
    await repo.putPlace(
      storedPlace({
        ...findPlace("sussex-nj")!,
        snapshotId: "acs-2020-2024-2026-12-31",
        eligibilityStatus: "tool-only",
        geography: "place",
        relativeMoeBps: null,
      }),
    );
    await repo.putPlace(
      storedPlace({
        ...findPlace("allentown-pa")!,
        snapshotId: "acs-2020-2024-2026-12-31",
        eligibilityStatus: "tool-only",
        geography: "place",
        relativeMoeBps: null,
      }),
    );

    expect((await repo.getPlace("hamburg-nj"))?.name).toBe("Hamburg");
    expect(await repo.getPlace("nowhere")).toBeNull();
    const nj = await repo.searchPlacesByState("NJ");
    expect(nj.map((place) => place.zip)).toEqual(["07419", "07461"]);
  });

  it("does not let callers mutate stored state by reference", async () => {
    const repo = new InMemoryRepository();
    const place = storedPlace();
    await repo.putPlace(place);
    place.modeledPriceCents = 1;
    const read = await repo.getPlace("hamburg-nj");
    expect(read?.modeledPriceCents).toBe(36_300_000);
    read!.modeledPriceCents = 2;
    expect((await repo.getPlace("hamburg-nj"))?.modeledPriceCents).toBe(
      36_300_000,
    );
  });

  it("guards the publish pointer with optimistic concurrency", async () => {
    const repo = new InMemoryRepository();
    expect(await repo.getPublishState()).toBeNull();

    const first = {
      currentSnapshotId: "snap-1",
      previousSnapshotId: null,
      version: 1,
    };
    expect(await repo.putPublishState(first, 0)).toBe(true);

    // A second publisher working from the same stale version loses.
    const stale = {
      currentSnapshotId: "snap-2",
      previousSnapshotId: null,
      version: 1,
    };
    expect(await repo.putPublishState(stale, 0)).toBe(false);
    expect((await repo.getPublishState())?.currentSnapshotId).toBe("snap-1");

    const next = {
      currentSnapshotId: "snap-2",
      previousSnapshotId: "snap-1",
      version: 2,
    };
    expect(await repo.putPublishState(next, 1)).toBe(true);
    expect(await repo.getPublishState()).toEqual(next);
  });
});
