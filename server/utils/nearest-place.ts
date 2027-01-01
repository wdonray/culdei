import { haversineMiles } from "./nearby-evidence";

/**
 * Nearest covered place for the location button (#133). Pure math
 * over place centers; the caller's coordinates are used for this
 * one comparison and never stored or logged. Beyond the radius the
 * honest answer is no covered place, not a faraway guess.
 */

export interface PlaceCenter {
  id: string;
  name: string;
  state: string;
  zip: string;
  lat: number;
  lon: number;
}

export interface NearestPlace {
  id: string;
  name: string;
  state: string;
  zip: string;
  distanceMiles: number;
}

/** Farthest a location may be from a covered place and still match. */
export const NEAREST_MAX_MILES = 75;

export function isValidCoordinates(value: unknown): value is {
  lat: number;
  lng: number;
} {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    Object.keys(record).every((key) => key === "lat" || key === "lng") &&
    typeof record.lat === "number" &&
    Number.isFinite(record.lat) &&
    record.lat >= -90 &&
    record.lat <= 90 &&
    typeof record.lng === "number" &&
    Number.isFinite(record.lng) &&
    record.lng >= -180 &&
    record.lng <= 180
  );
}

export function nearestPlace(
  lat: number,
  lng: number,
  centers: readonly PlaceCenter[],
  maxMiles = NEAREST_MAX_MILES,
): NearestPlace | null {
  let best: NearestPlace | null = null;
  for (const center of centers) {
    if (!Number.isFinite(center.lat) || !Number.isFinite(center.lon)) {
      continue;
    }
    const distance = haversineMiles(lat, lng, center.lat, center.lon);
    if (distance <= maxMiles && (!best || distance < best.distanceMiles)) {
      best = {
        id: center.id,
        name: center.name,
        state: center.state,
        zip: center.zip,
        distanceMiles: Math.round(distance * 10) / 10,
      };
    }
  }
  return best;
}
