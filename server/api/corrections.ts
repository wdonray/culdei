import {
  MAX_CORRECTION_BODY_BYTES,
  parseCorrectionReport,
} from "#shared/trust-contracts";
import {
  apiError,
  CALCULATE_CACHE_CONTROL,
  isJsonContentType,
} from "../utils/api-contract";
import { applyApiHeaders, consumeRateLimit } from "../utils/api-guard";
import { findPlace } from "../utils/places";

/**
 * Corrections intake (#130). Contract: place, category, field, and a
 * short message. No name, email, account, budget, or cash is
 * accepted (see shared/trust-contracts.ts). Reports store as
 * CORRECTION#<placeId> Dynamo items with a 180-day TTL and status
 * "new" for moderation; no email is sent.
 *
 * Intake is gated off until DynamoDB storage is provisioned (#141,
 * Donray approval). Until then this route refuses before reading
 * the body, so Culdei never collects a report it cannot store.
 * Opening intake means wiring the repository write here and
 * flipping NUXT_CORRECTIONS_INTAKE_ENABLED in the same change.
 */
export default defineEventHandler(async (event) => {
  applyApiHeaders(event, CALCULATE_CACHE_CONTROL);

  if (getMethod(event) !== "POST") {
    setResponseHeader(event, "allow", "POST");
    setResponseStatus(event, 405, "Use POST to report a correction.");
    return apiError(
      405,
      "method-not-allowed",
      "Use POST to report a correction.",
    );
  }

  if (!consumeRateLimit(event, "corrections").allowed) {
    setResponseStatus(event, 429, "Too many reports. Wait and retry.");
    return apiError(429, "rate-limited", "Too many reports. Wait and retry.");
  }

  const config = useRuntimeConfig(event);
  if (!config.correctionsIntakeEnabled) {
    setResponseStatus(event, 503, "Corrections intake is not open yet.");
    return apiError(
      503,
      "corrections-not-open",
      "Corrections intake is not open yet. Nothing was stored.",
    );
  }

  if (!isJsonContentType(getRequestHeader(event, "content-type"))) {
    setResponseStatus(event, 415, "Send the report as JSON.");
    return apiError(415, "unsupported-media-type", "Send the report as JSON.");
  }

  const contentLength = Number(getRequestHeader(event, "content-length"));
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_CORRECTION_BODY_BYTES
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
  // The header can lie or be absent (chunked); bound actual bytes.
  if (
    raw !== undefined &&
    new TextEncoder().encode(raw).length > MAX_CORRECTION_BODY_BYTES
  ) {
    setResponseStatus(event, 413, "That report is too large.");
    return apiError(413, "payload-too-large", "That report is too large.");
  }
  let parsed: unknown;
  try {
    parsed = raw === undefined ? undefined : JSON.parse(raw);
  } catch {
    parsed = undefined;
  }
  const result = parseCorrectionReport(parsed);
  if (!result.ok) {
    setResponseStatus(event, 400, result.statusMessage);
    return apiError(400, result.code, result.statusMessage);
  }
  if (!findPlace(result.report.placeId)) {
    setResponseStatus(event, 404, "We do not cover that place yet.");
    return apiError(
      404,
      "place-not-covered",
      "We do not cover that place yet.",
    );
  }

  // Storage wiring lands with DynamoDB provisioning (#141). The
  // flag alone must never claim a report was stored.
  setResponseStatus(event, 503, "Corrections intake is not open yet.");
  return apiError(
    503,
    "corrections-not-open",
    "Corrections intake is not open yet. Nothing was stored.",
  );
});
