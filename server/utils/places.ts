import type { PlaceSummary } from "#shared/contracts";

export interface PlaceRecord extends PlaceSummary {
  annualTaxCents: number;
  annualInsuranceCents: number;
  closingBps: number;
  distanceMiles: number;
}

const sourceLabel = "ACS 2020-2024 plus FHFA modelled estimate";
const sourceDate = "December 2026";

export const PLACES: readonly PlaceRecord[] = [
  {
    id: "hamburg-nj",
    name: "Hamburg",
    state: "NJ",
    zip: "07419",
    modelledPriceCents: 36_300_000,
    annualTaxCents: 855_300,
    annualInsuranceCents: 155_000,
    closingBps: 250,
    distanceMiles: 0,
    sourceLabel,
    sourceDate,
    qualityLabel: "Tool estimate. Wider range than launch places.",
  },
  {
    id: "allentown-pa",
    name: "Allentown",
    state: "PA",
    zip: "18101",
    modelledPriceCents: 25_000_000,
    annualTaxCents: 360_000,
    annualInsuranceCents: 140_000,
    closingBps: 250,
    distanceMiles: 48,
    sourceLabel,
    sourceDate,
    qualityLabel: "Modelled estimate.",
  },
  {
    id: "matamoras-pa",
    name: "Matamoras",
    state: "PA",
    zip: "18336",
    modelledPriceCents: 28_500_000,
    annualTaxCents: 420_000,
    annualInsuranceCents: 145_000,
    closingBps: 250,
    distanceMiles: 24,
    sourceLabel,
    sourceDate,
    qualityLabel: "Modelled estimate.",
  },
  {
    id: "port-jervis-ny",
    name: "Port Jervis",
    state: "NY",
    zip: "12771",
    modelledPriceCents: 29_000_000,
    annualTaxCents: 620_000,
    annualInsuranceCents: 150_000,
    closingBps: 250,
    distanceMiles: 27,
    sourceLabel,
    sourceDate,
    qualityLabel: "Modelled estimate.",
  },
  {
    id: "bethlehem-pa",
    name: "Bethlehem",
    state: "PA",
    zip: "18015",
    modelledPriceCents: 32_000_000,
    annualTaxCents: 430_000,
    annualInsuranceCents: 145_000,
    closingBps: 250,
    distanceMiles: 42,
    sourceLabel,
    sourceDate,
    qualityLabel: "Modelled estimate.",
  },
  {
    id: "sussex-nj",
    name: "Sussex",
    state: "NJ",
    zip: "07461",
    modelledPriceCents: 34_500_000,
    annualTaxCents: 790_000,
    annualInsuranceCents: 155_000,
    closingBps: 250,
    distanceMiles: 8,
    sourceLabel,
    sourceDate,
    qualityLabel: "Modelled estimate.",
  },
];

export function findPlace(placeId: string): PlaceRecord | undefined {
  return PLACES.find((place) => place.id === placeId);
}

export function searchPlaces(query: string): PlaceSummary[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  return PLACES.filter((place) =>
    `${place.name} ${place.state} ${place.zip}`
      .toLowerCase()
      .includes(normalized),
  ).map(toSummary);
}

export function toSummary(place: PlaceRecord): PlaceSummary {
  const {
    annualTaxCents: _tax,
    annualInsuranceCents: _insurance,
    closingBps: _closing,
    distanceMiles: _distance,
    ...summary
  } = place;
  return summary;
}
