/**
 * DynamoDB single-table design, item mappers, and repository
 * (ticket #125, BE-004; snapshot-scoped revision Jan 1, 2027).
 *
 * No AWS provisioning happens here or anywhere without Donray
 * approval (#141). This module defines the key design and a
 * repository over a small transport interface. Two transports
 * implement it: in-memory (tests, local stand-in) and HTTP
 * (`dynamo-http.ts`, SigV4-signed DynamoDB JSON API, no AWS SDK
 * dependency) which runs against dynalite locally and would run
 * against real DynamoDB unchanged after provisioning. Parity tests
 * run the same suite against both.
 *
 * Why snapshot-scoped keys: the Dec 31 design keyed places as
 * PLACE#<id>/META, so publishing a new snapshot overwrote the old
 * place items and pointer rollback restored nothing. Every
 * snapshot-owned item now lives under SNAPSHOT#<snapshotId>, so
 * snapshots are immutable, publish is one conditional pointer
 * write, and rollback is the same write in reverse.
 *
 * Privacy rule enforced in code: budget and cash are calculated,
 * never stored or logged. Any item carrying a budget/cash field is
 * rejected before it can reach a table, in every transport.
 * Money is integer cents, rates integer basis points, distances
 * integer tenths of a mile, coordinates integer microdegrees:
 * pure numbers only, frontend formats.
 */
import {
  CORRECTION_TTL_DAYS,
  type CorrectionReport,
} from "#shared/trust-contracts";
import type { AnalyticsEvent } from "#shared/observability";
import type { PublishState, SnapshotManifest } from "./ingestion";
import type { AssumptionEntry } from "./assumptions";
import type { EligibilityStatus, GeographyLevel } from "./eligibility";

export const TABLE_NAME = "culdei";
export const ZIP_INDEX_NAME = "gsi1-zip";
export const STATE_INDEX_NAME = "gsi2-state";
/** Manifests older than this are stale (matches evidence-refresh). */
export const SNAPSHOT_STALE_DAYS = 400;
/** DynamoDB hard item limit. Our largest item is ~2 KB (tested). */
export const MAX_ITEM_BYTES = 400 * 1024;

/**
 * Key design (single table, on-demand, pk/sk strings):
 *
 *   PK                    SK                    Item
 *   POINTER#current       PUBLISH               publish pointer + version
 *   SNAPSHOT#<id>         MANIFEST#<sourceId>   source manifest + license
 *   SNAPSHOT#<id>         PLACE#<placeId>       place record (pool + launch)
 *   SNAPSHOT#<id>         ZIP#<zip>             ZCTA resolution (#123, GSI1)
 *   SNAPSHOT#<id>         SUMMARY#coverage      counts + featured (#123)
 *   SNAPSHOT#<id>         NAME#<two letters>         name-search shard (#123)
 *   SNAPSHOT#<id>         GEO#<lat>_<lon>       nearest-place shard (#123)
 *   SNAPSHOT#<id>         NEARBY#<originId>     nearby rows for one origin
 *   SNAPSHOT#<id>         LAUNCH#<placeId>      launch-set membership + rank
 *   SNAPSHOT#<id>         ASSUMPTION#<key>      assumption registry entry
 *   CONFIG#<key>          META                  site configuration
 *   CORRECTION#<placeId>  <isoTimestamp>        correction report (TTL)
 *   ANALYTICS#<yyyy-mm-dd> EVENT#<iso>#<rand>   analytics event (TTL)
 *   ANALYTICS#<yyyy-mm-dd> AGGREGATE#<name>     daily aggregates (TTL)
 *
 * Access patterns and how each is served (Query/GetItem, never Scan):
 *   current snapshot        GetItem pointer, then manifest query
 *   place by slug           GetItem SNAPSHOT#<id>/PLACE#<slug>
 *   ZIP resolution          GSI1 ZIP#<zip> -> SNAP#<id>#<zip> (one item
 *                           carrying every candidate; exact ZIP is one
 *                           Query, never a scan of the pool)
 *   places by state/name    GSI2 STATE#<st> -> SNAP#<id>#<name-key>#<id>
 *                           (alphabetical state pages and city prefix
 *                           search inside one state partition, capped)
 *   covered counts/featured GetItem SUMMARY#coverage (no pool scan)
 *   bare-name search        GetItem NAME#<two letters> shard (capped)
 *   nearest place           GetItem GEO#<cell> shards around the point
 *                           (guarded; never all 7,579 centers)
 *   nearby for origin       GetItem SNAPSHOT#<id>/NEARBY#<originId>
 *   launch set              Query SNAPSHOT#<id>, SK begins LAUNCH#
 *   assumptions             Query SNAPSHOT#<id>, SK begins ASSUMPTION#
 *   publish / rollback      conditional PutItem on pointer version
 *
 * GSI keys exist only on PLACE items (sparse). Two GSIs triple the
 * write cost of a place publish; at 7,570 pool places published
 * monthly that is ~23k write units, under one cent (cost model
 * below), so read simplicity wins over write frugality.
 */
