/**
 * Runtime data path (#140/#141): published DynamoDB snapshot when
 * configured, labeled sample seeds otherwise.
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
 */
import {
  CuldeiRepository,
  itemToPlace,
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
  type NearestPlace,
  type PlaceCenter,
} from "./nearest-place";
import type { PlaceSummary } from "#shared/contracts";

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
  return {
    tableName,
    region,
    endpoint:
      env.CULDEI_DYNAMODB_ENDPOINT?.trim() ||
      `https://dynamodb.${region}.amazonaws.com`,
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
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CACHE_TTL_MS = 60_000;
let repositoryOverride: CuldeiRepository | null = null;
let snapshotCache: CacheEntry<string | null> | null = null;
const placeCache = new Map<string, CacheEntry<ResolvedPlace | null>>();

/** Test seam: inject an in-memory repository; null restores env config. */
export function setRepositoryForTests(
  repository: CuldeiRepository | null,
): void {
  repositoryOverride = repository;
  snapshotCache = null;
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

async function currentSnapshotId(
  repo: CuldeiRepository,
  now: Date,
): Promise<string | null> {
  if (snapshotCache && snapshotCache.expiresAt > now.getTime()) {
    return snapshotCache.value;
  }
  const current = await repo.resolveCurrentSnapshot(now);
  const value =
    current && !current.stale && !current.missing
      ? current.state.currentSnapshotId
      : null;
  snapshotCache = { value, expiresAt: now.getTime() + CACHE_TTL_MS };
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
    modeledPriceCents: stored.modeledPriceCents,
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
    qualityLabel: stored.qualityLabel,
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
    qualityLabel:
      row.relativeMoeBps > 750
        ? "Wider range than other places."
        : "Modeled estimate.",
  }));
}

/**
 * Resolve a place for calculation. Real snapshot first; sample seed
 * fallback for the six sample places; null when neither covers it.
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
      const snapshotId = await currentSnapshotId(repo, now);
      if (snapshotId) {
        liveSnapshot = true;
        const stored = await repo.getPlace(snapshotId, placeId);
        if (stored) {
          const nearby = await repo.getNearby(snapshotId, placeId);
          // A place without its nearby item is a partial snapshot,
          // not a real result with a made-up radius.
          if (nearby) {
            resolved = {
              place: storedToRecord(stored),
              nearbyPool: nearbyPoolFrom(stored, nearby),
              nearbyRadiusMiles: nearby.radiusMiles,
            };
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
    placeCache.set(placeId, {
      value: null,
      expiresAt: now.getTime() + CACHE_TTL_MS,
    });
    return null;
  }
  if (!resolved) {
    const sample = PLACES.find((place) => place.id === placeId);
    if (sample) {
      resolved = {
        place: sample,
        nearbyPool: PLACES.filter((place) => place.id !== placeId),
      };
    }
  }
  placeCache.set(placeId, {
    value: resolved,
    expiresAt: now.getTime() + CACHE_TTL_MS,
  });
  return resolved;
}

/**
 * Search covered places. ZIP queries use the ZIP index, state
 * queries the state index, and name queries read the 45 evidence
 * places under the snapshot partition key. Sample search is the
 * fallback when real data is unavailable.
 */
