/**
 * Builds DynamoDB seed items from the committed evidence snapshots
 * (tickets #125, #140/#141). The same builder seeds dynalite locally
 * and produces the batch-write export loaded into the provisioned
 * table; runtime displays these values only when Dynamo is
 * configured, seeded, published, and fresh.
 */
import {
  assertItemSize,
  assertNoPersonalFinanceFields,
  keys,
  launchMembershipToItem,
  nearbyToItem,
  placeToItem,
  type DynamoItem,
  type NearbyRow,
} from "./dynamo";

/**
 * v2 adds the nearby candidate pool (same-radius reserves plus the
 * farther annulus) to every NEARBY item. Snapshots are immutable,
 * so the pool ships as a new snapshot and the publish pointer moves
 * to it only after every batch loads; v1 stays as the rollback.
 */
export const EVIDENCE_SNAPSHOT_ID = "evidence-2027-01-01-v2";
export const PREVIOUS_EVIDENCE_SNAPSHOT_ID = "evidence-2027-01-01";

interface NearbySnapshotRow {
  geoid: string;
  name: string;
  state: string;
  distanceTenthsMile: number;
  monthlyOwningCents: number;
  monthlyDeltaCents: number;
  drivers: {
    priceCents: number;
    taxCents: number;
    insuranceCents: number;
    maintenanceCents: number;
  };
  modelledPriceCents: number;
  relativeMoeBps: number;
}

interface NearbyOrigin {
  placeId: string;
  name: string;
  state: string;
  geoid: string;
  lat: number;
  lon: number;
  relativeMoeBps: number;
  ownerOccupiedUnits: number;
  acsMedianCents: number;
  trendFactorBps: number;
  modelledPriceCents: number;
  annualTaxCents: number;
  annualInsuranceCents: number;
  nearbyRadiusMiles: number;
  fartherRadiusMiles?: number | null;
  nearby: NearbySnapshotRow[];
  /** Stratified candidate pool; absent in pre-v2 snapshots. */
  candidatePool?: NearbySnapshotRow[];
}

export interface EvidenceSnapshots {
  nearby: { origins: NearbyOrigin[]; retrievedAt: string };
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
    candidates?: {
      places: {
        placeId: string;
        utilitiesMonthlyCents: number;
      }[];
    };
    hamburg?: { resolved: { utilitiesBasketMonthlyCents: number } };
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

export function buildSeedItems(
  snapshots: EvidenceSnapshots,
  snapshotId = EVIDENCE_SNAPSHOT_ID,
): DynamoItem[] {
  const items: DynamoItem[] = [];

  snapshots.launchEvidence.sources.forEach((source, index) => {
    const item: DynamoItem = {
      ...keys.manifest(snapshotId, `${source.sourceId}-${index}`),
      itemType: "snapshot-manifest",
      snapshotId,
      sourceId: source.sourceId,
      vintage: source.vintage ?? "see snapshot",
      retrievedAt: source.retrievedAt ?? snapshots.nearby.retrievedAt,
      originUrl: source.originUrl ?? "",
      contentHash: source.contentHash ?? "",
      rowCount: source.rowCount ?? 0,
      schemaVersion: 1,
      license: source.license ?? null,
    };
    assertNoPersonalFinanceFields(item);
    assertItemSize(item);
    items.push(item);
  });

  const utilitiesByPlace = new Map(
    (snapshots.assumptions.candidates?.places ?? []).map((place) => [
      place.placeId,
      place.utilitiesMonthlyCents,
    ]),
  );
  if (snapshots.assumptions.hamburg) {
    // Hamburg resolved basket is county-level; the candidate row is
    // the place-raw basket below the occupied-units floor.
    utilitiesByPlace.set(
      "hamburg-nj",
      snapshots.assumptions.hamburg.resolved.utilitiesBasketMonthlyCents,
    );
  }
  const originIdByGeoid = new Map(
    snapshots.nearby.origins.map((origin) => [origin.geoid, origin.placeId]),
  );

  const proposedIds = new Set(
    snapshots.launchSet.ranking
      .filter((entry) => entry.disposition === "proposed")
      .map((entry) => entry.placeId),
  );
  for (const origin of snapshots.nearby.origins) {
    const range = priceRange(
      origin.acsMedianCents,
      origin.relativeMoeBps,
      origin.trendFactorBps,
    );
    items.push(
      placeToItem({
        id: origin.placeId,
        name: origin.name,
        state: origin.state,
        ...(origin.placeId === "hamburg-nj" ? { zip: "07419" } : {}),
        modeledPriceCents: origin.modelledPriceCents,
        annualTaxCents: origin.annualTaxCents,
        annualInsuranceCents: origin.annualInsuranceCents,
        closingBps: 250,
        distanceMiles: 0,
        sourceLabel:
          "ACS 2020-2024 5-year estimates and FHFA county HPI through 2025",
        sourceDate: "2027-01-01",
        qualityLabel:
          origin.relativeMoeBps > 750
            ? "Wider range than other places."
            : "Modeled estimate.",
        monthlyUtilitiesCents: utilitiesByPlace.get(origin.placeId) ?? null,
        priceRangeLowCents: range.lowCents,
        priceRangeHighCents: range.highCents,
        dataMode: "real",
        snapshotId,
        // MOE band alone is not launch indexation: Hamburg and
        // reserves stay tool-only until every launch gate passes.
        eligibilityStatus:
          proposedIds.has(origin.placeId) && origin.relativeMoeBps <= 1500
            ? "indexable"
            : "tool-only",
        geography: "place",
        relativeMoeBps: origin.relativeMoeBps,
        geoid: origin.geoid,
        latMicrodegrees: Math.round(origin.lat * 1e6),
        lonMicrodegrees: Math.round(origin.lon * 1e6),
        ownerOccupiedUnits: origin.ownerOccupiedUnits,
      }),
    );
    const rows: NearbyRow[] = (origin.candidatePool ?? origin.nearby).map(
      (row) => ({
        placeId: originIdByGeoid.get(row.geoid) ?? `place-${row.geoid}`,
        // Absolute anchors derived from the exact monthly drivers plus
        // the origin anchors, so runtime can recompute each row with
        // the user's rate and cash instead of serving scenario totals.
        annualTaxCents: origin.annualTaxCents + row.drivers.taxCents * 12,
        annualInsuranceCents:
          origin.annualInsuranceCents + row.drivers.insuranceCents * 12,
        monthlyUtilitiesCents: null,
        priceRangeLowCents: Math.round(
          (row.modelledPriceCents * (10_000 - row.relativeMoeBps)) / 10_000,
        ),
        priceRangeHighCents: Math.round(
          (row.modelledPriceCents * (10_000 + row.relativeMoeBps)) / 10_000,
        ),
        geoid: row.geoid,
        name: row.name,
        state: row.state,
        distanceTenthsMile: row.distanceTenthsMile,
        monthlyOwningCents: row.monthlyOwningCents,
        monthlyDeltaCents: row.monthlyDeltaCents,
        priceDriverCents: row.drivers.priceCents,
        taxDriverCents: row.drivers.taxCents,
        insuranceDriverCents: row.drivers.insuranceCents,
        maintenanceDriverCents: row.drivers.maintenanceCents,
        modeledPriceCents: row.modelledPriceCents,
        relativeMoeBps: row.relativeMoeBps,
      }),
    );
    items.push(
      nearbyToItem({
        snapshotId,
        originPlaceId: origin.placeId,
        radiusMiles: origin.nearbyRadiusMiles,
        fartherRadiusMiles: origin.fartherRadiusMiles ?? null,
        rows,
      }),
    );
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
