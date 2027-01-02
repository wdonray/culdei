import {
  BUDGET_MAX_CENTS,
  BUDGET_MIN_CENTS,
  CASH_MAX_CENTS,
  type PlaceGeography,
  type PlaceSearchResponse,
} from "#shared/contracts";
import { parseMoneyInput } from "~/composables/format";

/**
 * Homepage tool pure logic (#133): validation wording, saved-input
 * parsing, place matching and disambiguation, and location error
 * mapping. Kept out of the page so unhappy paths are unit tested
 * without a browser. Bounds come from the shared API contract so
 * the field and the server can never disagree.
 */

export interface PlaceOption {
  id: string;
  name: string;
  state: string;
  zip: string;
  geography?: PlaceGeography;
}

export interface SavedInputs {
  place: string;
  budget: string;
  cash: string;
}

/** One-line field message for the budget, or "" when valid. */
export function budgetError(value: string): string {
  if (!value.trim()) return "Enter a monthly budget.";
  const cents = parseMoneyInput(value);
  if (cents === null) return "Use numbers only, like 3,500.";
  if (cents < BUDGET_MIN_CENTS) return "Enter at least $100 per month.";
  if (cents > BUDGET_MAX_CENTS) return "At most $50,000 a month.";
  return "";
}

/** One-line field message for cash, or "" when valid. Zero is valid. */
export function cashError(value: string): string {
  if (!value.trim()) return "Enter cash available.";
  const cents = parseMoneyInput(value);
  if (cents === null) return "Use numbers only, like 50,000.";
  if (cents > CASH_MAX_CENTS) return "At most $1,000,000.";
  return "";
}

/**
 * Format a parseable money entry for display on blur: pasted
 * "$3,500.00" becomes "3,500". Unparseable text is left untouched
 * so the user can see and fix what they typed.
 */
export function formatMoneyEntry(value: string): string {
  const cents = parseMoneyInput(value);
  if (cents === null) return value;
  const dollars = cents / 100;
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: Number.isInteger(dollars) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(dollars);
}

/** ZIP+4 and stray spacing normalize to the covered 5-digit ZIP. */
export function normalizePlaceInput(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  const zipPlus4 = trimmed.match(/^(\d{5})-\d{4}$/);
  return zipPlus4 ? zipPlus4[1]! : trimmed;
}

export function placeLabel(place: PlaceOption): string {
  if (!place.state) return place.name;
  if (place.geography === "county") {
    return `${place.name}, ${place.state} (county estimate)`;
  }
  if (place.geography === "state") {
    return `${place.name} (state estimate)`;
  }
  return `${place.name}, ${place.state}`;
}

/** Exact matches for typed text: "City, ST", bare name, or ZIP. */
export function exactPlaceMatches(
  input: string,
  places: readonly PlaceOption[],
): PlaceOption[] {
  const normalized = normalizePlaceInput(input).toLowerCase();
  if (!normalized) return [];
  return places.filter(
    (place) =>
      normalized === placeLabel(place).toLowerCase() ||
      normalized === place.name.toLowerCase() ||
      (place.zip !== "" && normalized === place.zip),
  );
}

export type PlaceResolution =
  | { kind: "resolved"; place: PlaceOption }
  | { kind: "ambiguous"; matches: PlaceOption[] }
  | { kind: "uncovered" }
  | { kind: "failed" };

/**
 * Decide what a search response means for typed text (#123), one
 * shared vocabulary on homepage and Places. A ZIP uses the server
 * resolution: single and partial resolve the one named candidate,
 * ambiguous offers every match with no preselect, uncovered is
 * honest, failed means retry. City text keeps exact-match logic:
 * a single partial suggestion never silently resolves typed text.
 */
export function resolutionFromSearch(
  input: string,
  response: PlaceSearchResponse,
): PlaceResolution {
  const normalized = normalizePlaceInput(input);
  if (/^\d{5}$/.test(normalized)) {
    if (
      (response.resolution === "single" || response.resolution === "partial") &&
      response.places.length === 1
    ) {
      return { kind: "resolved", place: response.places[0]! };
    }
    if (response.resolution === "ambiguous" && response.places.length > 1) {
      return { kind: "ambiguous", matches: response.places };
    }
    if (response.resolution === "failed") return { kind: "failed" };
    return { kind: "uncovered" };
  }
  return resolvePlaceMatches(input, response.places);
}

/**
 * Decide what a place search result means for typed text. One exact
 * match resolves; several exact matches (same name, different
 * states) need the user to choose; anything else is not covered.
 * A single partial suggestion never silently resolves typed text.
 */
export function resolvePlaceMatches(
  input: string,
  places: readonly PlaceOption[],
): PlaceResolution {
  const exact = exactPlaceMatches(input, places);
  if (exact.length === 1) return { kind: "resolved", place: exact[0]! };
  if (exact.length > 1) return { kind: "ambiguous", matches: exact };
  return { kind: "uncovered" };
}

/**
 * Parse saved inputs from storage. Anything corrupt, mistyped,
 * oversized, or out of contract bounds is discarded whole: the
 * empty start stands rather than restoring half a form.
 */
export function parseSavedInputs(raw: string | null): SavedInputs | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  if (
    typeof record.place !== "string" ||
    typeof record.budget !== "string" ||
    typeof record.cash !== "string" ||
    record.place.length > 80 ||
    !record.place.trim() ||
    budgetError(record.budget) !== "" ||
    cashError(record.cash) !== ""
  ) {
    return null;
  }
  // Only the three known fields restore; anything else stored under
  // this key (coordinates included) is ignored, never surfaced.
  return { place: record.place, budget: record.budget, cash: record.cash };
}

/** Round coordinates to about 1 km before they leave the browser. */
export function roundCoordinate(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Plain status sentence for a geolocation failure code. */
export function locationErrorMessage(code: number): string {
  if (code === 1) return "Location is off. Type your place instead.";
  if (code === 3) return "Location timed out. Type your place instead.";
  return "Location unavailable. Type a place instead.";
}
