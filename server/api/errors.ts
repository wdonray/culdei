import { privacyOptOut } from "#shared/observability";
import {
  apiError,
  CALCULATE_CACHE_CONTROL,
  isJsonContentType,
} from "../utils/api-contract";
import { applyApiHeaders, consumeRateLimit } from "../utils/api-guard";
import {
  buildClientErrorLogLine,
  MAX_ERROR_BODY_BYTES,
  parseErrorBody,
  resolveRequestId,
} from "../utils/observability";

/**
 * Same-origin client error intake (#129, enabled Jan 2, 2027 with
 * Donray approval). No Sentry account exists, so reports land as
 * one structured JSON line in the server log (CloudWatch) and are
 * stored nowhere else. The payload is re-scrubbed and re-validated
 * server-side: error type, cleaned message, and route class only.
 * No stack, URL slug or query, user agent, or IP is logged.
 *
 * DNT/GPC headers drop the report with 204 before anything is
 * read, matching the client-side opt-out.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);

  if (getMethod(event) !== "POST") {
    setResponseHeader(event, "allow", "POST");
    setResponseStatus(event, 405, "Use POST to report an error.");
    return apiError(405, "method-not-allowed", "Use POST to report an error.");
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

  if (!consumeRateLimit(event, "errors").allowed) {
    setResponseStatus(event, 429, "Too many reports. Wait and retry.");
    return apiError(429, "rate-limited", "Too many reports. Wait and retry.");
  }

  if (!isJsonContentType(getRequestHeader(event, "content-type"))) {
    setResponseStatus(event, 415, "Send the report as JSON.");
    return apiError(415, "unsupported-media-type", "Send the report as JSON.");
  }

  const contentLength = Number(getRequestHeader(event, "content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_ERROR_BODY_BYTES) {
    setResponseStatus(event, 413, "That report is too large.");
    return apiError(413, "payload-too-large", "That report is too large.");
  }

  let raw: string | undefined;
  try {
    raw = await readRawBody(event, "utf8");
  } catch {
    raw = undefined;
  }
  const result = parseErrorBody(raw);
  if (!result.ok) {
    setResponseStatus(event, result.statusCode, result.statusMessage);
    return apiError(result.statusCode, result.code, result.statusMessage);
  }

  try {
    console.error(
      buildClientErrorLogLine(
        result.value,
        resolveRequestId(getRequestHeader(event, "x-request-id")),
      ),
    );
  } catch {
    // Logging must never break a request.
  }
  setResponseStatus(event, 204);
  return null;
});
