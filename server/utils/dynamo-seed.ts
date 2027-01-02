/**
 * Builds DynamoDB seed items from the committed evidence snapshots
 * (tickets #125, #140/#141, #123). The same builder seeds dynalite
 * locally and produces the export loaded into the provisioned
 * table; runtime displays these values only when Dynamo is
 * configured, seeded, published, and fresh.
 *
 * Snapshot v4 (#187) adds gated modeled quartile tier prices
 * (ACS B25076/B25078, both-or-none MOE gate) to place, county, and
 * state records; v3 is the rollback. Snapshot v3 (#123) adds the any-ZIP pool: 7,579 qualifying places
 * (FUNCSTAT A+B+F; F consolidated-government balances keep featured
 * Indianapolis and Nashville covered), county/state fallback
 * records, one ZIP-resolution
 * item per Census 2020 ZCTA, a coverage summary, name-search
 * shards, geo shards for nearest-place, and a nearby candidate
 * pool for every pool origin. Snapshots are immutable, so v3 loads
 * beside v2 and the publish pointer moves last; v2 is the rollback.
 * Every pool, county, and state record is tool-only except the 31
 * proposed launch places in the indexable data band, which is
 * fenced from page indexability (no new pages, no sitemap entries,
 * noindex unchanged).
 */
import {
  assertItemSize,
  assertNoPersonalFinanceFields,
  keys,
  launchMembershipToItem,
  nearbyToItem,
  placeToItem,
  searchNameKey,
  type DynamoItem,
  type NearbyRow,
} from "./dynamo";
import { qualityLabel } from "#shared/quality-label";
import { freshnessFromManifests } from "#shared/freshness";

export const EVIDENCE_SNAPSHOT_ID = "evidence-2027-01-02-v4";
export const PREVIOUS_EVIDENCE_SNAPSHOT_ID = "evidence-2027-01-01-v3";

type PlaceTuple = [
  geoid: string,
  id: string,
  name: string,
  state: string,
  funcstat: string,
  latMicrodegrees: number,
  lonMicrodegrees: number,
  acsMedianCents: number,
  relativeMoeBps: number,
  ownerOccupiedUnits: number,
  occupiedUnits: number,
  modelledPriceCents: number,
  trendFactorBps: number,
  annualTaxCents: number,
  taxLevel: string,
  annualInsuranceCents: number,
  insuranceLevel: string,
  monthlyUtilitiesCents: number,
  utilitiesLevel: string,
  tierLowerCents?: number | null,
  tierHigherCents?: number | null,
  tierBand?: "indexable" | "tool-only" | null,
];
type FallbackTuple = [
  fips: string,
  id: string,
  name: string,
  state: string,
  acsMedianCents: number,
  relativeMoeBps: number,
  ownerOccupiedUnits: number,
  modelledPriceCents: number,
  trendFactorBps: number,
  annualTaxCents: number,
  taxLevel: string,
  annualInsuranceCents: number,
  insuranceLevel: string,
  monthlyUtilitiesCents: number,
  utilitiesLevel: string,
  tierLowerCents?: number | null,
  tierHigherCents?: number | null,
  tierBand?: "indexable" | "tool-only" | null,
];
type ZipTuple = [
  zip: string,
  kind: "single" | "choice" | "county" | "state" | "uncovered",
  candidates: [geoidOrFips: string, landShareBps: number][],
];
type NearbyTuple = [
  originGeoid: string,
  radiusMiles: number,
  fartherRadiusMiles: number,
  rows: [
    candidateGeoid: string,
    distanceTenthsMile: number,
    monthlyOwningCents: number,
    monthlyDeltaCents: number,
    priceDriverCents: number,
    taxDriverCents: number,
    insuranceDriverCents: number,
    maintenanceDriverCents: number,
  ][],
];

