import {
  apiError,
  CALCULATE_CACHE_CONTROL,
  etagFor,
  ifNoneMatchMatches,
  PLACES_CACHE_CONTROL,
} from "../utils/api-contract";
import { applyApiHeaders, consumeRateLimit } from "../utils/api-guard";
import { listCoveredPlaces } from "../utils/runtime-data";

/**
 * Covered-place directory (#135). Public data only, shared-cacheable
 * like place search; errors are never public-cached.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);
  const method = getMethod(event);
  if (method !== "GET" && method !== "HEAD") {
    setResponseHeader(event, "allow", "GET, HEAD");
    setResponseStatus(event, 405, "Use GET to list covered places.");
    return apiError(
      405,
      "method-not-allowed",
      "Use GET to list covered places.",
    );
  }
  if (!consumeRateLimit(event, "places").allowed) {
    setResponseStatus(event, 429, "Too many searches. Wait and retry.");
    return apiError(429, "rate-limited", "Too many searches. Wait and retry.");
  }
  const body = await listCoveredPlaces();
  const etag = etagFor(JSON.stringify(body));
  applyApiHeaders(event, PLACES_CACHE_CONTROL);
  setResponseHeader(event, "etag", etag);
  if (ifNoneMatchMatches(getRequestHeader(event, "if-none-match"), etag)) {
    setResponseStatus(event, 304);
    return "";
  }
  return body;
});
