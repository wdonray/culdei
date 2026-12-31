/**
 * DynamoDB single-table design, item mappers, and repository
 * (ticket #125, BE-004).
 *
 * No AWS provisioning happens here. This module defines the key design
 * and a repository contract with an in-memory adapter for local tests;
 * the same mappers produce plain document items a DynamoDB
 * DocumentClient (or dynalite locally) stores unchanged. The
 * provisioning, IAM, and cost runbook lives in
 * docs/backend/dynamodb-runbook.md and stays gated on Donray approval.
 *
 * Privacy rule enforced in code: budget and cash are calculated, never
 * stored. Any item carrying a budget/cash field is rejected before it
 * can reach a table, in every adapter.
 */
import type { PublishState, SnapshotManifest } from "./ingestion";
import type { AssumptionEntry } from "./assumptions";
import type { EligibilityStatus, GeographyLevel } from "./eligibility";
import type { PlaceRecord } from "./places";

export const TABLE_NAME = "culdei";
export const SEARCH_INDEX_NAME = "gsi1-search";

/**
 * Key design (single table, on-demand):
 *
 *   PK                    SK                  Item
 *   PLACE#<placeId>       META                Place record (per snapshot)
 *   SNAPSHOT#<snapshotId> MANIFEST            Ingestion manifest
 *   POINTER#current       PUBLISH             Publish pointer + version
 *   CONFIG#<key>          META                Site configuration
 *   ASSUMPTION#<key>      META                Assumption registry entry
 *   CORRECTION#<placeId>  <isoTimestamp>      User correction report
 *   ANALYTICS#<yyyy-mm-dd> AGGREGATE#<name>   Daily aggregate counters
 *
 * GSI1 (search): GSI1PK = STATE#<state>, GSI1SK = ZIP#<zip>#<placeId>
 * for place items only, so search never scans the table.
 */
export const keys = {
  place: (placeId: string) => ({ pk: `PLACE#${placeId}`, sk: "META" }),
  snapshot: (snapshotId: string) => ({
    pk: `SNAPSHOT#${snapshotId}`,
    sk: "MANIFEST",
  }),
  publishPointer: () => ({ pk: "POINTER#current", sk: "PUBLISH" }),
  config: (key: string) => ({ pk: `CONFIG#${key}`, sk: "META" }),
  assumption: (key: string) => ({ pk: `ASSUMPTION#${key}`, sk: "META" }),
  correction: (placeId: string, isoTimestamp: string) => ({
    pk: `CORRECTION#${placeId}`,
    sk: isoTimestamp,
  }),
  analytics: (date: string, name: string) => ({
    pk: `ANALYTICS#${date}`,
    sk: `AGGREGATE#${name}`,
  }),
  searchIndex: (state: string, zip: string, placeId: string) => ({
    gsi1pk: `STATE#${state}`,
    gsi1sk: `ZIP#${zip}#${placeId}`,
  }),
} as const;

export type ItemType =
  | "place"
  | "snapshot-manifest"
  | "publish-pointer"
  | "config"
  | "assumption"
  | "correction"
  | "analytics-aggregate";

export interface DynamoItem {
  pk: string;
  sk: string;
  gsi1pk?: string;
  gsi1sk?: string;
  itemType: ItemType;
  [field: string]: unknown;
}

const FORBIDDEN_FIELD = /budget|cash/i;

/**
 * Rejects any item that tries to persist a user's budget or cash, at
 * any nesting depth. Analytics aggregates and corrections go through
 * the same gate, so personal finance figures cannot be stored by
 * accident through a side door.
 */
export function assertNoPersonalFinanceFields(item: unknown): void {
  if (Array.isArray(item)) {
    for (const entry of item) assertNoPersonalFinanceFields(entry);
    return;
  }
  if (item === null || typeof item !== "object") return;
  for (const [field, value] of Object.entries(item)) {
    if (FORBIDDEN_FIELD.test(field)) {
      throw new Error(
        `Refusing to store personal finance field "${field}": budget and cash are never stored.`,
      );
    }
    assertNoPersonalFinanceFields(value);
  }
}