export interface PoolEvidence {
  retrievedAt: string;
  poolSize: number;
  coverage: {
    zctaTotal: number;
    single: number;
    choice: number;
    county: number;
    state: number;
    uncovered: number;
    countyRecords: number;
    stateRecords: number;
  };
  sources: {
    sourceId: string;
    vintage?: string;
    retrievedAt?: string;
    originUrl?: string;
    contentHash?: string;
    rowCount?: number;
    license?: unknown;
  }[];
  places: PlaceTuple[];
  counties: FallbackTuple[];
  states: FallbackTuple[];
  zipIndex: ZipTuple[];
  nearby: NearbyTuple[];
}

export interface EvidenceSnapshots {
  pool: PoolEvidence;
  launchEvidence: {
    sources: {
      sourceId: string;
      vintage?: string;
      retrievedAt?: string;
      originUrl?: string;
      contentHash?: string;
      rowCount?: number;
      license?: unknown;
    }[];
  };
  launchSet: {
    ranking: { placeId: string; rank: number; disposition: string }[];
  };
  assumptions: {
    decisions: {
      input: string;
      verdict: string;
      source: string;
      vintage: string;
      method: string;
      fallback: string;
    }[];
  };
}

/**
 * Source label/date are derived from the pool evidence manifest
 * itself (retrievedAt + ACS/FHFA vintages), so a refreshed pool
 * can never ship with a stale hardcoded freshness claim. The
 * export fails closed when the manifest cannot name both.
 */
export function seedSource(pool: PoolEvidence): {
  sourceLabel: string;
  sourceDate: string;
} {
  const freshness = freshnessFromManifests(pool.sources);
  const acs = freshness.vintages.find((vintage) =>
    vintage.startsWith("Census ACS"),
  );
  const fhfa = freshness.vintages.find((vintage) => vintage.startsWith("FHFA"));
  if (!freshness.updatedAt || !acs || !fhfa) {
    throw new Error(
      "Pool evidence manifest cannot name its ACS/FHFA vintages and " +
        "retrieval date; seed export is blocked until provenance is complete.",
    );
  }
  return {
    sourceLabel: `${acs.replace("Census ", "")} 5-year estimates and FHFA county HPI ${fhfa.replace("FHFA ", "")}`,
    sourceDate: freshness.updatedAt,
  };
}

