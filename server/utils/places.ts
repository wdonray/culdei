import type { PlaceSummary } from "#shared/contracts";

export interface PlaceRecord extends PlaceSummary {
  annualTaxCents: number;
  annualInsuranceCents: number;
  closingBps: number;
  distanceMiles: number;
  /** Monthly utilities basket estimate; null uses the sample seed chain. */
  monthlyUtilitiesCents?: number | null;
  /**
   * Relative margin of error in basis points from ingestion, when
   * known. Sample seed places leave this unset: unknown uncertainty
   * must never be presented as a measured range.
   */
  relativeMoeBps?: number | null;
}

// Truthful label (Jan 1, 2027, #124): these are sample seeds. The
// Hamburg tax seed happens to equal the ACS median, but nearby-place
// seeds do not, and no ACS/FHFA value is displayed yet, so the label
// must not claim ACS/FHFA provenance. See docs/evidence/assumptions.md.
const sourceLabel = "Culdei sample seed, shown when real data is unavailable";
const sourceDate = "December 2026";

export const PLACES: readonly PlaceRecord[] = [
  {
    id: "hamburg-nj",
    name: "Hamburg",
    state: "NJ",
    zip: "07419",
    modeledPriceCents: 36_300_000,
    priceRangeLowCents: null,
    priceRangeHighCents: null,
    dataMode: "sample",
    annualTaxCents: 855_300,
    annualInsuranceCents: 155_000,
    closingBps: 250,
    distanceMiles: 0,
    sourceLabel,
    sourceDate,
    qualityLabel: "Wider range than other places.",
  },
  {
    id: "allentown-pa",
    name: "Allentown",
    state: "PA",
    zip: "18101",
    modeledPriceCents: 25_000_000,
    priceRangeLowCents: null,
    priceRangeHighCents: null,
    dataMode: "sample",
    annualTaxCents: 360_000,
    annualInsuranceCents: 140_000,
    closingBps: 250,
    distanceMiles: 48,
    sourceLabel,
    sourceDate,
    qualityLabel: "Modeled estimate.",
  },
  {
    id: "matamoras-pa",
    name: "Matamoras",
    state: "PA",
    zip: "18336",
    modeledPriceCents: 28_500_000,
    priceRangeLowCents: null,
    priceRangeHighCents: null,
    dataMode: "sample",
    annualTaxCents: 420_000,
    annualInsuranceCents: 145_000,
    closingBps: 250,
    distanceMiles: 24,
    sourceLabel,
    sourceDate,
    qualityLabel: "Modeled estimate.",
  },
  {
    id: "port-jervis-ny",
    name: "Port Jervis",
    state: "NY",
    zip: "12771",
    modeledPriceCents: 29_000_000,
    priceRangeLowCents: null,
    priceRangeHighCents: null,
    dataMode: "sample",
    annualTaxCents: 620_000,
    annualInsuranceCents: 150_000,
    closingBps: 250,
    distanceMiles: 27,
    sourceLabel,
    sourceDate,
    qualityLabel: "Modeled estimate.",
  },
  {
    id: "bethlehem-pa",
    name: "Bethlehem",
    state: "PA",
    zip: "18015",
    modeledPriceCents: 32_000_000,
    priceRangeLowCents: null,
    priceRangeHighCents: null,
    dataMode: "sample",
    annualTaxCents: 430_000,
    annualInsuranceCents: 145_000,
    closingBps: 250,
    distanceMiles: 42,
    sourceLabel,
    sourceDate,
    qualityLabel: "Modeled estimate.",
  },
  {
    id: "sussex-nj",
    name: "Sussex",
    state: "NJ",
    zip: "07461",
    modeledPriceCents: 34_500_000,
    priceRangeLowCents: null,
    priceRangeHighCents: null,
    dataMode: "sample",
    annualTaxCents: 790_000,
    annualInsuranceCents: 155_000,
    closingBps: 250,
    distanceMiles: 8,
    sourceLabel,
    sourceDate,
    qualityLabel: "Modeled estimate.",
  },
];

/**
 * Sample town centers for nearest-place lookup (#133), kept off
 * PlaceRecord so stored-place round-trips stay exact. Real mode
 * reads latMicrodegrees from the snapshot instead.
 */
export const SAMPLE_PLACE_CENTERS: Readonly<
  Record<string, { lat: number; lon: number }>
> = {
  "hamburg-nj": { lat: 41.15, lon: -74.58 },
  "allentown-pa": { lat: 40.6, lon: -75.47 },
  "matamoras-pa": { lat: 41.37, lon: -74.7 },
  "port-jervis-ny": { lat: 41.37, lon: -74.69 },
  "bethlehem-pa": { lat: 40.63, lon: -75.37 },
  "sussex-nj": { lat: 41.21, lon: -74.61 },
};

export function findPlace(placeId: string): PlaceRecord | undefined {
  return PLACES.find((place) => place.id === placeId);
}

export function searchPlaces(query: string, limit = 10): PlaceSummary[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  return PLACES.filter((place) =>
    `${place.name} ${place.state} ${place.zip}`
      .toLowerCase()
      .includes(normalized),
  )
    .slice(0, Math.max(0, limit))
    .map(toSummary);
}

export function toSummary(place: PlaceRecord): PlaceSummary {
  const {
    annualTaxCents: _tax,
    annualInsuranceCents: _insurance,
    closingBps: _closing,
    distanceMiles: _distance,
    monthlyUtilitiesCents: _utilities,
    relativeMoeBps: _relativeMoe,
    ...summary
  } = place;
  return summary;
}
