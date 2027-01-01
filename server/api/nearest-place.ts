import { apiError, CALCULATE_CACHE_CONTROL } from "../utils/api-contract";
import { applyApiHeaders, consumeRateLimit } from "../utils/api-guard";
import { isValidCoordinates } from "../utils/nearest-place";
import { nearestRuntimePlace } from "../utils/runtime-data";

/**
 * Nearest covered place (#133). The client rounds coordinates to
 * about 1 km before sending; they are compared once against place
 * centers and never stored or logged. The response is private and
 * uncacheable because it derives from the caller's location.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);

  const method = getMethod(event);
  if (method !== "POST") {
    setResponseHeader(event, "allow", "POST");
    setResponseStatus(event, 405, "Use POST to find the nearest place.");
    return apiError(
      405,
      "method-not-allowed",
      "Use POST to find the nearest place.",
    );
  }

  if (!consumeRateLimit(event, "places").allowed) {
    setResponseStatus(event, 429, "Too many searches. Wait and retry.");
    return apiError(429, "rate-limited", "Too many searches. Wait and retry.");
  }

  const body: unknown = await readBody(event).catch(() => null);
  if (!isValidCoordinates(body)) {
    setResponseStatus(event, 400, "Check the location and try again.");
    return apiError(
      400,
      "invalid-location",
      "Check the location and try again.",
    );
  }

  const place = await nearestRuntimePlace(body.lat, body.lng);
  return { place };
});
