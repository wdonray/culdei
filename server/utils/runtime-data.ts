/**
 * Runtime data path (#140/#141, #123): published DynamoDB snapshot
 * when configured, labeled sample seeds otherwise.
 *
 * Configuration (no repo secrets; table/region names are not secret):
 *   CULDEI_DYNAMODB_TABLE   explicit table, or "off" to force sample
 *   CULDEI_DYNAMODB_REGION  or AWS_REGION (default us-east-1)
 * Amplify env vars are build-time only and never reach the SSR Lambda
 * (#141, Jan 1 2027), so when Lambda role credentials are present and
 * no table is named, the provisioned defaults apply: table "culdei",
 * region us-east-1. Explicit env always overrides; "off" disables.
 *   CULDEI_DYNAMODB_ENDPOINT optional override (local dynalite)
 *   AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_SESSION_TOKEN
 *     supplied by the Amplify Lambda runtime role in production.
 *
 * Fallback rule: unconfigured, unreachable, unpublished, missing, or
 * stale (manifests over 400 days) all serve the labeled sample
 * seeds. Stale real data is never silently served as current, and
 * sample data is never labeled real. Budget and cash are calculated
 * only; nothing here stores or logs them.
 *
 * Scaling guards (#123): no runtime path scans the 7,579-place
 * pool. ZIP resolution is one GSI1 query returning the ZIP item
 * with every candidate; city/state search is a capped GSI2 prefix
 * query inside one state partition; bare-name search reads one
 * name shard; covered counts and featured read the summary item;
 * state browse pages 50 at a time through GSI2 with a cursor;
 * nearest reads only the geo shards covering its radius. The one
 * bounded exception is a pre-v3 snapshot (45 places, no summary or
 * shards), where partition reads are capped at 501 items and a
 * larger partition without a summary is treated as unavailable
 * rather than scanned.
 */
import {
  analyticsEventItem,
  correctionItem,
  CuldeiRepository,
  itemToPlace,
  searchNameKey,
  STATE_INDEX_NAME,
  ZIP_INDEX_NAME,
  type DynamoItem,
  type StoredNearby,
  type StoredPlace,
} from "./dynamo";
import { DynamoHttpTransport } from "./dynamo-http";
import {
  PLACES,
  toSummary,
  SAMPLE_PLACE_CENTERS,
  searchPlaces,
  type PlaceRecord,
} from "./places";
import {
  nearestPlace,
  NEAREST_MAX_MILES,
  type NearestPlace,
  type PlaceCenter,
} from "./nearest-place";
import type {
  PlaceResolutionState,
  PlaceSearchResponse,
  PlaceSummary,
} from "#shared/contracts";
import { qualityLabel, qualityLabelForRange } from "#shared/quality-label";
import {
  freshnessFromManifests,
  freshnessFromSource,
  type DataFreshness,
} from "#shared/freshness";
import {
  attributionContract,
  type CorrectionReport,
} from "#shared/trust-contracts";
import type { AnalyticsEvent } from "#shared/observability";
import {
  buildAnalyticsSummary,
  countAnalyticsEvents,
  type AnalyticsSummary,
} from "#shared/analytics-summary";