export const keys = {
  publishPointer: () => ({ pk: "POINTER#current", sk: "PUBLISH" }),
  manifest: (snapshotId: string, sourceId: string) => ({
    pk: `SNAPSHOT#${snapshotId}`,
    sk: `MANIFEST#${sourceId}`,
  }),
  place: (snapshotId: string, placeId: string) => ({
    pk: `SNAPSHOT#${snapshotId}`,
    sk: `PLACE#${placeId}`,
  }),
  nearby: (snapshotId: string, originPlaceId: string) => ({
    pk: `SNAPSHOT#${snapshotId}`,
    sk: `NEARBY#${originPlaceId}`,
  }),
  launch: (snapshotId: string, placeId: string) => ({
    pk: `SNAPSHOT#${snapshotId}`,
    sk: `LAUNCH#${placeId}`,
  }),
  assumption: (snapshotId: string, key: string) => ({
    pk: `SNAPSHOT#${snapshotId}`,
    sk: `ASSUMPTION#${key}`,
  }),
  config: (key: string) => ({ pk: `CONFIG#${key}`, sk: "META" }),
  correction: (placeId: string, isoTimestamp: string) => ({
    pk: `CORRECTION#${placeId}`,
    sk: isoTimestamp,
  }),
  analytics: (date: string, name: string) => ({
    pk: `ANALYTICS#${date}`,
    sk: `AGGREGATE#${name}`,
  }),
  analyticsEvent: (date: string, isoTimestamp: string, suffix: string) => ({
    pk: `ANALYTICS#${date}`,
    sk: `EVENT#${isoTimestamp}#${suffix}`,
  }),
  zipIndex: (zip: string, snapshotId: string, placeId: string) => ({
    gsi1pk: `ZIP#${zip}`,
    gsi1sk: `SNAP#${snapshotId}#${placeId}`,
  }),
  stateIndex: (
    state: string,
    snapshotId: string,
    nameKey: string,
    placeId: string,
  ) => ({
    gsi2pk: `STATE#${state}`,
    gsi2sk: `SNAP#${snapshotId}#${nameKey}#${placeId}`,
  }),
  zipResolution: (snapshotId: string, zip: string) => ({
    pk: `SNAPSHOT#${snapshotId}`,
    sk: `ZIP#${zip}`,
    gsi1pk: `ZIP#${zip}`,
    gsi1sk: `SNAP#${snapshotId}#${zip}`,
  }),
  coverageSummary: (snapshotId: string) => ({
    pk: `SNAPSHOT#${snapshotId}`,
    sk: "SUMMARY#coverage",
  }),
  nameShard: (snapshotId: string, letter: string) => ({
    pk: `SNAPSHOT#${snapshotId}`,
    sk: `NAME#${letter}`,
  }),
  geoShard: (snapshotId: string, cell: string) => ({
    pk: `SNAPSHOT#${snapshotId}`,
    sk: `GEO#${cell}`,
  }),
} as const;

export type ItemType =
  | "place"
  | "zip-index"
  | "coverage-summary"
  | "name-index"
  | "geo-index"
  | "nearby"
  | "launch-membership"
  | "snapshot-manifest"
  | "publish-pointer"
  | "config"
  | "assumption"
  | "correction"
  | "analytics-aggregate"
  | "analytics-event";

export interface DynamoItem {
  pk: string;
  sk: string;
  gsi1pk?: string;
  gsi1sk?: string;
  gsi2pk?: string;
  gsi2sk?: string;
  itemType: ItemType;
  /** TTL epoch seconds; only correction/analytics items carry it. */
  expiresAt?: number;
  [field: string]: unknown;
}

const FORBIDDEN_FIELD = /budget|cash/i;
/**
 * The one exact exception: the analytics taxonomy's `cash_band`
 * property is an enum (ready/close/a-ways-off) derived from a
 * result, never an amount. Every other budget/cash field name,
 * including `cashCents` and `cash_band_cents`, still throws.
 */
const ALLOWED_BAND_FIELD = "cash_band";

