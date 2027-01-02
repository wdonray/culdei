import {
  apiError,
  CALCULATE_CACHE_CONTROL,
  isJsonContentType,
  MAX_CALCULATE_BODY_BYTES,
  parseCalculateBody,
} from "../utils/api-contract";
import { applyApiHeaders, consumeRateLimit } from "../utils/api-guard";
import { calculatePlace } from "../utils/calculation";
import { resolvePlace } from "../utils/runtime-data";

/**
 * Private calculation (#127). Budget and cash arrive in the POST
 * body, are used for this response only, and are never stored,
 * logged, or echoed in an error. Every response, including every
 * error, is `private, no-store`. Errors return instead of throwing
 * because Nitro's error handler overwrites cache-control with
 * no-cache, which would let a shared cache store the response.
 * The handler owns method enforcement (no .post suffix) so a wrong
 * method gets the same private error contract, not a Nitro 404.
 * Calculation is pure: repeating a request returns the same body.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);

  if (getMethod(event) !== "POST") {
    setResponseHeader(event, "allow", "POST");
    setResponseStatus(event, 405, "Use POST to calculate.");
    return apiError(405, "method-not-allowed", "Use POST to calculate.");
  }

  if (!consumeRateLimit(event, "calculate").allowed) {
    setResponseStatus(event, 429, "Too many calculations. Wait and retry.");
    return apiError(
      429,
      "rate-limited",
      "Too many calculations. Wait and retry.",
    );
  }

  if (!isJsonContentType(getRequestHeader(event, "content-type"))) {
    setResponseStatus(event, 415, "Send the numbers as JSON.");
    return apiError(415, "unsupported-media-type", "Send the numbers as JSON.");
  }

  const contentLength = Number(getRequestHeader(event, "content-length"));
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_CALCULATE_BODY_BYTES
  ) {
    setResponseStatus(event, 413, "That request is too large.");
    return apiError(413, "payload-too-large", "That request is too large.");
  }

  let raw: string | undefined;
  try {
    raw = await readRawBody(event, "utf8");
  } catch {
    raw = undefined;
  }
  const parsed = parseCalculateBody(raw);
  if (!parsed.ok) {
    setResponseStatus(event, parsed.statusCode, parsed.statusMessage);
    return apiError(parsed.statusCode, parsed.code, parsed.statusMessage);
  }

  const resolved = await resolvePlace(parsed.request.placeId);
  if (!resolved) {
    setResponseStatus(event, 404, "We do not cover that place yet.");
    return apiError(
      404,
      "place-not-covered",
      "We do not cover that place yet.",
    );
  }

  return calculatePlace(resolved.place, parsed.request, resolved.nearbyPool, {
    nearbyRadiusMiles: resolved.nearbyRadiusMiles,
    freshness: resolved.freshness,
  });
});
