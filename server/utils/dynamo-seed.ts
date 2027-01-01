/**
 * Builds DynamoDB seed items from the committed evidence snapshots
 * (ticket #125). Non-displayed: seeding dynalite locally proves
 * schema, item sizes, and repository parity against real records;
 * it publishes nothing and changes no displayed number. The same
 * builder feeds the gated provisioning load after #141 approval.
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

export const EVIDENCE_SNAPSHOT_ID = "evidence-2027-01-01";

interface NearbyOrigin {
  placeId: string;
  name: string;
  state: string;
  geoid: string;
  lat: number;
  lon: number;
  relativeMoeBps: number;
  ownerOccupiedUnits: number;
  modelledPriceCents: number;
  annualTaxCents: number;
  annualInsuranceCents: number;
  nearbyRadiusMiles: number;
  nearby: {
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
  }[];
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

  for (const origin of snapshots.nearby.origins) {
    items.push(
      placeToItem({
        id: origin.placeId,
        name: origin.name,
        state: origin.state,
        modeledPriceCents: origin.modelledPriceCents,
        annualTaxCents: origin.annualTaxCents,
        annualInsuranceCents: origin.annualInsuranceCents,
        closingBps: 250,
        distanceMiles: 0,
        sourceLabel: "Evidence snapshot, not displayed",
        sourceDate: snapshots.nearby.retrievedAt,
        qualityLabel: "evidence",
        snapshotId,
        eligibilityStatus:
          origin.relativeMoeBps <= 1500 ? "indexable" : "tool-only",
        geography: "place",
        relativeMoeBps: origin.relativeMoeBps,
        geoid: origin.geoid,
        latMicrodegrees: Math.round(origin.lat * 1e6),
        lonMicrodegrees: Math.round(origin.lon * 1e6),
        ownerOccupiedUnits: origin.ownerOccupiedUnits,
      }),
    );
    const rows: NearbyRow[] = origin.nearby.map((row) => ({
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
    }));
    items.push(
      nearbyToItem({
        snapshotId,
        originPlaceId: origin.placeId,
        radiusMiles: origin.nearbyRadiusMiles,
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