export function assertNoPersonalFinanceFields(item: unknown): void {
  if (Array.isArray(item)) {
    for (const entry of item) assertNoPersonalFinanceFields(entry);
    return;
  }
  if (item === null || typeof item !== "object") return;
  for (const [field, value] of Object.entries(item)) {
    if (field !== ALLOWED_BAND_FIELD && FORBIDDEN_FIELD.test(field)) {
      throw new Error(
        `Refusing to store personal finance field "${field}": budget and cash are never stored.`,
      );
    }
    assertNoPersonalFinanceFields(value);
  }
}

/**
 * Approximate DynamoDB item size: attribute names plus value sizes
 * (strings UTF-8 bytes, numbers ~1 byte per 2 digits +1, bool/null
 * 1, list/map overhead 3 + per-entry). Conservative enough for the
 * 400 KB limit and the cost model; exact billing is per 1 KB write
 * unit / 4 KB read unit, rounded up.
 */
export function estimateItemBytes(item: unknown): number {
  if (item === null || typeof item === "boolean") return 1;
  if (typeof item === "number")
    return Math.ceil(String(Math.abs(item)).length / 2) + 1;
  if (typeof item === "string") return new TextEncoder().encode(item).length;
  if (Array.isArray(item))
    return 3 + item.reduce((sum, v) => sum + estimateItemBytes(v), 0);
  if (typeof item === "object")
    return (
      3 +
      Object.entries(item).reduce(
        (sum, [k, v]) => sum + k.length + estimateItemBytes(v),
        0,
      )
    );
  return 1;
}

export function assertItemSize(item: DynamoItem): void {
  const bytes = estimateItemBytes(item);
  if (bytes > MAX_ITEM_BYTES) {
    throw new Error(
      `Item ${item.pk}/${item.sk} is ~${bytes} bytes, over the 400 KB DynamoDB limit.`,
    );
  }
}

/** Normalized name key for the state GSI sort key (#123). */
export function searchNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\bsaint\b/g, "st")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export interface StoredPlace {
  id: string;
  name: string;
  state: string;
  /** ZIP when known; evidence pool places may not have one yet. */
  zip?: string;
  modeledPriceCents: number;
  annualTaxCents: number;
  annualInsuranceCents: number;
  closingBps: number;
  distanceMiles: number;
  sourceLabel: string;
  sourceDate: string;
  qualityLabel: string;
  snapshotId: string;
  eligibilityStatus: EligibilityStatus;
  geography: GeographyLevel;
  relativeMoeBps: number | null;
  geoid?: string;
  /** Integer microdegrees; pure numbers, no float storage. */
  latMicrodegrees?: number;
  lonMicrodegrees?: number;
  ownerOccupiedUnits?: number;
  annualUtilitiesCents?: number | null;
  monthlyUtilitiesCents?: number | null;
  priceRangeLowCents?: number | null;
  priceRangeHighCents?: number | null;
  /** Modeled quartile tier prices (#187); absent when gated out. */
  tierLowerCents?: number | null;
  tierHigherCents?: number | null;
  tierBand?: "indexable" | "tool-only" | null;
  dataMode?: "real" | "sample";
}