export function buildSeedItems(
  snapshots: EvidenceSnapshots,
  snapshotId = EVIDENCE_SNAPSHOT_ID,
): DynamoItem[] {
  const items: DynamoItem[] = [];
  const pool = snapshots.pool;
  const { sourceLabel: SOURCE_LABEL, sourceDate: SOURCE_DATE } =
    seedSource(pool);

  const manifestSources = [
    ...snapshots.launchEvidence.sources,
    ...pool.sources,
  ];
  manifestSources.forEach((source, index) => {
    // Fail closed: a manifest with defaulted vintage, hash, or
    // license would publish unlicensed-looking provenance (#122).
    const missing = (
      [
        ["sourceId", source.sourceId],
        ["vintage", source.vintage],
        ["retrievedAt", source.retrievedAt],
        ["originUrl", source.originUrl],
        ["contentHash", source.contentHash],
        ["license", source.license],
      ] as const
    )
      .filter(
        ([, value]) => value === undefined || value === null || value === "",
      )
      .map(([field]) => field);
    if (
      missing.length > 0 ||
      typeof source.rowCount !== "number" ||
      source.rowCount <= 0 ||
      typeof source.license !== "object"
    ) {
      throw new Error(
        `Seed manifest source ${index} (${source.sourceId ?? "?"}) ` +
          `is missing ${missing.join(", ") || "a structured license/rowCount"}; ` +
          "export is blocked until provenance is complete.",
      );
    }
    const item: DynamoItem = {
      ...keys.manifest(snapshotId, `${source.sourceId}-${index}`),
      itemType: "snapshot-manifest",
      snapshotId,
      sourceId: source.sourceId,
      vintage: source.vintage,
      retrievedAt: source.retrievedAt,
      originUrl: source.originUrl,
      contentHash: source.contentHash,
      rowCount: source.rowCount,
      schemaVersion: 1,
      license: source.license,
    };
    assertNoPersonalFinanceFields(item);
    assertItemSize(item);
    items.push(item);
  });

  const proposedIds = new Set(
    snapshots.launchSet.ranking
      .filter((entry) => entry.disposition === "proposed")
      .map((entry) => entry.placeId),
  );
  const placeByGeoid = new Map(pool.places.map((place) => [place[0], place]));
  const countyByFips = new Map(pool.counties.map((row) => [row[0], row]));
  const stateByFips = new Map(pool.states.map((row) => [row[0], row]));

  const summaryForPlace = (place: PlaceTuple, zip: string) => {
    const range = priceRange(place[7], place[8], place[12]);
    return {
      id: place[1],
      name: place[2],
      state: place[3],
      zip,
      geography: "place",
      modeledPriceCents: place[11],
      priceTiers:
        place[19] && place[20] && place[21]
          ? { lowerCents: place[19], higherCents: place[20], band: place[21] }
          : null,
      priceRangeLowCents: range.lowCents,
      priceRangeHighCents: range.highCents,
      dataMode: "real",
      sourceLabel: SOURCE_LABEL,
      sourceDate: SOURCE_DATE,
      qualityLabel: qualityLabel(place[8]),
    };
  };
  const summaryForFallback = (
    row: FallbackTuple,
    geography: "county" | "state",
    zip: string,
  ) => {
    const range = priceRange(row[4], row[5], row[8]);
    return {
      id: row[1],
      name: row[2],
      state: row[3],
      zip,
      geography,
      modeledPriceCents: row[7],
      priceTiers:
        row[15] && row[16] && row[17]
          ? { lowerCents: row[15], higherCents: row[16], band: row[17] }
          : null,
      priceRangeLowCents: range.lowCents,
      priceRangeHighCents: range.highCents,
      dataMode: "real",
      sourceLabel: SOURCE_LABEL,
      sourceDate: SOURCE_DATE,
      qualityLabel:
        geography === "county" ? "County estimate." : "State estimate.",
    };
  };

  for (const place of pool.places) {
    const range = priceRange(place[7], place[8], place[12]);
    items.push(
      placeToItem({
        id: place[1],
        name: place[2],
        state: place[3],
        ...(place[1] === "hamburg-nj" ? { zip: "07419" } : {}),
        modeledPriceCents: place[11],
        annualTaxCents: place[13],
        annualInsuranceCents: place[15],
        closingBps: 250,
        distanceMiles: 0,
        sourceLabel: SOURCE_LABEL,
        sourceDate: SOURCE_DATE,
        qualityLabel: qualityLabel(place[8]),
        monthlyUtilitiesCents: place[17],
        priceRangeLowCents: range.lowCents,
        priceRangeHighCents: range.highCents,
        tierLowerCents: place[19] ?? null,
        tierHigherCents: place[20] ?? null,
        tierBand: place[21] ?? null,
        dataMode: "real",
        snapshotId,
        // MOE band alone is not launch indexation: every pool place
        // stays tool-only as a page until every launch gate passes.
        eligibilityStatus:
          proposedIds.has(place[1]) && place[8] <= 1500
            ? "indexable"
            : "tool-only",
        geography: "place",
        relativeMoeBps: place[8],
        geoid: place[0],
        latMicrodegrees: place[5],
        lonMicrodegrees: place[6],
        ownerOccupiedUnits: place[9],
      }),
    );
  }

  const fallbackItems = (
    rows: FallbackTuple[],
    geography: "county" | "state",
  ) => {
    for (const row of rows) {
      const range = priceRange(row[4], row[5], row[8]);
      items.push(
        placeToItem({
          id: row[1],
          name: row[2],
          state: row[3],
          modeledPriceCents: row[7],
          annualTaxCents: row[9],
          annualInsuranceCents: row[11],
          closingBps: 250,
          distanceMiles: 0,
          sourceLabel: SOURCE_LABEL,
          sourceDate: SOURCE_DATE,
          qualityLabel:
            geography === "county" ? "County estimate." : "State estimate.",
          monthlyUtilitiesCents: row[13],
          priceRangeLowCents: range.lowCents,
          priceRangeHighCents: range.highCents,
          tierLowerCents: row[15] ?? null,
          tierHigherCents: row[16] ?? null,
          tierBand: row[17] ?? null,
          dataMode: "real",
          snapshotId,
          eligibilityStatus: "tool-only",
          geography,
          relativeMoeBps: row[5],
          geoid: row[0],
          ownerOccupiedUnits: row[6],
        }),
      );
    }
  };
  fallbackItems(pool.counties, "county");
  fallbackItems(pool.states, "state");

  for (const [
    originGeoid,
    radiusMiles,
    fartherRadiusMiles,
    rows,
  ] of pool.nearby) {
    const origin = placeByGeoid.get(originGeoid);
    if (!origin) throw new Error(`Nearby origin ${originGeoid} not in pool.`);
    const nearbyRows: NearbyRow[] = rows.map((row) => {
      const candidate = placeByGeoid.get(row[0]);
      if (!candidate) {
        throw new Error(`Nearby candidate ${row[0]} not in pool.`);
      }
      return {
        placeId: candidate[1],
        // Absolute anchors derived from the exact monthly drivers
        // plus the origin anchors, so runtime recomputes each row
        // with the user's rate and cash (unchanged from v2).
        annualTaxCents: origin[13] + row[5] * 12,
        annualInsuranceCents: origin[15] + row[6] * 12,
        monthlyUtilitiesCents: null,
        priceRangeLowCents: Math.round(
          (candidate[11] * (10_000 - candidate[8])) / 10_000,
        ),
        priceRangeHighCents: Math.round(
          (candidate[11] * (10_000 + candidate[8])) / 10_000,
        ),
        geoid: candidate[0],
        name: candidate[2],
        state: candidate[3],
        distanceTenthsMile: row[1],
        monthlyOwningCents: row[2],
        monthlyDeltaCents: row[3],
        priceDriverCents: row[4],
        taxDriverCents: row[5],
        insuranceDriverCents: row[6],
        maintenanceDriverCents: row[7],
        modeledPriceCents: candidate[11],
        relativeMoeBps: candidate[8],
      };
    });
    items.push(
      nearbyToItem({
        snapshotId,
        originPlaceId: origin[1],
        radiusMiles,
        fartherRadiusMiles: fartherRadiusMiles > 0 ? fartherRadiusMiles : null,
        rows: nearbyRows,
      }),
    );
  }

  for (const [zip, kind, candidates] of pool.zipIndex) {
    const resolved = candidates.map(([geoidOrFips, landShareBps]) => {
      if (kind === "county") {
        const row = countyByFips.get(geoidOrFips);
        if (!row) throw new Error(`ZIP ${zip} county ${geoidOrFips} missing.`);
        return { ...summaryForFallback(row, "county", zip), landShareBps };
      }
      if (kind === "state") {
        const row = stateByFips.get(geoidOrFips);
        if (!row) throw new Error(`ZIP ${zip} state ${geoidOrFips} missing.`);
        return { ...summaryForFallback(row, "state", zip), landShareBps };
      }
      const place = placeByGeoid.get(geoidOrFips);
      if (!place) throw new Error(`ZIP ${zip} place ${geoidOrFips} missing.`);
      return { ...summaryForPlace(place, zip), landShareBps };
    });
    const item: DynamoItem = {
      ...keys.zipResolution(snapshotId, zip),
      itemType: "zip-index",
      snapshotId,
      zip,
      kind,
      candidates: resolved,
      attributionSourceId: "census-zcta-relationship",
    };
    assertNoPersonalFinanceFields(item);
    assertItemSize(item);
    items.push(item);
  }

  // Coverage summary: counts and featured summaries in one GetItem,
  // so Places browse never scans the pool (#123 scaling guard).
  const stateCounts = new Map<string, number>();
  for (const place of pool.places) {
    stateCounts.set(place[3], (stateCounts.get(place[3]) ?? 0) + 1);
  }
  const featured = pool.places
    .filter((place) => proposedIds.has(place[1]))
    .sort((a, b) => a[2].localeCompare(b[2]))
    .map((place) => summaryForPlace(place, ""));
  const summaryItem: DynamoItem = {
    ...keys.coverageSummary(snapshotId),
    itemType: "coverage-summary",
    snapshotId,
    totalPlaces: pool.places.length,
    totalStates: stateCounts.size,
    states: [...stateCounts.entries()]
      .map(([state, count]) => ({ state, count }))
      .sort((a, b) => a.state.localeCompare(b.state)),
    featured,
    zipCoverage: pool.coverage,
  };
  assertNoPersonalFinanceFields(summaryItem);
  assertItemSize(summaryItem);
  items.push(summaryItem);

  // Name-search shards by first two normalized letters: bare-name
  // search reads one small shard, never the whole pool.
  const nameShards = new Map<string, unknown[][]>();
  for (const place of pool.places) {
    const letter = searchNameKey(place[2]).slice(0, 2) || "#";
    const rows = nameShards.get(letter) ?? [];
    const range = priceRange(place[7], place[8], place[12]);
    rows.push([
      place[1],
      place[2],
      place[3],
      place[11],
      range.lowCents,
      range.highCents,
      qualityLabel(place[8]),
    ]);
    nameShards.set(letter, rows);
  }
  for (const [letter, rows] of [...nameShards.entries()].sort()) {
    const item: DynamoItem = {
      ...keys.nameShard(snapshotId, letter),
      itemType: "name-index",
      snapshotId,
      letter,
      sourceLabel: SOURCE_LABEL,
      sourceDate: SOURCE_DATE,
      rows,
    };
    assertNoPersonalFinanceFields(item);
    assertItemSize(item);
    items.push(item);
  }

  // Geo shards by whole-degree cell: nearest-place reads only the
  // cells covering its radius, never all pool centers.
  const geoShards = new Map<string, unknown[][]>();
  for (const place of pool.places) {
    const cell = `${Math.floor(place[5] / 1_000_000)}_${Math.floor(place[6] / 1_000_000)}`;
    const rows = geoShards.get(cell) ?? [];
    rows.push([place[1], place[2], place[3], place[5], place[6]]);
    geoShards.set(cell, rows);
  }
  for (const [cell, rows] of [...geoShards.entries()].sort()) {
    const item: DynamoItem = {
      ...keys.geoShard(snapshotId, cell),
      itemType: "geo-index",
      snapshotId,
      cell,
      rows,
    };
    assertNoPersonalFinanceFields(item);
    assertItemSize(item);
    items.push(item);
  }

  for (const entry of snapshots.launchSet.ranking) {
    if (entry.disposition !== "proposed") continue;
    items.push(launchMembershipToItem(snapshotId, entry.placeId, entry.rank));
  }

  for (const decision of snapshots.assumptions.decisions) {
    const item: DynamoItem = {
      ...keys.assumption(snapshotId, decision.input),
      itemType: "assumption",
      snapshotId,
      assumptionKey: decision.input,
      verdict: decision.verdict,
      sourceLabel: decision.source,
      vintage: decision.vintage,
      method: decision.method,
      fallback: decision.fallback,
    };
    assertNoPersonalFinanceFields(item);
    assertItemSize(item);
    items.push(item);
  }

  return items;
}

/**
 * Modelled price range: ACS median plus/minus its margin of error,
 * propagated through the same trend factor as the point estimate.
 * A range around a modeled estimate, never a confidence promise.
 */
export function priceRange(
  acsMedianCents: number,
  relativeMoeBps: number,
  trendFactorBps: number,
): { lowCents: number; highCents: number } {
  const apply = (medianCents: number) =>
    Math.round((medianCents * trendFactorBps) / 10_000);
  return {
    lowCents: apply(
      Math.round((acsMedianCents * (10_000 - relativeMoeBps)) / 10_000),
    ),
    highCents: apply(
      Math.round((acsMedianCents * (10_000 + relativeMoeBps)) / 10_000),
    ),
  };
}
