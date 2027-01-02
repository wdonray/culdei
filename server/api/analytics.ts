import { privacyOptOut } from "#shared/observability";
import {
  apiError,
  CALCULATE_CACHE_CONTROL,
  isJsonContentType,
} from "../utils/api-contract";
import { applyApiHeaders, consumeRateLimit } from "../utils/api-guard";
import {
  MAX_ANALYTICS_BODY_BYTES,
  parseAnalyticsBody,
} from "../utils/observability";
import { storeAnalyticsEvent } from "../utils/runtime-data";

/**
 * Same-origin analytics intake (#129, enabled Jan 2, 2027 with
 * Donray approval). POST one allowlisted event with enum props;
 * the server re-validates through the shared taxonomy, stamps its
 * own date, and stores one DynamoDB event item under the day
 * partition (400-day TTL, counted by Query later; the runtime IAM
 * policy denies UpdateItem, so there are no atomic counters).
 *
 * DNT/GPC headers drop the event with 204 before anything is read.
 * Unconfigured or failing storage also returns 204 and stores
 * nothing: analytics must never break the page, and a dropped
 * event is never claimed as stored. Budget, cash, amounts, and
 * free-text place entry have no field to travel in.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);

  if (getMethod(event) !== "POST") {
    setResponseHeader(event, "allow", "POST");
    setResponseStatus(event, 405, "Use POST to count an event.");
    return apiError(405, "method-not-allowed", "Use POST to count an event.");
  }

  if (
    privacyOptOut({
      dnt: getRequestHeader(event, "dnt"),
      secGpc: getRequestHeader(event, "sec-gpc"),
    })
  ) {
    setResponseStatus(event, 204);
    return null;
  }

  if (!consumeRateLimit(event, "analytics").allowed) {
    setResponseStatus(event, 429, "Too many events. Wait and retry.");
    return apiError(429, "rate-limited", "Too many events. Wait and retry.");
  }

  if (!isJsonContentType(getRequestHeader(event, "content-type"))) {
    setResponseStatus(event, 415, "Send the event as JSON.");
    return apiError(415, "unsupported-media-type", "Send the event as JSON.");
  }

  const contentLength = Number(getRequestHeader(event, "content-length"));
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_ANALYTICS_BODY_BYTES
  ) {
    setResponseStatus(event, 413, "That report is too large.");
    return apiError(413, "payload-too-large", "That report is too large.");
  }

  let raw: string | undefined;
  try {
    raw = await readRawBody(event, "utf8");
  } catch {
    raw = undefined;
  }
  const result = parseAnalyticsBody(raw);
  if (!result.ok) {
    setResponseStatus(event, result.statusCode, result.statusMessage);
    return apiError(result.statusCode, result.code, result.statusMessage);
  }

  try {
    await storeAnalyticsEvent(result.value);
  } catch {
    // Storage failure (including an IAM denial) drops the event.
    // The visitor did nothing wrong and the page must not care.
  }
  setResponseStatus(event, 204);
  return null;
});