export interface StoredPlace extends PlaceRecord {
  snapshotId: string;
  eligibilityStatus: EligibilityStatus;
  geography: GeographyLevel;
  relativeMoeBps: number | null;
}

export function placeToItem(place: StoredPlace): DynamoItem {
  const item: DynamoItem = {
    ...keys.place(place.id),
    ...keys.searchIndex(place.state, place.zip, place.id),
    itemType: "place",
    placeId: place.id,
    name: place.name,
    state: place.state,
    zip: place.zip,
    modeledPriceCents: place.modeledPriceCents,
    annualTaxCents: place.annualTaxCents,
    annualInsuranceCents: place.annualInsuranceCents,
    closingBps: place.closingBps,
    distanceMiles: place.distanceMiles,
    sourceLabel: place.sourceLabel,
    sourceDate: place.sourceDate,
    qualityLabel: place.qualityLabel,
    snapshotId: place.snapshotId,
    eligibilityStatus: place.eligibilityStatus,
    geography: place.geography,
    relativeMoeBps: place.relativeMoeBps,
  };
  assertNoPersonalFinanceFields(item);
  return item;
}

function requireString(item: DynamoItem, field: string): string {
  const value = item[field];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Stored item ${item.pk} is missing string field ${field}.`);
  }
  return value;
}

function requireInteger(item: DynamoItem, field: string): number {
  const value = item[field];
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(
      `Stored item ${item.pk} field ${field} must be an integer.`,
    );
  }
  return value;
}

export function itemToPlace(item: DynamoItem): StoredPlace {
  if (item.itemType !== "place") {
    throw new Error(`Item ${item.pk} is not a place item.`);
  }
  const relativeMoeBps = item.relativeMoeBps;
  if (
    relativeMoeBps !== null &&
    (typeof relativeMoeBps !== "number" || !Number.isInteger(relativeMoeBps))
  ) {
    throw new Error(
      `Stored item ${item.pk} field relativeMoeBps must be an integer or null.`,
    );
  }
  return {
    id: requireString(item, "placeId"),
    name: requireString(item, "name"),
    state: requireString(item, "state"),
    zip: requireString(item, "zip"),
    modeledPriceCents: requireInteger(item, "modeledPriceCents"),
    annualTaxCents: requireInteger(item, "annualTaxCents"),
    annualInsuranceCents: requireInteger(item, "annualInsuranceCents"),
    closingBps: requireInteger(item, "closingBps"),
    distanceMiles: requireInteger(item, "distanceMiles"),
    sourceLabel: requireString(item, "sourceLabel"),
    sourceDate: requireString(item, "sourceDate"),
    qualityLabel: requireString(item, "qualityLabel"),
    snapshotId: requireString(item, "snapshotId"),
    eligibilityStatus: requireString(
      item,
      "eligibilityStatus",
    ) as EligibilityStatus,
    geography: requireString(item, "geography") as GeographyLevel,
    relativeMoeBps: relativeMoeBps as number | null,
  };
}

export function manifestToItem(manifest: SnapshotManifest): DynamoItem {
  const item: DynamoItem = {
    ...keys.snapshot(manifest.snapshotId),
    itemType: "snapshot-manifest",
    snapshotId: manifest.snapshotId,
    sourceId: manifest.sourceId,
    vintage: manifest.vintage,
    retrievedAt: manifest.retrievedAt,
    originUrl: manifest.originUrl,
    contentHash: manifest.contentHash,
    rowCount: manifest.rowCount,
    schemaVersion: manifest.schemaVersion,
    license: manifest.license,
  };
  assertNoPersonalFinanceFields(item);
  return item;
}

export function publishPointerToItem(state: PublishState): DynamoItem {
  return {
    ...keys.publishPointer(),
    itemType: "publish-pointer",
    currentSnapshotId: state.currentSnapshotId,
    previousSnapshotId: state.previousSnapshotId,
    version: state.version,
  };
}

export function itemToPublishState(item: DynamoItem): PublishState {
  if (item.itemType !== "publish-pointer") {
    throw new Error(`Item ${item.pk} is not a publish pointer item.`);
  }
  const current = item.currentSnapshotId;
  const previous = item.previousSnapshotId;
  if (
    (current !== null && typeof current !== "string") ||
    (previous !== null && typeof previous !== "string")
  ) {
    throw new Error(`Stored item ${item.pk} has invalid snapshot ids.`);
  }
  return {
    currentSnapshotId: current as string | null,
    previousSnapshotId: previous as string | null,
    version: requireInteger(item, "version"),
  };
}

export function assumptionToItem(entry: AssumptionEntry): DynamoItem {
  const item: DynamoItem = {
    ...keys.assumption(entry.key),
    itemType: "assumption",
    assumptionKey: entry.key,
    valueCents: entry.valueCents,
    valueBps: entry.valueBps,
    sourceLabel: entry.sourceLabel,
    sourceDate: entry.sourceDate,
    confidence: entry.confidence,
    editable: entry.editable,
  };
  assertNoPersonalFinanceFields(item);
  return item;
}

/**
 * Repository contract. The DynamoDB adapter (future, after Donray
 * approves provisioning) implements the same surface with GetItem /
 * Query / conditional PutItem; the in-memory adapter below is the
 * local stand-in used until then, including in dynalite's place.
 */
export interface CuldeiRepository {
  getPlace(placeId: string): Promise<StoredPlace | null>;
  putPlace(place: StoredPlace): Promise<void>;
  searchPlacesByState(state: string): Promise<StoredPlace[]>;
  getPublishState(): Promise<PublishState | null>;
  /**
   * Conditional pointer write: succeeds only when the stored version
   * still equals `expectedVersion`, so two publishers cannot race a
   * publish past each other. Returns false on a version conflict.
   */
  putPublishState(
    state: PublishState,
    expectedVersion: number,
  ): Promise<boolean>;
  putItem(item: DynamoItem): Promise<void>;
  queryByPartition(pk: string): Promise<DynamoItem[]>;
}

export class InMemoryRepository implements CuldeiRepository {
  private readonly items = new Map<string, DynamoItem>();

  private static mapKey(pk: string, sk: string): string {
    return `${pk}\u0000${sk}`;
  }

  async putItem(item: DynamoItem): Promise<void> {
    assertNoPersonalFinanceFields(item);
    // Store a copy so callers cannot mutate stored state by reference,
    // matching DynamoDB's serialize-on-write behavior.
    this.items.set(InMemoryRepository.mapKey(item.pk, item.sk), {
      ...structuredClone(item),
    });
  }

  async queryByPartition(pk: string): Promise<DynamoItem[]> {
    return [...this.items.values()]
      .filter((item) => item.pk === pk)
      .sort((a, b) => (a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : 0))
      .map((item) => structuredClone(item));
  }

  async getPlace(placeId: string): Promise<StoredPlace | null> {
    const { pk, sk } = keys.place(placeId);
    const item = this.items.get(InMemoryRepository.mapKey(pk, sk));
    return item ? itemToPlace(structuredClone(item)) : null;
  }

  async putPlace(place: StoredPlace): Promise<void> {
    await this.putItem(placeToItem(place));
  }

  async searchPlacesByState(state: string): Promise<StoredPlace[]> {
    const gsi1pk = `STATE#${state}`;
    return [...this.items.values()]
      .filter((item) => item.gsi1pk === gsi1pk && item.itemType === "place")
      .sort((a, b) =>
        (a.gsi1sk ?? "") < (b.gsi1sk ?? "")
          ? -1
          : (a.gsi1sk ?? "") > (b.gsi1sk ?? "")
            ? 1
            : 0,
      )
      .map((item) => itemToPlace(structuredClone(item)));
  }

  async getPublishState(): Promise<PublishState | null> {
    const { pk, sk } = keys.publishPointer();
    const item = this.items.get(InMemoryRepository.mapKey(pk, sk));
    return item ? itemToPublishState(structuredClone(item)) : null;
  }

  async putPublishState(
    state: PublishState,
    expectedVersion: number,
  ): Promise<boolean> {
    const existing = await this.getPublishState();
    const storedVersion = existing?.version ?? 0;
    if (storedVersion !== expectedVersion) return false;
    if (state.version !== expectedVersion + 1) return false;
    await this.putItem(publishPointerToItem(state));
    return true;
  }
}