export function placeToItem(place: StoredPlace): DynamoItem {
  const item: DynamoItem = {
    ...keys.place(place.snapshotId, place.id),
    ...(place.zip ? keys.zipIndex(place.zip, place.snapshotId, place.id) : {}),
    // County/state fallback records stay out of browse and search
    // indexes: they are reachable only through ZIP resolution,
    // under their own labeled name.
    ...(place.geography === "place"
      ? keys.stateIndex(
          place.state,
          place.snapshotId,
          searchNameKey(place.name),
          place.id,
        )
      : {}),
    itemType: "place",
    placeId: place.id,
    name: place.name,
    state: place.state,
    ...(place.zip ? { zip: place.zip } : {}),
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
    ...(place.geoid ? { geoid: place.geoid } : {}),
    ...(place.latMicrodegrees !== undefined
      ? { latMicrodegrees: place.latMicrodegrees }
      : {}),
    ...(place.lonMicrodegrees !== undefined
      ? { lonMicrodegrees: place.lonMicrodegrees }
      : {}),
    ...(place.ownerOccupiedUnits !== undefined
      ? { ownerOccupiedUnits: place.ownerOccupiedUnits }
      : {}),
    ...(place.annualUtilitiesCents !== undefined
      ? { annualUtilitiesCents: place.annualUtilitiesCents }
      : {}),
    ...(place.monthlyUtilitiesCents !== undefined
      ? { monthlyUtilitiesCents: place.monthlyUtilitiesCents }
      : {}),
    ...(place.priceRangeLowCents !== undefined
      ? { priceRangeLowCents: place.priceRangeLowCents }
      : {}),
    ...(place.priceRangeHighCents !== undefined
      ? { priceRangeHighCents: place.priceRangeHighCents }
      : {}),
    ...(place.tierLowerCents !== undefined
      ? { tierLowerCents: place.tierLowerCents }
      : {}),
    ...(place.tierHigherCents !== undefined
      ? { tierHigherCents: place.tierHigherCents }
      : {}),
    ...(place.tierBand !== undefined ? { tierBand: place.tierBand } : {}),
    ...(place.dataMode !== undefined ? { dataMode: place.dataMode } : {}),
  };
  assertNoPersonalFinanceFields(item);
  assertItemSize(item);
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

function optionalInteger(item: DynamoItem, field: string): number | undefined {
  const value = item[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(
      `Stored item ${item.pk} field ${field} must be an integer.`,
    );
  }
  return value;
}

function validatedDataMode(item: DynamoItem): "real" | "sample" {
  // Missing means a pre-dataMode seed item (real snapshot); any
  // other value is corruption and must not label data as real.
  if (item.dataMode === undefined || item.dataMode === "real") return "real";
  if (item.dataMode === "sample") return "sample";
  throw new Error(`Stored item ${item.pk} field dataMode is invalid.`);
}

function requireRange(
  item: DynamoItem,
  field: string,
  min: number,
  max: number,
): number {
  const value = requireInteger(item, field);
  if (value < min || value > max) {
    throw new Error(`Stored item ${item.pk} field ${field} is out of range.`);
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
  if (
    typeof relativeMoeBps === "number" &&
    (relativeMoeBps < 0 || relativeMoeBps > 100_000)
  ) {
    throw new Error(
      `Stored item ${item.pk} field relativeMoeBps is out of range.`,
    );
  }
  const annualUtilitiesCents = item.annualUtilitiesCents;
  if (
    annualUtilitiesCents !== undefined &&
    annualUtilitiesCents !== null &&
    (typeof annualUtilitiesCents !== "number" ||
      !Number.isInteger(annualUtilitiesCents))
  ) {
    throw new Error(
      `Stored item ${item.pk} field annualUtilitiesCents must be an integer or null.`,
    );
  }
  return {
    id: requireString(item, "placeId"),
    name: requireString(item, "name"),
    state: requireString(item, "state"),
    ...(typeof item.zip === "string" ? { zip: item.zip } : {}),
    modeledPriceCents: requireRange(
      item,
      "modeledPriceCents",
      1,
      1_000_000_000_00,
    ),
    annualTaxCents: requireRange(item, "annualTaxCents", 0, 100_000_000_00),
    annualInsuranceCents: requireRange(
      item,
      "annualInsuranceCents",
      0,
      100_000_000_00,
    ),
    closingBps: requireRange(item, "closingBps", 0, 2_000),
    distanceMiles: requireRange(item, "distanceMiles", 0, 10_000),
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
    ...(typeof item.geoid === "string" ? { geoid: item.geoid } : {}),
    latMicrodegrees: optionalInteger(item, "latMicrodegrees"),
    lonMicrodegrees: optionalInteger(item, "lonMicrodegrees"),
    ownerOccupiedUnits: optionalInteger(item, "ownerOccupiedUnits"),
    ...(annualUtilitiesCents !== undefined
      ? { annualUtilitiesCents: annualUtilitiesCents as number | null }
      : {}),
    monthlyUtilitiesCents:
      optionalInteger(item, "monthlyUtilitiesCents") ?? null,
    priceRangeLowCents: optionalInteger(item, "priceRangeLowCents") ?? null,
    priceRangeHighCents: optionalInteger(item, "priceRangeHighCents") ?? null,
    tierLowerCents: optionalInteger(item, "tierLowerCents") ?? null,
    tierHigherCents: optionalInteger(item, "tierHigherCents") ?? null,
    tierBand:
      item.tierBand === "indexable" || item.tierBand === "tool-only"
        ? item.tierBand
        : null,
    dataMode: validatedDataMode(item),
  };
}

export interface NearbyRow {
  placeId?: string;
  zip?: string;
  annualTaxCents?: number;
  annualInsuranceCents?: number;
  monthlyUtilitiesCents?: number | null;
  priceRangeLowCents?: number | null;
  priceRangeHighCents?: number | null;
  geoid: string;
  name: string;
  state: string;
  distanceTenthsMile: number;
  monthlyOwningCents: number;
  monthlyDeltaCents: number;
  priceDriverCents: number;
  taxDriverCents: number;
  insuranceDriverCents: number;
  maintenanceDriverCents: number;
  modeledPriceCents: number;
  relativeMoeBps: number;
}

export interface StoredNearby {
  snapshotId: string;
  originPlaceId: string;
  radiusMiles: number;
  /** Outer radius of the farther tier; absent in pre-v2 snapshots. */
  fartherRadiusMiles?: number | null;
  /**
   * Candidate pool rows (same-radius plus farther annulus), not
   * just the displayed top five: runtime re-selects both tiers
   * from these under user inputs.
   */
  rows: NearbyRow[];
}

export function nearbyToItem(nearby: StoredNearby): DynamoItem {
  const item: DynamoItem = {
    ...keys.nearby(nearby.snapshotId, nearby.originPlaceId),
    itemType: "nearby",
    snapshotId: nearby.snapshotId,
    originPlaceId: nearby.originPlaceId,
    radiusMiles: nearby.radiusMiles,
    ...(nearby.fartherRadiusMiles !== undefined
      ? { fartherRadiusMiles: nearby.fartherRadiusMiles }
      : {}),
    rows: nearby.rows,
  };
  assertNoPersonalFinanceFields(item);
  assertItemSize(item);
  return item;
}

export function manifestToItem(manifest: SnapshotManifest): DynamoItem {
  const item: DynamoItem = {
    ...keys.manifest(manifest.snapshotId, manifest.sourceId),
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
  assertItemSize(item);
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
  if (current === "" || previous === "") {
    throw new Error(`Stored item ${item.pk} has invalid snapshot ids.`);
  }
  return {
    currentSnapshotId: current as string | null,
    previousSnapshotId: previous as string | null,
    version: requireRange(item, "version", 0, Number.MAX_SAFE_INTEGER),
  };
}

export function assumptionToItem(
  snapshotId: string,
  entry: AssumptionEntry,
): DynamoItem {
  const item: DynamoItem = {
    ...keys.assumption(snapshotId, entry.key),
    itemType: "assumption",
    snapshotId,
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

export function launchMembershipToItem(
  snapshotId: string,
  placeId: string,
  rank: number,
): DynamoItem {
  const item: DynamoItem = {
    ...keys.launch(snapshotId, placeId),
    itemType: "launch-membership",
    snapshotId,
    placeId,
    rank,
  };
  assertNoPersonalFinanceFields(item);
  return item;
}

/** TTL helpers: aggregates and corrections expire; snapshots never do. */
export function analyticsItem(
  date: string,
  name: string,
  counters: Record<string, number>,
  now: Date,
): DynamoItem {
  const item: DynamoItem = {
    ...keys.analytics(date, name),
    itemType: "analytics-aggregate",
    counters,
    expiresAt: Math.floor(now.getTime() / 1000) + 400 * 24 * 3600,
  };
  assertNoPersonalFinanceFields(item);
  return item;
}

/**
 * One analytics event item (#129, enabled Jan 2, 2027). The runtime
 * IAM policy denies UpdateItem, so there are no atomic counters:
 * each allowlisted event is its own item under the day partition
 * and counts are a Query over that partition later. Event name and
 * enum props only, 400-day TTL, unique sort key so same-millisecond
 * events never overwrite each other.
 */
export function analyticsEventItem(
  event: AnalyticsEvent,
  date: string,
  isoTimestamp: string,
  suffix: string,
  now: Date,
): DynamoItem {
  const item: DynamoItem = {
    ...keys.analyticsEvent(date, isoTimestamp, suffix),
    itemType: "analytics-event",
    event: event.event,
    props: { ...event.props },
    expiresAt: Math.floor(now.getTime() / 1000) + 400 * 24 * 3600,
  };
  assertNoPersonalFinanceFields(item);
  return item;
}

export function correctionItem(
  report: CorrectionReport,
  isoTimestamp: string,
  now: Date,
): DynamoItem {
  const item: DynamoItem = {
    ...keys.correction(report.placeId, isoTimestamp),
    itemType: "correction",
    placeId: report.placeId,
    category: report.category,
    field: report.field,
    message: report.message,
    status: "new",
    expiresAt:
      Math.floor(now.getTime() / 1000) + CORRECTION_TTL_DAYS * 24 * 3600,
  };
  assertNoPersonalFinanceFields(item);
  return item;
}

/**
 * Transport: the four operations the repository needs. Conditional
 * put is the publish lock; everything else is unconditional.
 */
export interface PutCondition {
  /** Attribute that must equal `equals`, or not exist when equals is null and attribute is "version" with expected 0 semantics handled by repository. */
  attribute: string;
  equals: string | number | null;
}

export interface QueryOptions {
  /** Hard cap on items returned; the scaling guard (#123). */
  limit?: number;
  /** Exclusive start key (key fields of the last item seen). */
  startKey?: Record<string, string>;
}

export interface DynamoTransport {
  put(item: DynamoItem, condition?: PutCondition): Promise<boolean>;
  get(pk: string, sk: string): Promise<DynamoItem | null>;
  query(
    pk: string,
    skPrefix?: string,
    options?: QueryOptions,
  ): Promise<DynamoItem[]>;
  queryIndex(
    indexName: string,
    indexPk: string,
    indexSkPrefix?: string,
    options?: QueryOptions,
  ): Promise<DynamoItem[]>;
}

export class InMemoryTransport implements DynamoTransport {
  private readonly items = new Map<string, DynamoItem>();

  private static mapKey(pk: string, sk: string): string {
    return `${pk}\u0000${sk}`;
  }

  async put(item: DynamoItem, condition?: PutCondition): Promise<boolean> {
    assertNoPersonalFinanceFields(item);
    assertItemSize(item);
    const mapKey = InMemoryTransport.mapKey(item.pk, item.sk);
    if (condition) {
      const existing = this.items.get(mapKey);
      const actual = existing ? existing[condition.attribute] : null;
      if (actual !== condition.equals) return false;
    }
    this.items.set(mapKey, structuredClone(item));
    return true;
  }

  async get(pk: string, sk: string): Promise<DynamoItem | null> {
    const item = this.items.get(InMemoryTransport.mapKey(pk, sk));
    return item ? structuredClone(item) : null;
  }

  async query(
    pk: string,
    skPrefix = "",
    options: QueryOptions = {},
  ): Promise<DynamoItem[]> {
    const afterSk = options.startKey?.sk;
    const rows = [...this.items.values()]
      .filter(
        (item) =>
          item.pk === pk &&
          item.sk.startsWith(skPrefix) &&
          (afterSk === undefined || item.sk > afterSk),
      )
      .sort((a, b) => (a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : 0));
    return (options.limit ? rows.slice(0, options.limit) : rows).map((item) =>
      structuredClone(item),
    );
  }

  async queryIndex(
    indexName: string,
    indexPk: string,
    indexSkPrefix = "",
    options: QueryOptions = {},
  ): Promise<DynamoItem[]> {
    const pkField = indexName === ZIP_INDEX_NAME ? "gsi1pk" : "gsi2pk";
    const skField = indexName === ZIP_INDEX_NAME ? "gsi1sk" : "gsi2sk";
    const afterSk = options.startKey?.[skField];
    const rows = [...this.items.values()]
      .filter(
        (item) =>
          item[pkField] === indexPk &&
          typeof item[skField] === "string" &&
          (item[skField] as string).startsWith(indexSkPrefix) &&
          (afterSk === undefined || (item[skField] as string) > afterSk),
      )
      .sort((a, b) => {
        const av = a[skField] as string;
        const bv = b[skField] as string;
        return av < bv ? -1 : av > bv ? 1 : 0;
      });
    return (options.limit ? rows.slice(0, options.limit) : rows).map((item) =>
      structuredClone(item),
    );
  }
}

function validatedNearbyRows(item: DynamoItem): NearbyRow[] {
  if (!Array.isArray(item.rows)) {
    throw new Error(`Stored item ${item.pk} field rows must be an array.`);
  }
  const intFields = [
    "distanceTenthsMile",
    "monthlyOwningCents",
    "monthlyDeltaCents",
    "priceDriverCents",
    "taxDriverCents",
    "insuranceDriverCents",
    "maintenanceDriverCents",
    "modeledPriceCents",
    "relativeMoeBps",
  ] as const;
  for (const row of item.rows as unknown[]) {
    if (typeof row !== "object" || row === null) {
      throw new Error(`Stored item ${item.pk} has a corrupt nearby row.`);
    }
    const record = row as Record<string, unknown>;
    for (const field of ["geoid", "name", "state"]) {
      if (typeof record[field] !== "string" || !record[field]) {
        throw new Error(`Stored item ${item.pk} has a corrupt nearby row.`);
      }
    }
    for (const field of intFields) {
      const value = record[field];
      if (typeof value !== "number" || !Number.isInteger(value)) {
        throw new Error(`Stored item ${item.pk} has a corrupt nearby row.`);
      }
    }
    if (
      (record.modeledPriceCents as number) <= 0 ||
      (record.distanceTenthsMile as number) < 0 ||
      (record.relativeMoeBps as number) < 0 ||
      (record.monthlyOwningCents as number) < 0
    ) {
      throw new Error(`Stored item ${item.pk} has a corrupt nearby row.`);
    }
    for (const field of [
      "annualTaxCents",
      "annualInsuranceCents",
      "monthlyUtilitiesCents",
      "priceRangeLowCents",
      "priceRangeHighCents",
    ]) {
      const value = record[field];
      if (
        value !== undefined &&
        value !== null &&
        (typeof value !== "number" || !Number.isInteger(value) || value < 0)
      ) {
        throw new Error(`Stored item ${item.pk} has a corrupt nearby row.`);
      }
    }
  }
  return item.rows as NearbyRow[];
}

export interface CurrentSnapshot {
  state: PublishState;
  manifests: DynamoItem[];
  /** True when any manifest retrieval is older than the stale gate. */
  stale: boolean;
  /** True when the pointer names a snapshot with no manifests. */
  missing: boolean;
}

export class CuldeiRepository {
  constructor(private readonly transport: DynamoTransport) {}

  async putItem(item: DynamoItem): Promise<void> {
    await this.transport.put(item);
  }

  async queryByPartition(
    pk: string,
    skPrefix = "",
    options: QueryOptions = {},
  ): Promise<DynamoItem[]> {
    return this.transport.query(pk, skPrefix, options);
  }

  async getSnapshotItem(
    snapshotId: string,
    sk: string,
  ): Promise<DynamoItem | null> {
    return this.transport.get(`SNAPSHOT#${snapshotId}`, sk);
  }

  /** Raw GSI query for ZIP resolution and state pages (#123). */
  async queryIndexItems(
    indexName: string,
    indexPk: string,
    indexSkPrefix = "",
    options: QueryOptions = {},
  ): Promise<DynamoItem[]> {
    return this.transport.queryIndex(
      indexName,
      indexPk,
      indexSkPrefix,
      options,
    );
  }

  async getPlace(
    snapshotId: string,
    placeId: string,
  ): Promise<StoredPlace | null> {
    const { pk, sk } = keys.place(snapshotId, placeId);
    const item = await this.transport.get(pk, sk);
    return item ? itemToPlace(item) : null;
  }

  async putPlace(place: StoredPlace): Promise<void> {
    await this.transport.put(placeToItem(place));
  }

  async searchPlacesByZip(
    snapshotId: string,
    zip: string,
  ): Promise<StoredPlace[]> {
    const items = await this.transport.queryIndex(
      ZIP_INDEX_NAME,
      `ZIP#${zip}`,
      `SNAP#${snapshotId}#`,
    );
    return items.filter((item) => item.itemType === "place").map(itemToPlace);
  }

  async searchPlacesByState(
    snapshotId: string,
    state: string,
    options: QueryOptions & { nameKeyPrefix?: string } = {},
  ): Promise<StoredPlace[]> {
    const items = await this.transport.queryIndex(
      STATE_INDEX_NAME,
      `STATE#${state}`,
      `SNAP#${snapshotId}#${options.nameKeyPrefix ?? ""}`,
      options,
    );
    return items.filter((item) => item.itemType === "place").map(itemToPlace);
  }

  async getNearby(
    snapshotId: string,
    originPlaceId: string,
  ): Promise<StoredNearby | null> {
    const { pk, sk } = keys.nearby(snapshotId, originPlaceId);
    const item = await this.transport.get(pk, sk);
    if (!item) return null;
    return {
      snapshotId,
      originPlaceId,
      radiusMiles: requireRange(item, "radiusMiles", 0, 1_000),
      fartherRadiusMiles:
        item.fartherRadiusMiles === undefined ||
        item.fartherRadiusMiles === null
          ? null
          : requireRange(item, "fartherRadiusMiles", 0, 1_000),
      rows: validatedNearbyRows(item),
    };
  }

  async putNearby(nearby: StoredNearby): Promise<void> {
    await this.transport.put(nearbyToItem(nearby));
  }

  async listLaunchSet(
    snapshotId: string,
  ): Promise<{ placeId: string; rank: number }[]> {
    const items = await this.transport.query(
      `SNAPSHOT#${snapshotId}`,
      "LAUNCH#",
    );
    return items
      .map((item) => ({
        placeId: requireString(item, "placeId"),
        rank: requireInteger(item, "rank"),
      }))
      .sort((a, b) => a.rank - b.rank);
  }

  async getPublishState(): Promise<PublishState | null> {
    const { pk, sk } = keys.publishPointer();
    const item = await this.transport.get(pk, sk);
    return item ? itemToPublishState(item) : null;
  }

  /**
   * Conditional pointer write: succeeds only when the stored
   * version still equals `expectedVersion` (0 means no pointer
   * yet), so two publishers cannot race past each other.
   */
  async putPublishState(
    state: PublishState,
    expectedVersion: number,
  ): Promise<boolean> {
    if (state.version !== expectedVersion + 1) return false;
    return this.transport.put(publishPointerToItem(state), {
      attribute: "version",
      equals: expectedVersion === 0 ? null : expectedVersion,
    });
  }

  /** Publish = pointer swap to an already-written snapshot. */
  async publishSnapshot(snapshotId: string): Promise<boolean> {
    const current = await this.getPublishState();
    const version = current?.version ?? 0;
    return this.putPublishState(
      {
        currentSnapshotId: snapshotId,
        previousSnapshotId: current?.currentSnapshotId ?? null,
        version: version + 1,
      },
      version,
    );
  }

  /** Rollback = pointer swap back; snapshot items are never deleted. */
  async rollbackSnapshot(): Promise<boolean> {
    const current = await this.getPublishState();
    if (!current?.previousSnapshotId) return false;
    return this.putPublishState(
      {
        currentSnapshotId: current.previousSnapshotId,
        previousSnapshotId: current.currentSnapshotId,
        version: current.version + 1,
      },
      current.version,
    );
  }

  async resolveCurrentSnapshot(now: Date): Promise<CurrentSnapshot | null> {
    const state = await this.getPublishState();
    if (!state?.currentSnapshotId) return null;
    const manifests = await this.transport.query(
      `SNAPSHOT#${state.currentSnapshotId}`,
      "MANIFEST#",
    );
    const staleAfterMs = SNAPSHOT_STALE_DAYS * 24 * 3600 * 1000;
    const stale = manifests.some((manifest) => {
      const retrievedAt = Date.parse(String(manifest.retrievedAt));
      return (
        Number.isNaN(retrievedAt) ||
        now.getTime() - retrievedAt > staleAfterMs ||
        // A future-dated manifest (bad seed date) must not pin
        // "real" data forever; allow one day of clock skew.
        retrievedAt - now.getTime() > 24 * 3600 * 1000
      );
    });
    return { state, manifests, stale, missing: manifests.length === 0 };
  }
}

/**
 * Cost model, us-east-1 on-demand list rates checked Jan 1, 2027
 * against AWS pricing summaries: $0.125 per million read request
 * units, $0.625 per million write request units, storage $0.25
 * per GB-month (first 25 GB free), PITR $0.20 per GB-month.
 * A write unit is 1 KB rounded up; an eventually consistent read
 * unit covers 4 KB at half a unit. Place writes also write both
 * GSIs (3 write units minimum). This is a planning model, not a
 * bill guarantee; the $5/month target is enforced by billing
 * alarms plus API throttling, since on-demand has no hard cap.
 */
export const DYNAMO_RATES = {
  readUnitCentsPerMillion: 12.5,
  writeUnitCentsPerMillion: 62.5,
  storageCentsPerGbMonth: 25,
  pitrCentsPerGbMonth: 20,
  freeStorageGb: 25,
} as const;

export interface CostScenario {
  poolPlaces: number;
  avgPlaceItemBytes: number;
  snapshotsRetained: number;
  readsPerMonth: number;
  publishWritesPerMonth: number;
}

export interface CostEstimate {
  storageGb: number;
  monthlyCents: number;
  readCents: number;
  writeCents: number;
  storageCents: number;
}

export function estimateMonthlyCost(scenario: CostScenario): CostEstimate {
  const writeUnitsPerPlace = Math.ceil(scenario.avgPlaceItemBytes / 1024) * 3; // table + 2 GSIs
  const writeUnits = scenario.publishWritesPerMonth * writeUnitsPerPlace;
  const readUnits = scenario.readsPerMonth * 0.5; // eventual, <=4 KB
  // Table + GSI projections, retained snapshots, 100 byte/item overhead.
  const storageBytes =
    scenario.poolPlaces *
    scenario.snapshotsRetained *
    (scenario.avgPlaceItemBytes * 2.2 + 100);
  const storageGb = storageBytes / 1e9;
  const billableGb = Math.max(0, storageGb - DYNAMO_RATES.freeStorageGb);
  const readCents = (readUnits / 1e6) * DYNAMO_RATES.readUnitCentsPerMillion;
  const writeCents = (writeUnits / 1e6) * DYNAMO_RATES.writeUnitCentsPerMillion;
  const storageCents =
    billableGb *
    (DYNAMO_RATES.storageCentsPerGbMonth + DYNAMO_RATES.pitrCentsPerGbMonth);
  return {
    storageGb,
    readCents,
    writeCents,
    storageCents,
    monthlyCents: readCents + writeCents + storageCents,
  };
}
