import type { CalculateRequest, CalculateResponse } from "#shared/contracts";
import { formatMoney } from "~/composables/format";
import { placeLabel, type PlaceOption } from "~/composables/homepageTool";
import {
  CASH_LABELS,
  MONTHLY_LABELS,
  cashBand,
  monthlyBand,
} from "~/composables/verdict";

/**
 * Compare places pure logic (#143): user-chosen 2-3 places in the
 * user's own order, never sorted, no winner. Budget and cash are
 * inputs to the existing calculate API only; they are never stored
 * with the compare list, put in a URL, or written into share text.
 */

export const COMPARE_MAX_PLACES = 3;
export const COMPARE_STORAGE_KEY = "culdei-compare-places";

export interface CompareSlot {
  place: PlaceOption;
}

/** Append a place, preserving order. Returns null when full/duplicate. */
export function addComparePlace(
  slots: readonly CompareSlot[],
  place: PlaceOption,
): CompareSlot[] | null {
  if (slots.length >= COMPARE_MAX_PLACES) return null;
  if (slots.some((slot) => slot.place.id === place.id)) return null;
  return [...slots, { place }];
}

/** Swap the place in one slot; every other slot keeps its position. */
export function replaceComparePlace(
  slots: readonly CompareSlot[],
  index: number,
  place: PlaceOption,
): CompareSlot[] | null {
  if (index < 0 || index >= slots.length) return null;
  if (slots.some((slot, i) => i !== index && slot.place.id === place.id)) {
    return null;
  }
  return slots.map((slot, i) => (i === index ? { place } : slot));
}

export function removeComparePlace(
  slots: readonly CompareSlot[],
  index: number,
): CompareSlot[] {
  return slots.filter((_, i) => i !== index);
}

/**
 * The request for an added place: identical submitted inputs, except
 * your-price, which is settled as origin-only. The price tier rides
 * along; the server falls back to typical where a tier is
 * unavailable and reports the effective tier for labeling.
 */
export function compareRequest(
  submitted: CalculateRequest,
  placeId: string,
): CalculateRequest {
  return { ...submitted, placeId, priceCents: null };
}

/** Price basis named per column; never blended across places. */
export function comparePriceBasis(result: CalculateResponse): string {
  if (result.priceSource === "yours") {
    return `Your price ${formatMoney(result.priceCents)}`;
  }
  const tier = result.priceTier ?? "typical";
  if (tier === "lower") {
    return `Lower-priced homes, modeled ${formatMoney(result.priceCents)}`;
  }
  if (tier === "higher") {
    return `Higher-priced homes, modeled ${formatMoney(result.priceCents)}`;
  }
  return `Typical modeled price ${formatMoney(result.priceCents)}`;
}

/** Geography and data-mode label per column. */
export function comparePlaceMeta(result: CalculateResponse): string {
  const parts: string[] = [];
  if (result.place.geography === "county") parts.push("County estimate");
  if (result.place.geography === "state") parts.push("State estimate");
  parts.push(result.dataMode === "sample" ? "Sample data" : "Modeled estimate");
  return parts.join(" · ");
}

/**
 * Share text: places, computed costs, verdict words, and price
 * basis only. Entered budget, cash, and your-price never appear;
 * a your-price column is named without its amount.
 */
export function compareShareText(
  results: readonly CalculateResponse[],
): string {
  const lines = results.map((result) => {
    const monthly =
      MONTHLY_LABELS[
        monthlyBand(result.owningMonthlyCents, result.monthlyBudgetCents)
      ];
    const cash =
      CASH_LABELS[cashBand(result.cashCents, result.minimumCashCents)];
    const basis =
      result.priceSource === "yours"
        ? "your price"
        : comparePriceBasis(result).toLowerCase();
    return `${placeLabel(result.place)}: ${formatMoney(result.owningMonthlyCents)} a month before utilities (${monthly.toLowerCase()}), ${formatMoney(result.minimumCashCents)} cash needed (${cash.toLowerCase()}). Price basis: ${basis}.`;
  });
  return [
    "Comparing places on Culdei, in my order. Costs only, no ranking.",
    ...lines,
    "Estimates, not listings. Check current prices before you tour.",
  ].join("\n");
}

/**
 * Parse the stored compare list. Only place ids and labels are
 * stored; anything else (amounts included) is discarded whole.
 */
export function parseStoredComparePlaces(raw: string | null): PlaceOption[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const places: PlaceOption[] = [];
  for (const entry of parsed) {
    if (typeof entry !== "object" || entry === null) return [];
    const record = entry as Record<string, unknown>;
    if (
      Object.keys(record).some(
        (key) => !["id", "name", "state", "zip", "geography"].includes(key),
      ) ||
      typeof record.id !== "string" ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(record.id) ||
      typeof record.name !== "string" ||
      !record.name.trim() ||
      record.name.length > 80 ||
      typeof record.state !== "string" ||
      record.state.length > 40 ||
      typeof record.zip !== "string" ||
      record.zip.length > 10 ||
      (record.geography !== undefined &&
        record.geography !== "place" &&
        record.geography !== "county" &&
        record.geography !== "state")
    ) {
      return [];
    }
    if (places.some((place) => place.id === record.id)) return [];
    places.push({
      id: record.id,
      name: record.name,
      state: record.state,
      zip: record.zip,
      ...(record.geography ? { geography: record.geography } : {}),
    });
  }
  return places.slice(0, COMPARE_MAX_PLACES - 1);
}

export function serializeComparePlaces(places: readonly PlaceOption[]): string {
  return JSON.stringify(
    places.slice(0, COMPARE_MAX_PLACES - 1).map((place) => ({
      id: place.id,
      name: place.name,
      state: place.state,
      zip: place.zip,
      ...(place.geography ? { geography: place.geography } : {}),
    })),
  );
}