export async function searchRuntimePlaces(
  query: string,
  limit = 10,
  now = new Date(),
): Promise<PlaceSummary[]> {
  const repo = repository();
  if (repo) {
    try {
      const snapshotId = await currentSnapshotId(repo, now);
      if (snapshotId) {
        const trimmed = query.trim();
        if (!trimmed) return [];
        let stored: StoredPlace[] = [];
        if (/^\d{5}$/.test(trimmed)) {
          stored = await repo.searchPlacesByZip(snapshotId, trimmed);
        } else {
          const stateMatch = trimmed.match(/,\s*([A-Za-z]{2})$/);
          const state = stateMatch?.[1]?.toUpperCase();
          if (stateMatch && state) {
            const namePart = normalizePlaceName(
              trimmed.slice(0, stateMatch.index),
            );
            stored = (await repo.searchPlacesByState(snapshotId, state))
              .filter(
                (place) =>
                  !namePart ||
                  normalizePlaceName(place.name).includes(namePart),
              )
              .sort((a, b) => a.name.localeCompare(b.name));
          } else if (!/^[A-Za-z]{2}$/.test(trimmed)) {
            // The evidence set is 45 places under one partition key;
            // one Query serves name search without a Scan.
            const items = await repo.queryByPartition(
              `SNAPSHOT#${snapshotId}`,
              "PLACE#",
            );
            const needle = normalizePlaceName(trimmed);
            stored = items
              .map(itemToPlace)
              .filter((place) =>
                normalizePlaceName(`${place.name} ${place.state}`).includes(
                  needle,
                ),
              )
              .sort((a, b) => a.name.localeCompare(b.name));
          } else if (/^[A-Za-z]{2}$/.test(trimmed)) {
            stored = (
              await repo.searchPlacesByState(snapshotId, trimmed.toUpperCase())
            ).sort((a, b) => a.name.localeCompare(b.name));
          }
        }
        // Real data is available: no match means not covered,
        // never a silent sample-seed answer.
        {
          return stored.slice(0, Math.max(0, limit)).map((place) => {
            const record = storedToRecord(place);
            const {
              annualTaxCents: _tax,
              annualInsuranceCents: _insurance,
              closingBps: _closing,
              distanceMiles: _distance,
              monthlyUtilitiesCents: _utilities,
              relativeMoeBps: _moe,
              ...summary
            } = record;
            return summary;
          });
        }
      }
    } catch {
      // fall through to sample search
    }
  }
  return searchPlaces(query, limit);
}

export interface CoveredPlaces {
  dataMode: "real" | "sample";
  places: PlaceSummary[];
  /** Proposed launch-page place ids, alphabetical by place name. */
  featuredIds: string[];
}

/**
 * Full covered-place list for the Places index (#135). Browse,
 * counts, and search must agree, so this reads the same published
 * snapshot as search; sample fallback lists only the sample seeds
 * and no featured pages. Scales with #123 coverage: the snapshot
 * partition query is the architecture, pagination is a later
 * browse-view decision past about 150 places.
 */
export async function listCoveredPlaces(
  now = new Date(),
): Promise<CoveredPlaces> {
  const repo = repository();
  if (repo) {
    try {
      const snapshotId = await currentSnapshotId(repo, now);
      if (snapshotId) {
        const items = await repo.queryByPartition(
          `SNAPSHOT#${snapshotId}`,
          "PLACE#",
        );
        const places = items
          .map(itemToPlace)
          .map((place) => toSummary(storedToRecord(place)))
          .sort(
            (a, b) =>
              a.state.localeCompare(b.state) || a.name.localeCompare(b.name),
          );
        const launch = await repo.listLaunchSet(snapshotId);
        const byId = new Map(places.map((place) => [place.id, place]));
        const featuredIds = launch
          .map((entry) => entry.placeId)
          .filter((id) => byId.has(id))
          .sort((a, b) =>
            (byId.get(a)?.name ?? a).localeCompare(byId.get(b)?.name ?? b),
          );
        return { dataMode: "real", places, featuredIds };
      }
    } catch {
      // fall through to labeled sample seeds
    }
  }
  return {
    dataMode: "sample",
    places: PLACES.map(toSummary).sort(
      (a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name),
    ),
    featuredIds: [],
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
 * Nearest covered place to rounded coordinates (#133). Real snapshot
 * centers when live, sample centers otherwise. Coordinates are used
 * for this comparison only: never stored, logged, or cached.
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
        const items = await repo.queryByPartition(
          `SNAPSHOT#${snapshotId}`,
          "PLACE#",
        );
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
        // Real data is available: no nearby center means not
        // covered, never a silent sample-seed answer.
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
