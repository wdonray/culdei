import {
  apiError,
  CALCULATE_CACHE_CONTROL,
  etagFor,
  ifNoneMatchMatches,
  MAX_SEARCH_RESULTS,
  parseSearchQuery,
  PLACES_CACHE_CONTROL,
} from "../utils/api-contract";
import { applyApiHeaders, consumeRateLimit } from "../utils/api-guard";
import { searchRuntimePlaces } from "../utils/runtime-data";

/**
 * Public place search (#127). Results carry no private numbers, so
 * a successful response is shared-cacheable for an hour and may be
 * served stale for a day while the cache revalidates; the ETag is
 * over the exact body, so any data change revalidates to a fresh
 * 200 instead of a stale 304. Errors are never public-cached.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);

  const method = getMethod(event);
  if (method !== "GET" && method !== "HEAD") {
    setResponseHeader(event, "allow", "GET, HEAD");
    setResponseStatus(event, 405, "Use GET to search places.");
    return apiError(405, "method-not-allowed", "Use GET to search places.");
  }

  if (!consumeRateLimit(event, "places").allowed) {
    setResponseStatus(event, 429, "Too many searches. Wait and retry.");
    return apiError(429, "rate-limited", "Too many searches. Wait and retry.");
  }

  const parsed = parseSearchQuery(getQuery(event).q);
  if (!parsed.ok) {
    setResponseStatus(event, parsed.statusCode, parsed.statusMessage);
    return apiError(parsed.statusCode, parsed.code, parsed.statusMessage);
  }

  // Exact ZIP returns every candidate plus the total and the
  // shared resolution state (#123); typing prefixes cap at
  // MAX_SEARCH_RESULTS inside searchRuntimePlaces.
  const body = await searchRuntimePlaces(parsed.query, MAX_SEARCH_RESULTS);
  const etag = etagFor(JSON.stringify(body));
  // Sample-fallback and empty results are never public-cached: an
  // outage must not pin sample coverage in shared caches.
  const allReal =
    body.places.length > 0 &&
    body.places.every((place) => place.dataMode === "real");
  applyApiHeaders(
    event,
    allReal ? PLACES_CACHE_CONTROL : CALCULATE_CACHE_CONTROL,
  );
  setResponseHeader(event, "etag", etag);

  if (ifNoneMatchMatches(getRequestHeader(event, "if-none-match"), etag)) {
    setResponseStatus(event, 304);
    return "";
  }
  return body;
});