export interface RuntimeDataConfig {
  tableName: string;
  region: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export function runtimeDataConfig(
  env: Record<string, string | undefined> = process.env,
): RuntimeDataConfig | null {
  const explicitTable = env.CULDEI_DYNAMODB_TABLE?.trim();
  if (
    explicitTable &&
    ["off", "none", "disabled"].includes(explicitTable.toLowerCase())
  ) {
    return null;
  }
  const accessKeyId = env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY?.trim();
  if (!accessKeyId || !secretAccessKey) return null;
  const tableName = explicitTable || "culdei";
  const region =
    env.CULDEI_DYNAMODB_REGION?.trim() ||
    env.AWS_REGION?.trim() ||
    env.AWS_DEFAULT_REGION?.trim() ||
    "us-east-1";
  if (!/^[a-z]{2}-[a-z]+-\d$/.test(region)) return null;
  const endpoint =
    env.CULDEI_DYNAMODB_ENDPOINT?.trim() ||
    `https://dynamodb.${region}.amazonaws.com`;
  const endpointOk =
    /^https:\/\/dynamodb\.[a-z]{2}-[a-z]+-\d\.amazonaws\.com$/.test(endpoint) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(endpoint);
  if (!endpointOk) return null;
  return {
    tableName,
    region,
    endpoint,
    accessKeyId,
    secretAccessKey,
    sessionToken: env.AWS_SESSION_TOKEN?.trim() || undefined,
  };
}

export interface ResolvedPlace {
  place: PlaceRecord;
  nearbyPool: PlaceRecord[];
  /**
   * Pinned nearby radius from the stored snapshot; undefined in
   * sample mode, where the radius adapts from the sample seeds.
   */
  nearbyRadiusMiles?: number;
  /** Manifest freshness of the serving snapshot (sample: seed source). */
  freshness: DataFreshness;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CACHE_TTL_MS = 60_000;
/** Pre-v3 partition reads stop here; v3 never needs them. */
const LEGACY_PARTITION_CAP = 501;
export const STATE_PAGE_SIZE = 50;
let repositoryOverride: CuldeiRepository | null = null;
let snapshotCache: CacheEntry<{
  id: string;
  freshness: DataFreshness;
} | null> | null = null;
let summaryCache:
  (CacheEntry<DynamoItem | null> & { snapshotId: string }) | null = null;
const placeCache = new Map<string, CacheEntry<ResolvedPlace | null>>();
const PLACE_CACHE_CAP = 500;
function cachePlace(
  placeId: string,
  value: ResolvedPlace | null,
  now: Date,
): void {
  for (const [key, entry] of placeCache) {
    if (entry.expiresAt <= now.getTime()) placeCache.delete(key);
  }
  placeCache.delete(placeId);
  while (placeCache.size >= PLACE_CACHE_CAP) {
    const oldest = placeCache.keys().next().value;
    if (oldest === undefined) break;
    placeCache.delete(oldest);
  }
  placeCache.set(placeId, { value, expiresAt: now.getTime() + CACHE_TTL_MS });
}

/** Test seam: inject an in-memory repository; null restores env config. */
export function setRepositoryForTests(
  repository: CuldeiRepository | null,
): void {
  repositoryOverride = repository;
  snapshotCache = null;
  summaryCache = null;
  analyticsSummaryCache = null;
  placeCache.clear();
}

function repository(): CuldeiRepository | null {
  if (repositoryOverride) return repositoryOverride;
  const config = runtimeDataConfig();
  if (!config) return null;
  return new CuldeiRepository(
    new DynamoHttpTransport({ ...config, timeoutMs: 2_500 }),
  );
}

async function currentSnapshot(
  repo: CuldeiRepository,
  now: Date,
): Promise<{ id: string; freshness: DataFreshness } | null> {
  if (snapshotCache && snapshotCache.expiresAt > now.getTime()) {
    return snapshotCache.value;
  }
  const current = await repo.resolveCurrentSnapshot(now);
  const value =
    current &&
    !current.stale &&
    !current.missing &&
    current.state.currentSnapshotId
      ? {
          id: current.state.currentSnapshotId,
          // Freshness comes from the manifests of the snapshot that
          // is actually serving, so a weekly refresh moves the
          // user-facing date only when it really publishes.
          freshness: freshnessFromManifests(
            current.manifests.map((manifest) => ({
              sourceId: manifest.sourceId,
              vintage: manifest.vintage,
              retrievedAt: manifest.retrievedAt,
            })),
          ),
        }
      : null;
  snapshotCache = { value, expiresAt: now.getTime() + CACHE_TTL_MS };
  summaryCache = null;
  return value;
}

async function currentSnapshotId(
  repo: CuldeiRepository,
  now: Date,
): Promise<string | null> {
  return (await currentSnapshot(repo, now))?.id ?? null;
}

function sampleFreshness(): DataFreshness {
  const seed = PLACES[0];
  return seed
    ? freshnessFromSource(seed.sourceLabel, seed.sourceDate)
    : { updatedAt: null, vintages: [] };
}

/** Coverage summary item; null on a pre-v3 snapshot. Cached 60s. */
async function coverageSummary(
  repo: CuldeiRepository,
  snapshotId: string,
  now: Date,
): Promise<DynamoItem | null> {
  if (
    summaryCache &&
    summaryCache.snapshotId === snapshotId &&
    summaryCache.expiresAt > now.getTime()
  ) {
    return summaryCache.value;
  }
  const value = await repo.getSnapshotItem(snapshotId, "SUMMARY#coverage");
  summaryCache = {
    value,
    snapshotId,
    expiresAt: now.getTime() + CACHE_TTL_MS,
  };
  return value;
}

export function storedToRecord(
  stored: StoredPlace,
  distanceMiles = 0,
): PlaceRecord {
  return {
    id: stored.id,
    name: stored.name,
    state: stored.state,
    zip: stored.zip ?? "",
    geography:
      stored.geography === "county" || stored.geography === "state"
        ? stored.geography
        : "place",
    modeledPriceCents: stored.modeledPriceCents,
    priceTiers:
      stored.tierLowerCents && stored.tierHigherCents && stored.tierBand
        ? {
            lowerCents: stored.tierLowerCents,
            higherCents: stored.tierHigherCents,
            band: stored.tierBand,
          }
        : null,
    priceRangeLowCents: stored.priceRangeLowCents ?? null,
    priceRangeHighCents: stored.priceRangeHighCents ?? null,
    dataMode: stored.dataMode ?? "real",
    annualTaxCents: stored.annualTaxCents,
    annualInsuranceCents: stored.annualInsuranceCents,
    closingBps: stored.closingBps,
    distanceMiles,
    monthlyUtilitiesCents: stored.monthlyUtilitiesCents ?? null,
    relativeMoeBps: stored.relativeMoeBps,
    sourceLabel: stored.sourceLabel,
    sourceDate: stored.sourceDate,
    qualityLabel:
      stored.geography === "county" || stored.geography === "state"
        ? stored.qualityLabel
        : qualityLabel(stored.relativeMoeBps),
  };
}

function nearbyPoolFrom(
  origin: StoredPlace,
  nearby: StoredNearby | null,
): PlaceRecord[] {
  if (!nearby) return [];
  return nearby.rows.map((row) => ({
    id: row.placeId ?? `place-${row.geoid}`,
    name: row.name,
    state: row.state,
    zip: row.zip ?? "",
    geography: "place" as const,
    modeledPriceCents: row.modeledPriceCents,
    priceRangeLowCents: row.priceRangeLowCents ?? null,
    priceRangeHighCents: row.priceRangeHighCents ?? null,
    dataMode: "real" as const,
    annualTaxCents: row.annualTaxCents ?? origin.annualTaxCents,
    annualInsuranceCents:
      row.annualInsuranceCents ?? origin.annualInsuranceCents,
    closingBps: origin.closingBps,
    distanceMiles: row.distanceTenthsMile / 10,
    monthlyUtilitiesCents: row.monthlyUtilitiesCents ?? null,
    relativeMoeBps: row.relativeMoeBps,
    sourceLabel: origin.sourceLabel,
    sourceDate: origin.sourceDate,
    qualityLabel: qualityLabel(row.relativeMoeBps),
  }));
}

/**
 * Resolve a place for calculation. Real snapshot first; sample seed
 * fallback for the six sample places; null when neither covers it.
 * County/state fallback records carry no nearby list, honestly:
 * nearby is a place-to-place comparison.
 */
export async function resolvePlace(
  placeId: string,
  now = new Date(),
): Promise<ResolvedPlace | null> {
  const cached = placeCache.get(placeId);
  if (cached && cached.expiresAt > now.getTime()) return cached.value;

  let resolved: ResolvedPlace | null = null;
  let liveSnapshot = false;
  const repo = repository();
  if (repo) {
    try {
      const snapshot = await currentSnapshot(repo, now);
      const snapshotId = snapshot?.id;
      if (snapshotId && snapshot) {
        liveSnapshot = true;
        const stored = await repo.getPlace(snapshotId, placeId);
        if (stored) {
          if (stored.geography === "county" || stored.geography === "state") {
            resolved = {
              place: storedToRecord(stored),
              nearbyPool: [],
              nearbyRadiusMiles: 100,
              freshness: snapshot.freshness,
            };
          } else {
            const nearby = await repo.getNearby(snapshotId, placeId);
            // A place without its nearby item is a partial snapshot,
            // not a real result with a made-up radius.
            if (nearby) {
              resolved = {
                place: storedToRecord(stored),
                nearbyPool: nearbyPoolFrom(stored, nearby),
                nearbyRadiusMiles: nearby.radiusMiles,
                freshness: snapshot.freshness,
              };
            }
          }
        }
      }
    } catch {
      resolved = null;
      liveSnapshot = false; // fall through to labeled sample seeds
    }
  }
  // Live snapshot is the coverage truth: sample-only places do not
  // silently mix into real mode. Sample fallback is for an
  // unavailable, unpublished, or stale snapshot only.
  if (!resolved && liveSnapshot) {
    cachePlace(placeId, null, now);
    return null;
  }
  if (!resolved) {
    const sample = PLACES.find((place) => place.id === placeId);
    if (sample) {
      resolved = {
        place: sample,
        nearbyPool: PLACES.filter((place) => place.id !== placeId),
        freshness: sampleFreshness(),
      };
    }
  }
  cachePlace(placeId, resolved, now);
  return resolved;
}

function summaryOf(stored: StoredPlace): PlaceSummary {
  return toSummary(storedToRecord(stored));
}

function resolutionForCount(count: number): PlaceResolutionState {
  if (count === 0) return "uncovered";
  if (count === 1) return "single";
  return "ambiguous";
}

function zipAttribution(): string | null {
  return (
    attributionContract("census-zcta-relationship")?.attributionText ?? null
  );
}

/**
 * Search covered places with shared resolution states (#123).
 * Exact ZIP returns every candidate plus the total; typing
 * prefixes cap at the limit. Real data is the coverage truth: no
 * match means uncovered, never a silent sample-seed answer.
 */
export async function searchRuntimePlaces(
  query: string,
  limit = 10,
  now = new Date(),
): Promise<PlaceSearchResponse> {
  const trimmed = query.trim();
  const repo = repository();
  if (repo) {
    try {
      const snapshot = await currentSnapshot(repo, now);
      if (snapshot && !trimmed) {
        return {
          places: [],
          total: 0,
          resolution: "uncovered",
          attribution: null,
          freshness: snapshot.freshness,
        };
      }
      if (snapshot && trimmed) {
        const result = await searchSnapshot(
          repo,
          snapshot.id,
          trimmed,
          limit,
          now,
        );
        return { ...result, freshness: snapshot.freshness };
      }
    } catch {
      // fall through to labeled sample search
    }
  }
  if (!trimmed) {
    return {
      places: [],
      total: 0,
      resolution: "uncovered",
      attribution: null,
      freshness: sampleFreshness(),
    };
  }
  const matches = searchPlaces(trimmed, Number.MAX_SAFE_INTEGER);
  return {
    places: matches.slice(0, Math.max(0, limit)),
    total: matches.length,
    resolution: resolutionForCount(matches.length),
    attribution: null,
    freshness: sampleFreshness(),
  };
}

async function searchSnapshot(
  repo: CuldeiRepository,
  snapshotId: string,
  trimmed: string,
  limit: number,
  now: Date,
): Promise<Omit<PlaceSearchResponse, "freshness">> {
  const cap = Math.max(0, limit);
  if (/^\d{5}$/.test(trimmed)) {
    // Attribution is fail-closed: a ZIP resolution never renders
    // without its ZCTA attribution contract.
    const attribution = zipAttribution();
    if (!attribution) {
      return { places: [], total: 0, resolution: "failed", attribution: null };
    }
    const items = await repo.queryIndexItems(
      ZIP_INDEX_NAME,
      `ZIP#${trimmed}`,
      `SNAP#${snapshotId}#`,
    );
    const zipItem = items.find((item) => item.itemType === "zip-index");
    if (zipItem) {
      const candidates = Array.isArray(zipItem.candidates)
        ? (zipItem.candidates as PlaceSummary[])
        : [];
      const kind = String(zipItem.kind ?? "uncovered");
      const resolution: PlaceResolutionState =
        kind === "single"
          ? "single"
          : kind === "choice"
            ? "ambiguous"
            : kind === "county" || kind === "state"
              ? "partial"
              : "uncovered";
      // Exact ZIP: every match, alphabetical as stored, no cap and
      // no preselect. Land share stays in the item as evidence; it
      // never orders or picks a candidate.
      return {
        places: candidates,
        total: candidates.length,
        resolution,
        attribution,
      };
    }
    // Pre-v3 snapshot: a place item carrying this ZIP (Hamburg).
    const legacy = items
      .filter((item) => item.itemType === "place")
      .map(itemToPlace)
      .map(summaryOf);
    return {
      places: legacy,
      total: legacy.length,
      resolution: resolutionForCount(legacy.length),
      attribution,
    };
  }
  if (/^\d+$/.test(trimmed)) {
    // ZIP prefix while typing: suggestions wait for five digits
    // rather than guessing from a partial ZIP.
    return { places: [], total: 0, resolution: "uncovered", attribution: null };
  }

  const stateMatch = trimmed.match(/,\s*([A-Za-z]{2})$/);
  if (stateMatch) {
    const state = stateMatch[1]!.toUpperCase();
    const namePart = trimmed.slice(0, stateMatch.index).trim();
    const needle = normalizePlaceName(namePart);
    let stored = await repo.searchPlacesByState(snapshotId, state, {
      nameKeyPrefix: searchNameKey(namePart),
      limit: 50,
    });
    if (
      stored.length === 0 &&
      !(await coverageSummary(repo, snapshotId, now))
    ) {
      // Pre-v3 GSI sort keys carry ZIP, not name: one bounded state
      // partition read, filtered here. V3 never takes this path.
      stored = await repo.searchPlacesByState(snapshotId, state, {
        limit: LEGACY_PARTITION_CAP,
      });
    }
    const matches = stored
      .filter(
        (place) => !needle || normalizePlaceName(place.name).includes(needle),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    const exact = matches.filter(
      (place) => normalizePlaceName(place.name) === needle,
    );
    return {
      places: matches.slice(0, cap).map(summaryOf),
      total: matches.length,
      resolution: resolutionForCount(
        exact.length > 0 ? exact.length : matches.length,
      ),
      attribution: null,
    };
  }

  if (/^[A-Za-z]{2}$/.test(trimmed)) {
    const state = trimmed.toUpperCase();
    const stored = await repo.searchPlacesByState(snapshotId, state, {
      limit: cap,
    });
    const summary = await coverageSummary(repo, snapshotId, now);
    const states = Array.isArray(summary?.states)
      ? (summary.states as { state: string; count: number }[])
      : [];
    const total =
      states.find((entry) => entry.state === state)?.count ?? stored.length;
    return {
      places: stored.map(summaryOf),
      total,
      resolution: resolutionForCount(total),
      attribution: null,
    };
  }

  // Bare name: one name shard, exact matches first, then
  // alphabetical. Prefix typing caps at the limit; the total is
  // the shard match count.
  const needle = normalizePlaceName(trimmed);
  const letter = searchNameKey(trimmed).slice(0, 2);
  const shard = letter
    ? await repo.getSnapshotItem(snapshotId, `NAME#${letter}`)
    : null;
  if (shard && Array.isArray(shard.rows)) {
    const rows = shard.rows as [
      string,
      string,
      string,
      number,
      number,
      number,
      string,
    ][];
    const matches = rows
      .filter((row) => normalizePlaceName(row[1]).startsWith(needle))
      .sort((a, b) => {
        const exactA = normalizePlaceName(a[1]) === needle ? 0 : 1;
        const exactB = normalizePlaceName(b[1]) === needle ? 0 : 1;
        return (
          exactA - exactB ||
          a[1].localeCompare(b[1]) ||
          a[2].localeCompare(b[2])
        );
      });
    const exactCount = matches.filter(
      (row) => normalizePlaceName(row[1]) === needle,
    ).length;
    return {
      places: matches.slice(0, cap).map((row) => ({
        id: row[0],
        name: row[1],
        state: row[2],
        zip: "",
        geography: "place" as const,
        modeledPriceCents: row[3],
        priceRangeLowCents: row[4],
        priceRangeHighCents: row[5],
        dataMode: "real" as const,
        sourceLabel: String(shard.sourceLabel ?? ""),
        sourceDate: String(shard.sourceDate ?? ""),
        qualityLabel: qualityLabelForRange(row[3], row[4], row[5]),
      })),
      total: matches.length,
      resolution: resolutionForCount(
        exactCount > 0 ? exactCount : matches.length,
      ),
      attribution: null,
    };
  }
  if (await coverageSummary(repo, snapshotId, now)) {
    // V3 snapshot with no shard for this prefix: honestly uncovered.
    return { places: [], total: 0, resolution: "uncovered", attribution: null };
  }
  // Pre-v3 snapshot: bounded partition read (45 places).
  const items = await repo.queryByPartition(
    `SNAPSHOT#${snapshotId}`,
    "PLACE#",
    { limit: LEGACY_PARTITION_CAP },
  );
  if (items.length >= LEGACY_PARTITION_CAP) {
    return { places: [], total: 0, resolution: "failed", attribution: null };
  }
  const matches = items
    .map(itemToPlace)
    .filter((place) =>
      normalizePlaceName(`${place.name} ${place.state}`).includes(needle),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    places: matches.slice(0, cap).map(summaryOf),
    total: matches.length,
    resolution: resolutionForCount(matches.length),
    attribution: null,
  };
}

export interface CoveredPlaces {
  dataMode: "real" | "sample";
  totalPlaces: number;
  totalStates: number;
  states: { state: string; count: number }[];
  /** Featured place summaries, alphabetical; separate from coverage. */
  featured: PlaceSummary[];
  featuredIds: string[];
  freshness: DataFreshness;
}

/**
 * Covered-place directory summary for the Places index (#135,
 * #123). Counts and featured come from the summary item in one
 * GetItem; sample fallback lists only the sample seeds and no
 * featured pages. A pre-v3 snapshot derives the same shape from a
 * bounded partition read.
 */
export async function listCoveredPlaces(
  now = new Date(),
): Promise<CoveredPlaces> {
  const repo = repository();
  if (repo) {
    try {
      const snapshot = await currentSnapshot(repo, now);
      const snapshotId = snapshot?.id;
      if (snapshotId && snapshot) {
        const summary = await coverageSummary(repo, snapshotId, now);
        if (summary) {
          const featured = Array.isArray(summary.featured)
            ? (summary.featured as PlaceSummary[])
            : [];
          const states = Array.isArray(summary.states)
            ? (summary.states as { state: string; count: number }[])
            : [];
          return {
            dataMode: "real",
            totalPlaces: Number(summary.totalPlaces ?? 0),
            totalStates: Number(summary.totalStates ?? states.length),
            states,
            featured,
            featuredIds: featured.map((place) => place.id),
            freshness: snapshot.freshness,
          };
        }
        const items = await repo.queryByPartition(
          `SNAPSHOT#${snapshotId}`,
          "PLACE#",
          { limit: LEGACY_PARTITION_CAP },
        );
        if (items.length < LEGACY_PARTITION_CAP) {
          const places = items.map(itemToPlace).map(summaryOf);
          const stateCounts = new Map<string, number>();
          for (const place of places) {
            stateCounts.set(
              place.state,
              (stateCounts.get(place.state) ?? 0) + 1,
            );
          }
          const launch = await repo.listLaunchSet(snapshotId);
          const byId = new Map(places.map((place) => [place.id, place]));
          const featured = launch
            .map((entry) => byId.get(entry.placeId))
            .filter((place): place is PlaceSummary => Boolean(place))
            .sort((a, b) => a.name.localeCompare(b.name));
          return {
            dataMode: "real",
            totalPlaces: places.length,
            totalStates: stateCounts.size,
            states: [...stateCounts.entries()]
              .map(([state, count]) => ({ state, count }))
              .sort((a, b) => a.state.localeCompare(b.state)),
            featured,
            featuredIds: featured.map((place) => place.id),
            freshness: snapshot.freshness,
          };
        }
      }
    } catch {
      // fall through to labeled sample seeds
    }
  }
  const sampleStates = new Map<string, number>();
  for (const place of PLACES) {
    sampleStates.set(place.state, (sampleStates.get(place.state) ?? 0) + 1);
  }
  return {
    dataMode: "sample",
    totalPlaces: PLACES.length,
    totalStates: sampleStates.size,
    states: [...sampleStates.entries()]
      .map(([state, count]) => ({ state, count }))
      .sort((a, b) => a.state.localeCompare(b.state)),
    featured: [],
    featuredIds: [],
    freshness: sampleFreshness(),
  };
}

export interface StatePlacesPage {
  dataMode: "real" | "sample";
  state: string;
  total: number;
  pageSize: number;
  places: PlaceSummary[];
  nextCursor: string | null;
  freshness: DataFreshness;
}

function encodeCursor(item: DynamoItem): string {
  const key = {
    pk: item.pk,
    sk: item.sk,
    gsi2pk: String(item.gsi2pk ?? ""),
    gsi2sk: String(item.gsi2sk ?? ""),
  };
  return Buffer.from(JSON.stringify(key), "utf8").toString("base64url");
}

/** A cursor that is malformed or bound to another state/snapshot. */
export class InvalidCursorError extends Error {
  constructor() {
    super("That page link is not valid.");
    this.name = "InvalidCursorError";
  }
}

const CURSOR_FIELDS = ["pk", "sk", "gsi2pk", "gsi2sk"] as const;

/**
 * Decode and bind a state-browse cursor. Absent cursor means first
 * page; a present-but-invalid cursor is an error, never a silent
 * restart at page one. The key must name this state and the
 * currently published snapshot, so a cursor cannot be replayed
 * across states or across a snapshot publish/rollback.
 */
function decodeCursor(
  cursor: string | null | undefined,
  state: string,
  snapshotId: string,
): Record<string, string> | undefined {
  if (cursor === null || cursor === undefined || cursor === "") {
    return undefined;
  }
  if (cursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    throw new InvalidCursorError();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw new InvalidCursorError();
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new InvalidCursorError();
  }
  const record = parsed as Record<string, unknown>;
  if (
    Object.keys(record).sort().join(",") !== [...CURSOR_FIELDS].sort().join(",")
  ) {
    throw new InvalidCursorError();
  }
  const key: Record<string, string> = {};
  for (const field of CURSOR_FIELDS) {
    const value = record[field];
    if (typeof value !== "string" || !value || value.length > 256) {
      throw new InvalidCursorError();
    }
    key[field] = value;
  }
  if (
    key.pk !== `SNAPSHOT#${snapshotId}` ||
    !key.sk!.startsWith("PLACE#") ||
    key.gsi2pk !== `STATE#${state}` ||
    !key.gsi2sk!.startsWith(`SNAP#${snapshotId}#`) ||
    !key.gsi2sk!.endsWith(`#${key.sk!.slice("PLACE#".length)}`)
  ) {
    throw new InvalidCursorError();
  }
  return key;
}

/**
 * One alphabetical page of a state's covered places (#123): 50 per
 * page through the state GSI with an opaque cursor, never the
 * whole pool. Sample fallback pages the sample seeds the same way.
 */
export async function listStatePlaces(
  state: string,
  cursor?: string | null,
  now = new Date(),
): Promise<StatePlacesPage> {
  const normalizedState = state.trim().toUpperCase();
  if (cursor && !/^[A-Z]{2}$/.test(normalizedState)) {
    throw new InvalidCursorError();
  }
  const repo = repository();
  if (repo && /^[A-Z]{2}$/.test(normalizedState)) {
    try {
      const snapshot = await currentSnapshot(repo, now);
      const snapshotId = snapshot?.id;
      if (snapshotId && snapshot) {
        const startKey = decodeCursor(cursor, normalizedState, snapshotId);
        const items = await repo.queryIndexItems(
          STATE_INDEX_NAME,
          `STATE#${normalizedState}`,
          `SNAP#${snapshotId}#`,
          { limit: STATE_PAGE_SIZE + 1, startKey },
        );
        const pageItems = items.slice(0, STATE_PAGE_SIZE);
        const summary = await coverageSummary(repo, snapshotId, now);
        const states = Array.isArray(summary?.states)
          ? (summary.states as { state: string; count: number }[])
          : [];
        const total =
          states.find((entry) => entry.state === normalizedState)?.count ??
          pageItems.length;
        const places = pageItems
          .filter((item) => item.itemType === "place")
          .map(itemToPlace)
          .map(summaryOf)
          .sort((a, b) => a.name.localeCompare(b.name));
        return {
          dataMode: "real",
          state: normalizedState,
          total,
          pageSize: STATE_PAGE_SIZE,
          places,
          nextCursor:
            items.length > STATE_PAGE_SIZE && pageItems.length > 0
              ? encodeCursor(pageItems[pageItems.length - 1]!)
              : null,
          freshness: snapshot.freshness,
        };
      }
    } catch (error) {
      if (error instanceof InvalidCursorError) throw error;
      // fall through to labeled sample seeds
    }
  }
  if (cursor) {
    // Sample seeds fit one page and mint no cursor; any cursor in
    // sample mode is stale or forged, not a first-page request.
    throw new InvalidCursorError();
  }
  const sample = PLACES.filter((place) => place.state === normalizedState)
    .map(toSummary)
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    dataMode: "sample",
    state: normalizedState,
    total: sample.length,
    pageSize: STATE_PAGE_SIZE,
    places: sample.slice(0, STATE_PAGE_SIZE),
    nextCursor: null,
    freshness: sampleFreshness(),
  };
}

/** St./Saint and punctuation-insensitive place-name matching. */
export function normalizePlaceName(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bsaint\b/g, "st")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Data mode for health reporting; never throws. */
export async function runtimeDataMode(
  now = new Date(),
): Promise<"real" | "sample-seed"> {
  const repo = repository();
  if (!repo) return "sample-seed";
  try {
    return (await currentSnapshotId(repo, now)) ? "real" : "sample-seed";
  } catch {
    return "sample-seed";
  }
}

/**
 * Nearest covered place to rounded coordinates (#133, #123). Real
 * mode reads only the geo shards covering the 75-mile radius;
 * a pre-v3 snapshot uses a bounded partition read. Coordinates are
 * used for this comparison only: never stored, logged, or cached.
 */
export async function nearestRuntimePlace(
  lat: number,
  lng: number,
  now = new Date(),
): Promise<NearestPlace | null> {
  const repo = repository();
  if (repo) {
    try {
      const snapshotId = await currentSnapshotId(repo, now);
      if (snapshotId) {
        const summary = await coverageSummary(repo, snapshotId, now);
        if (summary) {
          const latSpan = NEAREST_MAX_MILES / 69;
          const lonSpan =
            NEAREST_MAX_MILES /
            Math.max(20, 69 * Math.cos((lat * Math.PI) / 180));
          const centers: PlaceCenter[] = [];
          const reads: Promise<DynamoItem | null>[] = [];
          for (
            let cellLat = Math.floor(lat - latSpan);
            cellLat <= Math.floor(lat + latSpan);
            cellLat += 1
          ) {
            for (
              let cellLon = Math.floor(lng - lonSpan);
              cellLon <= Math.floor(lng + lonSpan);
              cellLon += 1
            ) {
              reads.push(
                repo.getSnapshotItem(snapshotId, `GEO#${cellLat}_${cellLon}`),
              );
            }
          }
          for (const shard of await Promise.all(reads)) {
            if (!shard || !Array.isArray(shard.rows)) continue;
            for (const row of shard.rows as [
              string,
              string,
              string,
              number,
              number,
            ][]) {
              centers.push({
                id: row[0],
                name: row[1],
                state: row[2],
                zip: "",
                lat: row[3] / 1e6,
                lon: row[4] / 1e6,
              });
            }
          }
          return nearestPlace(lat, lng, centers);
        }
        const items = await repo.queryByPartition(
          `SNAPSHOT#${snapshotId}`,
          "PLACE#",
          { limit: LEGACY_PARTITION_CAP },
        );
        if (items.length >= LEGACY_PARTITION_CAP) return null;
        const centers: PlaceCenter[] = items
          .map(itemToPlace)
          .filter(
            (place) =>
              place.latMicrodegrees !== undefined &&
              place.lonMicrodegrees !== undefined,
          )
          .map((place) => ({
            id: place.id,
            name: place.name,
            state: place.state,
            zip: place.zip ?? "",
            lat: place.latMicrodegrees! / 1e6,
            lon: place.lonMicrodegrees! / 1e6,
          }));
        return nearestPlace(lat, lng, centers);
      }
    } catch {
      // fall through to sample centers
    }
  }
  const centers: PlaceCenter[] = PLACES.flatMap((place) => {
    const center = SAMPLE_PLACE_CENTERS[place.id];
    return center
      ? [
          {
            id: place.id,
            name: place.name,
            state: place.state,
            zip: place.zip,
            lat: center.lat,
            lon: center.lon,
          },
        ]
      : [];
  });
  return nearestPlace(lat, lng, centers);
}

/** Corrections storage exists only when Dynamo is configured (#130). */
export function correctionsStorageAvailable(): boolean {
  return repository() !== null;
}

/**
 * Store one correction report (#130): status "new", 180-day TTL,
 * unique sort key so same-millisecond reports never overwrite.
 * Returns false when storage is unconfigured; throws on write
 * failure so the route can say nothing was stored.
 */
export async function storeCorrectionReport(
  report: CorrectionReport,
  now = new Date(),
): Promise<boolean> {
  const repo = repository();
  if (!repo) return false;
  const suffix = Math.random().toString(36).slice(2, 10);
  await repo.putItem(
    correctionItem(report, `${now.toISOString()}#${suffix}`, now),
  );
  return true;
}

/**
 * Store one analytics event (#129): day partition from the server
 * clock, enum props only, 400-day TTL. Returns false when storage
 * is unconfigured; throws on write failure. The route drops either
 * outcome silently with 204: analytics must never break the page,
 * and a dropped event is never claimed as stored.
 */
export async function storeAnalyticsEvent(
  event: AnalyticsEvent,
  now = new Date(),
): Promise<boolean> {
  const repo = repository();
  if (!repo) return false;
  const suffix = Math.random().toString(36).slice(2, 10);
  await repo.putItem(
    analyticsEventItem(
      event,
      now.toISOString().slice(0, 10),
      now.toISOString(),
      suffix,
      now,
    ),
  );
  return true;
}

/**
 * Public aggregate analytics summary (#233). Counting is on
 * (#129): events are day-partition items, so totals are a Query
 * per day partition, counted here and cached five minutes. All
 * time starts when counting began (Jan 2, 2027) and never reads
 * past the 400-day TTL. Requires the runtime IAM Query grant on
 * ANALYTICS#* (docs/backend/iam/runtime-policy.json); until that
 * policy is applied in AWS the query fails and the summary is
 * honestly unavailable, never fake zeros.
 */
let analyticsSummaryCache: CacheEntry<AnalyticsSummary> | null = null;
const ANALYTICS_START = Date.UTC(2027, 0, 2);
const DAY_MS = 24 * 60 * 60 * 1000;

export async function readAnalyticsSummary(
  now = new Date(),
): Promise<AnalyticsSummary> {
  if (
    analyticsSummaryCache &&
    analyticsSummaryCache.expiresAt > now.getTime()
  ) {
    return analyticsSummaryCache.value;
  }
  const repo = repository();
  if (!repo) return buildAnalyticsSummary(null, now);
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const days = Math.min(
    400,
    Math.max(1, Math.floor((today - ANALYTICS_START) / DAY_MS) + 1),
  );
  const dates = Array.from({ length: days }, (_, index) =>
    new Date(today - index * DAY_MS).toISOString().slice(0, 10),
  );
  const namesByDay: string[][] = [];
  for (let index = 0; index < dates.length; index += 20) {
    const batch = await Promise.all(
      dates
        .slice(index, index + 20)
        .map((date) => repo.queryByPartition(`ANALYTICS#${date}`, "EVENT#")),
    );
    for (const items of batch) {
      namesByDay.push(
        items
          .filter((item) => item.itemType === "analytics-event")
          .map((item) => String(item.event ?? "")),
      );
    }
  }
  const range = (dayCount: number) =>
    countAnalyticsEvents(namesByDay.slice(0, dayCount).flat());
  const summary = buildAnalyticsSummary(
    {
      status: "collecting",
      ranges: { "7d": range(7), "30d": range(30), all: range(days) },
    },
    now,
  );
  analyticsSummaryCache = {
    value: summary,
    expiresAt: now.getTime() + 5 * 60_000,
  };
  return summary;
}
