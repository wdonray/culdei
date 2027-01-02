import {
  apiError,
  CALCULATE_CACHE_CONTROL,
  etagFor,
  ifNoneMatchMatches,
  PLACES_CACHE_CONTROL,
} from "../utils/api-contract";
import { applyApiHeaders, consumeRateLimit } from "../utils/api-guard";
import {
  InvalidCursorError,
  listCoveredPlaces,
  listStatePlaces,
} from "../utils/runtime-data";

/**
 * Covered-place directory (#135, #123). Without parameters: the
 * coverage summary (counts, state index, featured). With
 * ?state=XX: one alphabetical page of 50 places plus an opaque
 * next cursor. Public data only, shared-cacheable like place
 * search; errors are never public-cached.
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
  const query = getQuery(event);
  // Repeated parameters arrive as arrays; reject instead of picking
  // one silently.
  if (Array.isArray(query.state) || Array.isArray(query.cursor)) {
    setResponseStatus(event, 400, "That page link is not valid.");
    return apiError(400, "invalid-cursor", "That page link is not valid.");
  }
  const state = typeof query.state === "string" ? query.state : "";
  const cursor = typeof query.cursor === "string" ? query.cursor : null;
  if (state && !/^[A-Za-z]{2}$/.test(state)) {
    setResponseStatus(event, 400, "Use a two-letter state code.");
    return apiError(400, "invalid-state", "Use a two-letter state code.");
  }
  if (cursor && (!state || cursor.length > 512)) {
    setResponseStatus(event, 400, "That page link is not valid.");
    return apiError(400, "invalid-cursor", "That page link is not valid.");
  }
  let body;
  try {
    body = state
      ? await listStatePlaces(state, cursor)
      : await listCoveredPlaces();
  } catch (error) {
    if (error instanceof InvalidCursorError) {
      setResponseStatus(event, 400, "That page link is not valid.");
      return apiError(400, "invalid-cursor", "That page link is not valid.");
    }
    throw error;
  }
  const etag = etagFor(JSON.stringify(body));
  // Sample fallback must never be public-cached as if it were the
  // real directory; only real coverage gets the shared cache.
  applyApiHeaders(
    event,
    body.dataMode === "real" ? PLACES_CACHE_CONTROL : CALCULATE_CACHE_CONTROL,
  );
  setResponseHeader(event, "etag", etag);
  if (ifNoneMatchMatches(getRequestHeader(event, "if-none-match"), etag)) {
    setResponseStatus(event, 304);
    return "";
  }
  return body;
});
